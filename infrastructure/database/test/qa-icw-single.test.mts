import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Client } from 'pg'
import { openTestPostgresWithOverride } from '../support/loopback-admin.mts'

const root = new URL('../prisma/business/migrations/', import.meta.url)
const migration = (name: string) => readFile(new URL(name + '/migration.sql', root), 'utf8')

async function insert(db: Client, id: string, total: number) {
  await db.query(
    `INSERT INTO business.image_workflow_runs
 (id, workspace_id, owner_namespace, workbench, project_id, binding_id, canvas_id, node_id,
 template_id, template_version, template_name, template_snapshot_json, template_snapshot_hash,
 config_json, canvas_base_version, idempotency_key, request_hash, status, total, created_by_user_id, updated_at)
 VALUES ($1,'ws','ns','ic','project','binding','canvas','node','template',1,'合成','{}','snapshot',
 '{}',2,$1,'request','pending',$2,'owner',now())`,
    [id, total],
  )
}

async function rejected(db: Client, n: number) {
  await db.query('SAVEPOINT boundary')
  await assert.rejects(insert(db, 'invalid', n), {
    code: '23514',
    constraint: 'image_workflow_runs_total_check',
  })
  await db.query('ROLLBACK TO boundary')
}

test('IC-006 旧库原样保留批次，升级后允许单张，拒绝零和负数', async (t) => {
  const pg = await openTestPostgresWithOverride()
  const db = new Client({ connectionString: pg.adminUrl })
  t.after(async () => {
    await db.end()
    await pg.stop()
  })
  await db.connect()
  await db.query('BEGIN')
  await db.query('CREATE SCHEMA business')
  if (!(await db.query("SELECT 1 FROM pg_roles WHERE rolname='workflows_app'")).rowCount)
    await db.query('CREATE ROLE workflows_app')
  await db.query(await migration('20261227100000_image_workflows'))
  await insert(db, 'old', 2)
  const history = () =>
    db
      .query<Record<string, unknown>>("SELECT * FROM business.image_workflow_runs WHERE id='old'")
      .then((r) => r.rows)
  const old = await history()
  await rejected(db, 1)
  await db.query(await migration('20261231160000_image_workflow_single'))
  await insert(db, 'one', 1)
  await rejected(db, 0)
  await rejected(db, -1)
  assert.deepEqual(await history(), old)
  await db.query('ROLLBACK')
})
