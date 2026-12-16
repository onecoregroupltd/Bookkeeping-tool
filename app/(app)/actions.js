'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireFirm } from '@/lib/firm';
import { audit } from '@/lib/audit';
import { createAdminClient } from '@/lib/supabase/admin';
import { syncQboLists, createVendor } from '@/lib/qboSync';
import { normName } from '@/lib/qboLookup';

const back = (formData, fallback) => {
  const to = String(formData.get('back') || fallback);
  return to.startsWith('/') ? to : fallback;
};
const withMsg = (path, params) => `${path}${path.includes('?') ? '&' : '?'}${new URLSearchParams(params)}`;

// Auto-fetch setting for one email account.
export async function setAutoFetch(formData) {
  const { supabase, firm, user } = await requireFirm();
  const id = String(formData.get('id'));
  const value = String(formData.get('auto_fetch'));
  if (!['off', '15min', 'hourly'].includes(value)) throw new Error('Bad option');
  const { data: m, error } = await supabase
    .from('mailboxes')
    .update({ auto_fetch: value, last_auto_error: null })
    .eq('id', id)
    .select('id, email, client_id')
    .maybeSingle();
  if (error || !m) throw new Error(error?.message || 'Email account not found');
  await audit({ firmId: firm.id, userId: user.id, action: 'mailbox.auto_fetch', entity: 'mailbox', entityId: m.id, details: { clientId: m.client_id, email: m.email, value } });
  revalidatePath('/settings');
  revalidatePath(`/clients/${m.client_id}`);
  redirect(withMsg(back(formData, '/settings'), { msg: 'auto_saved' }));
}

// Pull suppliers, chart of accounts and VAT codes from QuickBooks now.
export async function syncQboNow(formData) {
  const { supabase, firm, user } = await requireFirm();
  const clientId = String(formData.get('client'));
  const { data: c } = await supabase.from('clients').select('id').eq('id', clientId).maybeSingle();
  if (!c) throw new Error('Client not found');
  const path = back(formData, `/clients/${clientId}`);
  let r;
  try {
    r = await syncQboLists(clientId);
  } catch (e) {
    redirect(withMsg(path, { err: `QuickBooks sync failed: ${e.message}`.slice(0, 200) }));
  }
  await audit({ firmId: firm.id, userId: user.id, action: 'qbo.lists_synced', entity: 'client', entityId: clientId, details: r });
  revalidatePath(`/clients/${clientId}`);
  redirect(withMsg(path, { msg: 'qbo_synced' }));
}

// Default category + VAT code for one supplier (used by the reader instead of AI guessing).
export async function saveSupplierRule(formData) {
  const { supabase, firm, user } = await requireFirm();
  const clientId = String(formData.get('client'));
  const vendorId = String(formData.get('vendor'));
  const account = String(formData.get('account') || '') || null;
  const taxCode = String(formData.get('tax_code') || '') || null;
  const path = back(formData, `/clients/${clientId}/suppliers`);

  const { data: v } = await supabase
    .from('qbo_vendors')
    .select('qbo_id, name, firm_id')
    .eq('client_id', clientId)
    .eq('qbo_id', vendorId)
    .maybeSingle();
  if (!v) throw new Error('Supplier not found');

  // Remove any old rule for this supplier (by id or name), then save the new one.
  await supabase.from('supplier_rules').delete().eq('client_id', clientId).eq('supplier_qbo_id', v.qbo_id);
  await supabase.from('supplier_rules').delete().eq('client_id', clientId).eq('supplier_name', v.name);
  if (account || taxCode) {
    const { error } = await supabase.from('supplier_rules').insert({
      firm_id: v.firm_id,
      client_id: clientId,
      supplier_name: v.name,
      supplier_qbo_id: v.qbo_id,
      account_qbo_id: account,
      tax_code_qbo_id: taxCode,
      updated_at: new Date().toISOString(),
    });
    if (error) redirect(withMsg(path, { err: error.message.slice(0, 200) }));
  }
  await audit({ firmId: firm.id, userId: user.id, action: 'supplier.rule_saved', entity: 'client', entityId: clientId, details: { supplier: v.name, account, taxCode } });
  revalidatePath(`/clients/${clientId}/suppliers`);
  redirect(withMsg(path, { msg: 'rule_saved' }));
}

// "New supplier" → create it in QuickBooks and link it to the invoice (and any others from the same supplier).
export async function createSupplierFromInvoice(formData) {
  const { supabase, firm, user } = await requireFirm();
  const invoiceId = String(formData.get('id'));
  const path = back(formData, '/invoices');
  const { data: inv } = await supabase
    .from('invoices')
    .select('id, client_id, supplier_name, extracted, flags, confidence')
    .eq('id', invoiceId)
    .maybeSingle();
  if (!inv) throw new Error('Invoice not found');

  const name = String(formData.get('name') || '').trim() || inv.extracted?.supplier_name_on_invoice || inv.supplier_name;
  let vendor;
  try {
    vendor = await createVendor(inv.client_id, { name });
  } catch (e) {
    redirect(withMsg(path, { err: `Could not create supplier: ${e.message}`.slice(0, 200) }));
  }

  // Link every invoice of this client that was waiting on this supplier.
  const admin = createAdminClient();
  const { data: waiting } = await admin
    .from('invoices')
    .select('id, supplier_name, extracted, flags, confidence, status, account_qbo_id, tax_code_qbo_id')
    .eq('client_id', inv.client_id)
    .contains('flags', ['new_supplier']);
  const key = normName(name);
  const targets = (waiting || []).filter(
    (w) => w.id === inv.id || normName(w.extracted?.supplier_name_on_invoice || w.supplier_name) === key
  );
  for (const w of targets) {
    const flags = (w.flags || []).filter((f) => f !== 'new_supplier' && f !== 'supplier_fuzzy_match');
    const ready = w.status === 'needs_review' && !flags.length && (w.confidence ?? 0) >= 0.85 && w.account_qbo_id && w.tax_code_qbo_id;
    await admin
      .from('invoices')
      .update({
        supplier_name: vendor.name,
        supplier_qbo_id: vendor.id,
        flags,
        status: ready ? 'ready' : w.status,
        extracted: { ...(w.extracted || {}), supplier_match: 'created' },
        updated_at: new Date().toISOString(),
      })
      .eq('id', w.id);
  }

  await audit({
    firmId: firm.id,
    userId: user.id,
    action: vendor.created ? 'qbo.vendor_created' : 'qbo.vendor_linked',
    entity: 'invoice',
    entityId: inv.id,
    details: { clientId: inv.client_id, vendorId: vendor.id, name: vendor.name, invoices: targets.length },
  });
  revalidatePath('/invoices');
  redirect(withMsg(path, { msg: vendor.created ? 'supplier_created' : 'supplier_linked', n: String(targets.length) }));
}
