import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { databaseAdminUrl, provisionTestSpace, syntheticBatch, summarizeSpace } from '../src/index.mts'
import { startTestPostgres } from '../support/container.mts'
import { createRolePasswords } from '../support/passwords.mts'

const cutover = "UPDATE business.workspaces SET scoped_roles=true WHERE id='workspace-roles'"
const convert = `UPDATE business.memberships SET role='viewer',workbench_roles='{"entitlement-roles-ic":"admin"}'
 WHERE workspace_id='workspace-roles'`

async function rollback(db: Client) {
  await db.query('BEGIN')
  try {
    await db.query(cutover)
    await db.query(convert)
    await db.query("UPDATE business.invitations SET status='revoked',revoked_at=now() WHERE status='pending'")
    await db.query('SET CONSTRAINTS ALL IMMEDIATE')
  } finally {
    await db.query('ROLLBACK')
  }
}

async function boundaries(db: Client) {
  const check = { code: '23514' }
  await assert.rejects(db.query(cutover), check)
  await db.query('BEGIN')
  await db.query(cutover)
  await db.query(convert)
  await db.query('COMMIT')
  await assert.rejects(db.query('UPDATE business.workspaces SET scoped_roles=false'), check)
  await assert.rejects(db.query("UPDATE business.memberships SET role='owner'"), check)
  await assert.rejects(
    db.query(`UPDATE business.memberships SET workbench_roles='{"invalid":"viewer"}'`),
    check,
  )
  await assert.rejects(
    db.query(`UPDATE business.memberships SET workbench_roles='{"entitlement-roles-ic":"owner"}'`),
    check,
  )
  await db.query("DELETE FROM business.workbench_entitlements WHERE id='entitlement-roles-ic'")
  assert.deepEqual(
    (await db.query<{ workbench_roles: unknown }>('SELECT workbench_roles FROM business.memberships')).rows,
    [{ workbench_roles: {} }],
  )
}

async function admins(db: Client) {
  await db.query(`UPDATE auth."user" SET role='platform_admin',must_change_password=false`)
  for (const sql of [
    `DELETE FROM auth."user"`,
    `UPDATE auth."user" SET banned=true`,
    `UPDATE auth."user" SET role='user'`,
  ]) {
    await assert.rejects(db.query(sql), { code: '23514', message: 'LAST_PLATFORM_ADMIN' })
  }
}

test('SH-ROLES 切换失败回滚整库，数据库拒绝旧角色、无效开通和最后管理员失效', async (t) => {
  const pg = await startTestPostgres()
  const database = 'optisensus_test_' + randomUUID().replaceAll('-', '').slice(0, 12)
  const db = new Client({ connectionString: databaseAdminUrl(pg.adminUrl, database) })
  t.after(async () => {
    try {
      await db.end()
    } finally {
      await pg.stop()
    }
  })
  await provisionTestSpace({
    adminUrl: pg.adminUrl,
    database,
    passwords: createRolePasswords(),
    batch: syntheticBatch('roles'),
  })
  await db.connect()
  const snapshot = () => summarizeSpace(pg.adminUrl, database)
  const before = await snapshot()
  await rollback(db)
  assert.deepEqual(await snapshot(), before)
  await boundaries(db)
  const after = await snapshot()
  for (const [table, summary] of Object.entries(before.tables)) {
    if (['business.workspaces', 'business.memberships', 'business.workbench_entitlements'].includes(table))
      continue
    assert.deepEqual(after.tables[table], summary, table)
  }
  await admins(db)
})
