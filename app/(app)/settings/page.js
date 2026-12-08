import { revalidatePath } from 'next/cache';
import { requireFirm } from '@/lib/firm';
import { createAdminClient } from '@/lib/supabase/admin';
import { encrypt } from '@/lib/crypto';
import { audit } from '@/lib/audit';
import AutoFetchSelect from '../AutoFetchSelect';
import { setAutoFetch } from '../actions';

const PROVIDERS = [
  ['anthropic', 'Claude (Anthropic)', 'claude-haiku-5-5'],
  ['openai', 'OpenAI', 'gpt-4o-mini'],
  ['google', 'Google Gemini', 'gemini-2.5-flash'],
];

async function saveAi(formData) {
  'use server';
  const { firm, user, role } = await requireFirm();
  if (role === 'member') throw new Error('Only owners/admins can change AI settings');

  const provider = String(formData.get('provider'));
  if (!PROVIDERS.some(([p]) => p === provider)) throw new Error('Unknown provider');
  const model = String(formData.get('model') || '').trim() || PROVIDERS.find(([p]) => p === provider)[2];
  const apiKey = String(formData.get('api_key') || '').trim();

  const row = { firm_id: firm.id, provider, model, updated_at: new Date().toISOString() };
  if (apiKey) row.api_key_enc = encrypt(apiKey);

  const { error } = await createAdminClient().from('ai_settings').upsert(row);
  if (error) throw new Error(error.message);
  await audit({ firmId: firm.id, userId: user.id, action: 'ai_settings.updated', details: { provider, model, key_changed: !!apiKey } });
  revalidatePath('/settings');
}

const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never');

export default async function SettingsPage({ searchParams }) {
  const sp = await searchParams;
  const { firm, supabase } = await requireFirm();
  const { data: mailboxes } = await supabase
    .from('mailboxes')
    .select('id, provider, email, auto_fetch, last_synced_at, last_auto_error, clients(name)')
    .eq('firm_id', firm.id)
    .eq('active', true)
    .order('email');
  const { data: ai } = await createAdminClient()
    .from('ai_settings')
    .select('provider, model, api_key_enc, updated_at')
    .eq('firm_id', firm.id)
    .maybeSingle();

  return (
    <>
      <div className="header">
        <div>
          <h1>Settings</h1>
          <p className="muted">{firm.name}</p>
        </div>
      </div>

      {sp?.msg === 'auto_saved' && <div className="notice" style={{ marginBottom: 14 }}>Auto-fetch setting saved ✓</div>}

      <div className="card stack" style={{ maxWidth: 720, marginBottom: 14 }}>
        <div>
          <h3 style={{ margin: 0 }}>Automatic fetching</h3>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Checks each email account on a schedule, then reads new invoices with AI. Emails already
            checked are skipped by their email ID, so nothing comes in twice.
          </p>
        </div>
        {!mailboxes?.length && <p className="muted" style={{ margin: 0 }}>No email accounts yet. Add one on a client page.</p>}
        {mailboxes?.map((mb) => (
          <div key={mb.id} className="row" style={{ justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
            <div>
              <strong>{mb.clients?.name}</strong> · {mb.provider === 'gmail' ? 'Gmail' : 'Outlook'} · {mb.email}
              <div className="muted" style={{ fontSize: 12 }}>Last fetched: {when(mb.last_synced_at)}</div>
              {mb.last_auto_error && <div style={{ fontSize: 12, color: 'var(--bad)' }}>Error: {mb.last_auto_error}</div>}
            </div>
            <AutoFetchSelect action={setAutoFetch} id={mb.id} value={mb.auto_fetch} back="/settings" />
          </div>
        ))}
      </div>

      <form action={saveAi} className="card stack" style={{ maxWidth: 520 }}>
        <div>
          <h3 style={{ margin: 0 }}>AI provider</h3>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Used to read invoices and suggest accounts. Switch anytime.
          </p>
        </div>
        <label>
          Provider
          <select name="provider" defaultValue={ai?.provider || 'anthropic'}>
            {PROVIDERS.map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </select>
        </label>
        <label>
          Model
          <input name="model" defaultValue={ai?.model || 'claude-haiku-5-5'} />
        </label>
        <label>
          API key {ai?.api_key_enc && <span className="pill ok" style={{ alignSelf: 'flex-start' }}>Saved ✓</span>}
          <input
            name="api_key"
            type="password"
            autoComplete="off"
            placeholder={ai?.api_key_enc ? 'Leave blank to keep current key' : 'Paste your API key'}
          />
        </label>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>
          Keys are encrypted and never shown again.
        </p>
        <div>
          <button className="btn">Save</button>
        </div>
      </form>
    </>
  );
}
