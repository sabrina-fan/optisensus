import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { adminSqlExecute } from '../src/admin-sql.mts'

// Inject only at the assistant preallocation or transactional close. The
// independent release worker must remain free to finish rollback compensation.
export async function failAssistantOutbox(adminUrl: string, workspaceId: string, at: 'reserve' | 'commit') {
  assert.match(workspaceId, /^[A-Za-z0-9._:-]+$/u)
  const name = 'assistant_hold_' + randomUUID().replaceAll('-', '').slice(0, 12)
  const event = at === 'reserve' ? 'INSERT' : 'UPDATE'
  const condition =
    at === 'reserve'
      ? "NEW.lease_owner LIKE 'canvas-assistant:%'"
      : "OLD.lease_owner LIKE 'canvas-assistant:%' AND NEW.status = 'done'"
  await adminSqlExecute(
    adminUrl,
    `CREATE FUNCTION business.${name}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.workspace_id = '${workspaceId}' AND ${condition} THEN
        RAISE EXCEPTION 'synthetic IC-011 assistant outbox failure';
      END IF;
      RETURN NEW;
    END;
  $$`,
  )
  await adminSqlExecute(
    adminUrl,
    `CREATE TRIGGER ${name} BEFORE ${event} ON business.asset_hold_outbox
    FOR EACH ROW EXECUTE FUNCTION business.${name}()`,
  )
  return async () => {
    await adminSqlExecute(adminUrl, `DROP TRIGGER IF EXISTS ${name} ON business.asset_hold_outbox`)
    await adminSqlExecute(adminUrl, `DROP FUNCTION IF EXISTS business.${name}()`)
  }
}

export async function expireAssistantLease(adminUrl: string, id: string) {
  const changed = await adminSqlExecute(
    adminUrl,
    `UPDATE business.asset_hold_outbox
    SET lease_expires_at = timestamp '2000-01-01'
    WHERE id = $1 AND status = 'pending' AND lease_owner LIKE 'canvas-assistant:%'`,
    [id],
  )
  assert.equal(changed, 1)
}
