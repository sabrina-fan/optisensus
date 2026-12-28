import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { Client } from 'pg'
import {
  bootstrapClusterRoles,
  createDomainSchemas,
  databaseAdminUrl,
  provisionTestSpace,
  syntheticBatch,
} from '../src/index.mts'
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

const migrations = new URL('../prisma/business/migrations/', import.meta.url)
const scopedOnly = '20270101030000_four_role_scoped_only'
const sql = (name: string) => readFile(new URL(name + '/migration.sql', migrations), 'utf8')

async function prepareHistoricalSpaces(db: Client) {
  await createDomainSchemas(db)
  await db.query('SET ROLE business_migrator; SET search_path = business')
  for (const name of (await readdir(migrations)).sort()) {
    if (/^\d{14}_/.test(name) && name < scopedOnly) await db.query(await sql(name))
  }
  await db.query(`
    INSERT INTO business.workspaces (id,name,scoped_roles,updated_at)
      VALUES ('old','历史空间',false,now()),('active','已确认',true,now());
    INSERT INTO business.workbench_entitlements(id,workspace_id,owner_namespace,workbench,updated_at)
      SELECT 'open-'||bench,'active','ns-'||bench,bench,now() FROM unnest(ARRAY['ic','cy','jm']) bench;
    INSERT INTO business.workbench_entitlements(id,workspace_id,owner_namespace,workbench,updated_at)
      VALUES ('old-ic','old','old-ns','ic',now());
    INSERT INTO business.memberships(id,workspace_id,user_id,role,updated_at)
      SELECT 'old-'||r,'old',r,r,now() FROM unnest(ARRAY['owner','admin','member','viewer']) r;
    INSERT INTO business.memberships(id,workspace_id,user_id,role,workbench_roles,updated_at) VALUES
      ('a','active','owner','viewer','{"open-ic":"admin","open-cy":"member","open-jm":"viewer"}',now()),
      ('b','active','revoked','viewer','{}',now());
    INSERT INTO business.invitations(id,workspace_id,email,role,invited_by_user_id)
      VALUES ('pending','old','synthetic@example.invalid','admin','owner');
  `)
}

async function beforeSwitch(db: Client) {
  const rows = []
  for (const table of ['workspaces', 'memberships', 'workbench_entitlements', 'invitations']) {
    rows.push((await db.query<Record<string, unknown>>(`SELECT * FROM business.${table} ORDER BY id`)).rows)
  }
  return rows
}

test('SH-ROLES 未确认旧空间阻断整库升级，保留各角色、逐台授权和旧邀请', async (t) => {
  const pg = await startTestPostgres()
  const db = new Client({ connectionString: pg.adminUrl })
  t.after(async () => {
    try {
      await db.end()
    } finally {
      await pg.stop()
    }
  })
  await bootstrapClusterRoles(pg.adminUrl, createRolePasswords())
  await db.connect()
  await prepareHistoricalSpaces(db)
  const upgrade = await sql(scopedOnly)
  await rejectUpgrade(db, upgrade, 'SH_ROLES_CONFIRMATION_REQUIRED')
  await db.query(`
    BEGIN;
    UPDATE business.workspaces SET scoped_roles=true WHERE id='old';
    UPDATE business.memberships SET role='viewer', workbench_roles=CASE user_id
      WHEN 'owner' THEN '{"old-ic":"admin"}'::jsonb
      WHEN 'admin' THEN '{"old-ic":"admin"}'::jsonb
      WHEN 'member' THEN '{"old-ic":"member"}'::jsonb
      WHEN 'viewer' THEN '{"old-ic":"viewer"}'::jsonb END
    WHERE workspace_id='old';
    UPDATE business.invitations SET status='revoked',revoked_at=now() WHERE id='pending';
    COMMIT;
  `)
  await t.test('没有成员的旧空间也必须先确认', async () => {
    await db.query("INSERT INTO business.workspaces(id,name,updated_at) VALUES ('empty','空空间',now())")
    await rejectUpgrade(db, upgrade, 'SH_ROLES_CONFIRMATION_REQUIRED')
    await db.query("UPDATE business.workspaces SET scoped_roles=true WHERE id='empty'")
  })
  await t.test('旧开通移至另一空间后不可将失效键带入新制', async () => {
    await db.query("UPDATE business.workbench_entitlements SET workspace_id='old' WHERE id='open-cy'")
    await rejectUpgrade(db, upgrade, 'SH_ROLES_INVALID_OPENING')
    await db.query("UPDATE business.workbench_entitlements SET workspace_id='active' WHERE id='open-cy'")
  })
  await db.query(`INSERT INTO business.invitations(id,workspace_id,email,role,invited_by_user_id)
      VALUES ('late','active','late@example.invalid','admin','owner')`)
  await t.test('删邀请表受阻时整批回滚，旧列和约束触发器仍有效', async () => {
    const before = await beforeSwitch(db)
    await db.query('CREATE VIEW business.invite_dependency AS SELECT id FROM business.invitations')
    await assert.rejects(db.query(upgrade), { code: '2BP01' })
    await db.query('ROLLBACK')
    assert.deepEqual(await beforeSwitch(db), before)
    await assert.rejects(db.query("UPDATE business.workspaces SET scoped_roles=false WHERE id='old'"), {
      code: '23514',
    })
    await assert.rejects(
      db.query(`UPDATE business.memberships SET workbench_roles='{"old-ic":"admin"}' WHERE id='b'`),
      { code: '23514' },
    )
    await db.query('DROP VIEW business.invite_dependency')
  })
  await t.test('确认后按原开通编号保留授权，已撤销及迟到邀请均不授予权限', async () => {
    await db.query(upgrade)
    await legacyColumnsRemoved(db)
    await verifyGrants(db)
  })
})

async function verifyGrants(db: Client) {
  const grants = async () =>
    (
      await db.query<{ id: string; workbench_roles: unknown }>(
        'SELECT id,workbench_roles FROM business.memberships ORDER BY id',
      )
    ).rows
  assert.deepEqual(await grants(), [
    { id: 'a', workbench_roles: { 'open-ic': 'admin', 'open-cy': 'member', 'open-jm': 'viewer' } },
    { id: 'b', workbench_roles: {} },
    { id: 'old-admin', workbench_roles: { 'old-ic': 'admin' } },
    { id: 'old-member', workbench_roles: { 'old-ic': 'member' } },
    { id: 'old-owner', workbench_roles: { 'old-ic': 'admin' } },
    { id: 'old-viewer', workbench_roles: { 'old-ic': 'viewer' } },
  ])
  await db.query("DELETE FROM business.workbench_entitlements WHERE id='open-ic'")
  await db.query(`INSERT INTO business.workbench_entitlements(id,workspace_id,owner_namespace,workbench,updated_at)
    VALUES ('reopened','active','ns-ic','ic',now())`)
  assert.deepEqual((await grants())[0], {
    id: 'a',
    workbench_roles: { 'open-cy': 'member', 'open-jm': 'viewer' },
  })
  await assert.rejects(
    db.query(`UPDATE business.memberships SET workbench_roles='{"open-ic":"admin"}' WHERE id='b'`),
    { code: '23514' },
  )
}

async function rejectUpgrade(db: Client, upgrade: string, message: string) {
  const original = await beforeSwitch(db)
  await assert.rejects(db.query(upgrade), { code: '23514', message })
  await db.query('ROLLBACK')
  assert.deepEqual(await beforeSwitch(db), original)
}
