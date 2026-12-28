import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { Client } from 'pg'
import { adminSqlExecute, adminSqlTransaction, adminSqlSelect } from '../src/admin-sql.mts'

export async function expireImportLease(
  adminUrl: string,
  row: {
    id: string
    leaseOwner: string | null
    holderId: string
    platformVersionId: string
    leaseExpiresAt: Date | null
  },
) {
  assert.match(row.leaseOwner ?? '', /^canvas-import:/u)
  assert.ok(row.leaseExpiresAt && row.leaseExpiresAt.getTime() > Date.now())
  const count = await adminSqlExecute(
    adminUrl,
    `UPDATE business.asset_hold_outbox
     SET lease_expires_at=$5
     WHERE id=$1 AND lease_owner=$2 AND holder_id=$3 AND platform_version_id=$4
       AND operation='release' AND status='pending' AND lease_expires_at=$6`,
    [
      row.id,
      row.leaseOwner,
      row.holderId,
      row.platformVersionId,
      new Date(Date.now() - 1000),
      row.leaseExpiresAt,
    ],
  )
  assert.equal(count, 1)
}

export async function observeOutbox(
  adminUrl: string,
  id: string,
  event: 'renewed' | { workerId: string },
  run: (ready: Promise<void>) => Promise<void>,
) {
  assert.match(id, /^[a-zA-Z0-9_-]+$/u)
  if (event !== 'renewed') assert.match(event.workerId, /^ic011-[a-f0-9-]+$/u)
  const change =
    event === 'renewed'
      ? 'NEW.lease_expires_at > OLD.lease_expires_at AND NEW.lease_owner=OLD.lease_owner'
      : `NEW.status='done' AND OLD.lease_owner='${event.workerId}' AND OLD.lease_token IS NOT NULL`
  const name = 'ic011_' + randomUUID().replaceAll('-', '')
  const client = new Client({ connectionString: adminUrl })
  await client.connect()
  try {
    await client.query(`LISTEN ${name}`)
    await client.query(`CREATE FUNCTION business.${name}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_notify('${name}', NEW.id);
        RETURN NEW;
      END; $$;
      CREATE TRIGGER ${name} AFTER UPDATE ON business.asset_hold_outbox
      FOR EACH ROW WHEN (NEW.id='${id}' AND ${change})
      EXECUTE FUNCTION business.${name}()`)
    // NOTIFY 在提交后才送达，先监听再放行，不靠延时猜测 Worker 进度。
    const ready = once(client, 'notification', { signal: AbortSignal.timeout(15000) }).then(() => {})
    await Promise.all([ready, run(ready)])
  } finally {
    try {
      await client.query(`DROP TRIGGER IF EXISTS ${name} ON business.asset_hold_outbox;
        DROP FUNCTION IF EXISTS business.${name}()`)
    } finally {
      await client.end()
    }
  }
}

export async function holdCanvasLock(
  adminUrl: string,
  canvasId: string,
  run: (assertWaiting: () => Promise<void>) => Promise<void>,
) {
  await adminSqlTransaction(adminUrl, async (execute) => {
    await execute("SET LOCAL idle_in_transaction_session_timeout='22s'")
    const locked = await execute('SELECT id FROM business.canvas_projects WHERE id=$1 FOR UPDATE', [canvasId])
    assert.equal(locked.rowCount, 1)
    await run(async () => {
      const { rowCount } = await execute(`SELECT pid FROM pg_stat_activity
        WHERE datname=current_database() AND usename='canvas_app'
          AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`)
      assert.equal(rowCount, 1, '保存必须已经在等待这张画布的行锁')
    })
  })
}

export async function readImportRecords(adminUrl: string, canvasId: string, versionId: string) {
  const [row] = await adminSqlSelect(
    adminUrl,
    `SELECT
       (SELECT count(*)::int FROM business.assets WHERE project_id=$1) AS assets,
       (SELECT count(*)::int FROM business.asset_references WHERE project_id=$1 OR platform_version_id=$2) AS refs,
       (SELECT count(*)::int FROM business.asset_version_links WHERE platform_version_id=$2) AS links`,
    [canvasId, versionId],
  )
  return row
}

// 仅让被测持有者的续租或补偿领取语句失败，其他租约及 Worker 不受影响。
export async function failImportLeaseWrite(adminUrl: string, holderId: string, stage: 'renew' | 'claim') {
  assert.match(holderId, /^[A-Za-z0-9._:-]+$/u)
  const name = 'ic011_fault_' + randomUUID().replaceAll('-', '')
  const condition =
    stage === 'renew'
      ? 'NEW.lease_owner=OLD.lease_owner AND NEW.lease_expires_at>OLD.lease_expires_at'
      : "NEW.lease_owner LIKE 'canvas-drain:%'"
  await adminSqlExecute(
    adminUrl,
    `CREATE FUNCTION business.${name}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'synthetic IC-011 import lease failure';
    END; $$`,
  )
  try {
    await adminSqlExecute(
      adminUrl,
      `CREATE TRIGGER ${name} BEFORE UPDATE ON business.asset_hold_outbox
    FOR EACH ROW WHEN (OLD.holder_id='${holderId}' AND ${condition})
    EXECUTE FUNCTION business.${name}()`,
    )
  } catch (error) {
    await adminSqlExecute(adminUrl, `DROP FUNCTION business.${name}()`)
    throw error
  }
  return async () => {
    await adminSqlExecute(adminUrl, `DROP TRIGGER ${name} ON business.asset_hold_outbox`)
    await adminSqlExecute(adminUrl, `DROP FUNCTION business.${name}()`)
  }
}

// 只在该测试的临时库收紧读取权限，模拟平台持有已落地、业务无法核对引用的窗口。
export async function withUnavailableHoldLookup(adminUrl: string, run: () => Promise<void>) {
  const [access] = await adminSqlSelect<{ allowed: boolean }>(
    adminUrl,
    `SELECT has_function_privilege(
    'assets_app','business.ic_personal_holder_active(text,text,text,text,text)','EXECUTE'
  ) AS allowed`,
  )
  assert.equal(access?.allowed, true)
  await adminSqlExecute(
    adminUrl,
    `REVOKE EXECUTE ON FUNCTION
    business.ic_personal_holder_active(text,text,text,text,text) FROM assets_app`,
  )
  try {
    await run()
  } finally {
    await adminSqlExecute(
      adminUrl,
      `GRANT EXECUTE ON FUNCTION
      business.ic_personal_holder_active(text,text,text,text,text) TO assets_app`,
    )
  }
}
