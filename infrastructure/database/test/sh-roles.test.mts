import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { databaseAdminUrl, provisionTestSpace, syntheticBatch } from '../src/index.mts'
import { startTestPostgres } from '../support/container.mts'
import { createRolePasswords } from '../support/passwords.mts'

async function legacyColumnsRemoved(db: Client) {
  for (const sql of [
    'SELECT scoped_roles FROM business.workspaces LIMIT 0',
    'SELECT role FROM business.memberships LIMIT 0',
  ]) {
    await assert.rejects(db.query(sql), { code: '42703' })
  }
  const table = await db.query<{ name: string | null }>(
    "SELECT to_regclass('business.invitations')::text AS name",
  )
  assert.equal(table.rows[0]?.name, null)
}

async function boundaries(db: Client) {
  const check = { code: '23514' }
  await assert.rejects(
    db.query(`UPDATE business.memberships SET workbench_roles='{"invalid":"viewer"}'`),
    check,
  )
  await assert.rejects(
    db.query(`UPDATE business.memberships SET workbench_roles='{"entitlement-roles-ic":"owner"}'`),
    check,
  )
  await assert.rejects(
    db.query(`UPDATE business.memberships SET workbench_roles='{"entitlement-roles-ic":"superuser"}'`),
    check,
  )
  await db.query(`UPDATE business.memberships SET workbench_roles='{"entitlement-roles-ic":"admin"}'`)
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

test('SH-ROLES 数据库只保留逐台授权，拒绝旧角色、无效开通和最后管理员失效', async (t) => {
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
  await legacyColumnsRemoved(db)
  await boundaries(db)
  await admins(db)
})
