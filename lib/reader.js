import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { decrypt } from '@/lib/crypto';
import { extractInvoice, buildPrompt, FALLBACK_MODEL } from '@/lib/ai';
import { mapPool } from '@/lib/pool';
import { getQboContext, matchVendor, normName } from '@/lib/qboLookup';

const READY_CONFIDENCE = 0.85;
const ESCALATE_BELOW = 0.7;
const READ_AT_ONCE = 4;

const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);

// Reads unread invoices for a firm (optionally one client). Returns counts.
export async function readPendingInvoices({ firmId, clientId, invoiceIds, limit = 20 }) {
  const admin = createAdminClient();
  const out = { read: 0, ready: 0, review: 0, errors: 0, lastError: null };

  const { data: ai } = await admin.from('ai_settings').select('*').eq('firm_id', firmId).maybeSingle();
  if (!ai?.api_key_enc) throw new Error('No AI API key saved. Add one in Settings.');
  const apiKey = decrypt(ai.api_key_enc);

  let q = admin
    .from('invoices')
    .select('id, client_id, file_path, file_name')
    .eq('firm_id', firmId)
    .order('created_at', { ascending: true })
    .limit(limit);
  if (invoiceIds?.length) q = q.in('id', invoiceIds);
  else q = q.eq('status', 'new');
  if (clientId) q = q.eq('client_id', clientId);
  const { data: invoices, error } = await q;
  if (error) throw new Error(error.message);
  if (!invoices?.length) return out;

  // One QBO lookup + rules load per client.
  const ctxCache = new Map();
  function clientCtx(cid) {
    if (!ctxCache.has(cid)) ctxCache.set(cid, loadCtx(cid));
    return ctxCache.get(cid);
  }
  async function loadCtx(cid) {
    const { data: client } = await admin.from('clients').select('id, qbo_realm_id').eq('id', cid).single();
    let qbo = { accounts: [], taxCodes: [], vendors: [] };
    let qboError = null;
    if (client?.qbo_realm_id) {
      try {
        qbo = await getQboContext(cid);
      } catch (e) {
        qboError = e.message;
      }
    }
    const { data: rules } = await admin.from('supplier_rules').select('*').eq('client_id', cid);
    return { ...qbo, rules: rules || [], qboError, connected: !!client?.qbo_realm_id };
  }

  async function failed(inv, e) {
    console.error('read failed', inv.id, e);
    out.errors++;
    out.lastError = e.message.slice(0, 200);
    await admin.from('invoices').update({ status: 'error', error: e.message.slice(0, 500) }).eq('id', inv.id);
  }

  // Slow part (download + AI): several invoices at once.
  async function extract(inv) {
    const ctx = await clientCtx(inv.client_id);
    const file = await admin.storage.from('invoices').download(inv.file_path);
    if (file.error) throw new Error(file.error.message);
    const pdfBase64 = Buffer.from(await file.data.arrayBuffer()).toString('base64');

    const prompt = buildPrompt({ accounts: ctx.accounts, taxCodes: ctx.taxCodes });
    let model = ai.model;
    let { data } = await extractInvoice({ provider: ai.provider, model, apiKey, pdfBase64, prompt });

    // Supplier match + saved rule
    let vendor = matchVendor(data.supplier_name, ctx.vendors);
    let rule =
      ctx.rules.find((r) => vendor && r.supplier_qbo_id === vendor.id) ||
      ctx.rules.find((r) => normName(r.supplier_name) === normName(data.supplier_name));

    // Low confidence -> try the stronger model once
    const fallback = FALLBACK_MODEL[ai.provider];
    if ((data.confidence ?? 0) < ESCALATE_BELOW && fallback && fallback !== model) {
      try {
        const second = await extractInvoice({
          provider: ai.provider,
          model: fallback,
          apiKey,
          pdfBase64,
          prompt: buildPrompt({ accounts: ctx.accounts, taxCodes: ctx.taxCodes, rule }),
        });
        if ((second.data.confidence ?? 0) >= (data.confidence ?? 0)) {
          data = second.data;
          model = fallback;
          vendor = matchVendor(data.supplier_name, ctx.vendors);
        }
      } catch (e) {
        console.error('fallback failed', e);
      }
    }

    return { ctx, data, model, vendor, rule };
  }

  // Checks and saving: strictly one after another, so two copies of the same
  // invoice in one batch are still caught as duplicates.
  async function save(inv, { ctx, data, model, vendor, rule }) {
    const net = num(data.net_amount);
    const vat = num(data.vat_amount);
    const total = num(data.total_amount);
    const accountId = rule?.account_qbo_id || data.suggested_account_id || null;
    const taxCodeId = rule?.tax_code_qbo_id || data.suggested_tax_code_id || null;

    // Checks done in code, not by AI
    const flags = [];
    if (data.document_type !== 'invoice') flags.push(data.document_type === 'credit_note' ? 'credit_note' : 'not_invoice');
    if (net != null && vat != null && total != null && Math.abs(net + vat - total) > 0.02) flags.push('vat_mismatch');
    if (total == null) flags.push('no_total');
    if (!data.invoice_number) flags.push('no_invoice_number');
    if (data.currency && data.currency.toUpperCase() !== 'GBP') flags.push('foreign_currency');
    if (data.vat_treatment === 'reverse_charge') flags.push('reverse_charge');
    if (!ctx.connected) flags.push('qbo_not_connected');
    else if (!vendor) flags.push('new_supplier');
    if (vendor?.match === 'fuzzy') flags.push('supplier_fuzzy_match');
    if (ctx.connected && (!accountId || !taxCodeId)) flags.push('no_coding');
    if (ctx.qboError) flags.push('qbo_lookup_failed');

    // Duplicate by supplier + invoice number
    let status;
    if (data.invoice_number && data.supplier_name) {
      const { data: dupes } = await admin
        .from('invoices')
        .select('id, supplier_name')
        .eq('client_id', inv.client_id)
        .eq('invoice_number', data.invoice_number)
        .neq('id', inv.id)
        .not('status', 'in', '(rejected,new,error)');
      if (dupes?.some((d) => normName(d.supplier_name) === normName(data.supplier_name))) status = 'duplicate';
    }
    if (!status) {
      const confidence = rule ? Math.max(data.confidence ?? 0, 0.9) : data.confidence ?? 0;
      const soft = new Set(['supplier_fuzzy_match']);
      const hard = flags.filter((f) => !soft.has(f));
      status = confidence >= READY_CONFIDENCE && hard.length === 0 && vendor?.match === 'exact' ? 'ready' : 'needs_review';
    }

    const accName = ctx.accounts.find((a) => a.id === accountId)?.name || null;
    const taxName = ctx.taxCodes.find((t) => t.id === taxCodeId)?.name || null;

    const { error: upErr } = await admin
      .from('invoices')
      .update({
        supplier_name: vendor?.name || data.supplier_name,
        supplier_qbo_id: vendor?.id || null,
        invoice_number: data.invoice_number,
        invoice_date: isoDate(data.invoice_date),
        due_date: isoDate(data.due_date),
        currency: (data.currency || 'GBP').toUpperCase(),
        net_amount: net,
        vat_amount: vat,
        total_amount: total,
        account_qbo_id: accountId,
        tax_code_qbo_id: taxCodeId,
        confidence: Math.max(0, Math.min(1, Number(data.confidence) || 0)),
        flags,
        status,
        extracted: {
          ...data,
          supplier_name_on_invoice: data.supplier_name,
          supplier_match: vendor?.match || null,
          account_name: accName,
          tax_code_name: taxName,
          used_rule: !!rule,
        },
        ai_model: model,
        read_at: new Date().toISOString(),
        error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', inv.id);
    if (upErr) throw new Error(upErr.message);

    out.read++;
    status === 'ready' ? out.ready++ : out.review++;
  }

  let saving = Promise.resolve();
  await mapPool(invoices, READ_AT_ONCE, async (inv) => {
    try {
      const result = await extract(inv);
      const mine = saving.then(() => save(inv, result));
      saving = mine.catch(() => {});
      await mine;
    } catch (e) {
      await failed(inv, e);
    }
  });
  return out;
}
