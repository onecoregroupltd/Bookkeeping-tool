import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

export async function audit({ firmId, userId, action, entity, entityId, details }) {
  try {
    await createAdminClient().from('audit_log').insert({
      firm_id: firmId,
      user_id: userId ?? null,
      action,
      entity: entity ?? null,
      entity_id: entityId ? String(entityId) : null,
      details: details ?? null,
    });
  } catch (e) {
    console.error('audit failed', e);
  }
}
