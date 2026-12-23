import { revalidatePath } from 'next/cache';
import { requireFirm } from '@/lib/firm';
import { createAdminClient } from '@/lib/supabase/admin';
import { encrypt } from '@/lib/crypto';
import { audit } from '@/lib/audit';
import AutoFetchSelect from '../AutoFetchSelect';
import { setAutoFetch } from '../actions';
import Icon from '../../Icon';
import SubmitButton from '../../SubmitButton';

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
  const [{ data: mailboxes }, { data: ai }] = await Promise.all([
    supabase
      .from('mailboxes')
      .select('id, provider, email, auto_fetch, last_synced_at, last_auto_error, clients(name)')
      .eq('firm_id', firm.id)
      .eq('active', true)
      .order('email'),
    createAdminClient()
      .from('ai_settings')
      .select('provider, model, api_key_enc, updated_at')
      .eq('firm_id', firm.id)
      .maybeSingle(),
  ]);

  return (
    <>
      <div className="header">
        <div>
          <h1>Settings</h1>
          <p className="muted">{firm.name}</p>
        </div>
      </div>

      {sp?.msg === 'auto_saved' && (
        <div className="notice"><Icon name="check" style={{ marginTop: 2 }} /><span>Auto-fetch setting saved.</span></div>
      )}

      <div className="stack" style={{ maxWidth: 760 }}>
        <div className="card flush">
          <div className="card-head">
            <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
              <div className="item-icon"><Icon name="clock" /></div>
              <div>
                <h2>Automatic fetching</h2>
                <p className="muted small-text">
                  Checks each email account on a schedule, then reads new invoices with AI. Emails already checked are skipped, so nothing comes in twice.
                </p>
              </div>
            </div>
          </div>
          <div className="card-body">
            {!mailboxes?.length && <p className="muted">No email accounts yet. Add one on a client page.</p>}
            {mailboxes?.map((mb) => (
              <div key={mb.id} className="list-item" style={{ alignItems: 'center' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="cell-main">{mb.clients?.name}</div>
                  <div className="cell-sub">
                    {mb.provider === 'gmail' ? 'Gmail' : 'Outlook'} · {mb.email} · last fetched {when(mb.last_synced_at)}
                  </div>
                  {mb.last_auto_error && <div className="cell-sub text-bad">Error: {mb.last_auto_error}</div>}
                </div>
                <AutoFetchSelect action={setAutoFetch} id={mb.id} value={mb.auto_fetch} back="/settings" />
              </div>
            ))}
          </div>
        </div>

        <form action={saveAi} className="card flush">
          <div className="card-head">
            <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
              <div className="item-icon"><Icon name="cpu" /></div>
              <div>
                <h2>AI provider</h2>
                <p className="muted small-text">Used to read invoices and suggest accounts. Switch anytime.</p>
              </div>
            </div>
            {ai?.api_key_enc && <span className="pill ok">Key saved</span>}
          </div>
          <div className="card-body stack">
            <div className="grid-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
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
            </div>
            <label>
              API key
              <input
                name="api_key"
                type="password"
                autoComplete="off"
                placeholder={ai?.api_key_enc ? 'Leave blank to keep current key' : 'Paste your API key'}
              />
              <span className="field-hint">Keys are encrypted and never shown again.</span>
            </label>
            <div>
              <SubmitButton pendingLabel="Saving…">Save changes</SubmitButton>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
