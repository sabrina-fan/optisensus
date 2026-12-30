import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { Client } from 'pg'
import {
  connectGeneratedClient,
  connectionUrl,
  createRuntimeDatabase,
  generateClients,
  migrateAll,
  provisionTestSpace,
  summarizeSpace,
  syntheticBatch,
  type RolePasswords,
  type SyntheticBatch,
  type TestSpace,
} from '../src/index.mts'
import { originalCounts } from './pre-ic-prompt-counts.mts'
import { startTestPostgres, type TestPostgres } from '../support/container.mts'
import { createRolePasswords } from '../support/passwords.mts'
import { packageDirectory, runStartScript } from '../support/process.mts'
import { assertSeededReadback, expectedTableCounts, expectedTotal } from '../support/readback.mts'
import { assertMigrationRoleBoundary, assertRuntimeRoleBoundary } from '../support/role-boundary.mts'

let container: TestPostgres
let passwords: RolePasswords
let database: string
let batch: SyntheticBatch
let space: TestSpace

before(async () => {
  await generateClients()
  container = await startTestPostgres()
  passwords = createRolePasswords()
  database = `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
  batch = syntheticBatch('a1')
  space = await provisionTestSpace({ adminUrl: container.adminUrl, database, passwords, batch })
})

after(async () => {
  await container.stop()
})

function total(counts: Record<string, number>) {
  return Object.values(counts).reduce((sum, n) => sum + n, 0)
}

const extraTables = {
  'business.generation_history': 1,
  'business.generation_history_events': 1,
  'business.project_create_intents': 1,
  'business.hypit_build_runs': 1,
  'business.hypit_media_runs': 1,
  'business.hypit_media_receipts': 1,
  'business.image_order_bindings': 1,
  'business.text_usage_orders': 1,
  'business.bundle_batches': 1,
  'business.bundle_entries': 1,
  'business.bundle_copies': 1,
}

function assertFixtureCounts(actualCounts: Record<string, number>) {
  const previous = { ...actualCounts }
  for (const [table, count] of Object.entries(extraTables)) {
    assert.equal(previous[table], count, table)
    delete previous[table]
  }
  assert.equal(total(previous), 163)
  const { 'business.ic_system_prompts': prompts, ...existing } = previous
  assert.deepEqual(existing, originalCounts)
  assert.equal(total(existing), 162)
  assert.equal(prompts, 1)
}

test('从空库迁移、重复迁移不产生重复数据并读回合成记录', async () => {
  const counts = { ...originalCounts, ...extraTables, 'business.ic_system_prompts': 1 }
  assert.deepEqual(expectedTableCounts(batch), counts)
  const beforeHistory =
    expectedTotal(batch) -
    counts['business.generation_history'] -
    counts['business.generation_history_events']
  const priorTotal = beforeHistory - counts['business.project_create_intents']
  const prior =
    priorTotal -
    total({
      text: counts['business.text_usage_orders'],
      runs: counts['business.hypit_media_runs'],
      receipts: counts['business.hypit_media_receipts'],
    })
  assert.equal(prior - counts['business.hypit_build_runs'], 167)
  assert.equal(prior, 168)
  assert.equal(priorTotal, 171)
  assert.equal(beforeHistory, 172)
  assert.equal(expectedTotal(batch), 174)
  assert.ok(existsSync(join(packageDirectory(), 'generated/auth/client.ts')))
  assert.ok(existsSync(join(packageDirectory(), 'generated/business/client.ts')))
  const beforeSummary = await summarizeSpace(container.adminUrl, database)
  assert.equal(beforeSummary.totalCount, expectedTotal(batch))
  const actualCounts = Object.fromEntries(
    Object.entries(beforeSummary.tables).map(([name, table]) => [name, table.count]),
  )
  assertFixtureCounts(actualCounts)

  const repeated = await migrateAll(space.migrationEnv)
  assert.match(repeated.auth, /No pending migrations to apply/)
  assert.match(repeated.business, /No pending migrations to apply/)
  const afterSummary = await summarizeSpace(container.adminUrl, database)
  assert.deepEqual(afterSummary, beforeSummary)

  const db = await createRuntimeDatabase(space.runtimeEnv)
  try {
    assert.deepEqual(await db.currentRoles(), {
      auth: 'auth_app',
      identity: 'identity_app',
      project: 'project_app',
      assets: 'assets_app',
      templates: 'templates_app',
      canvas: 'canvas_app',
      books: 'books_app',
      imports: 'imports_app',
      delivery: 'delivery_app',
      library: 'library_app',
      gallery: 'gallery_app',
      observability: 'observability_app',
      jm: 'jm_app',
      workflows: 'workflows_app',
    })
    await assertSeededReadback(db, batch)
  } finally {
    await db.disconnect()
  }
})

test('JM-014 成片格式约束允许高清和低清两档，并继续限制编码与音轨', async () => {
  const url = space.runtimeEnv.OPTISENSUS_JM_DATABASE_URL
  assert.ok(url)
  const db = new Client({ connectionString: url })
  await db.connect()
  try {
    await db.query('BEGIN')
    const rows = await db.query<{ id: string }>(
      'SELECT id FROM business.jm_final_compositions ORDER BY id LIMIT 1',
    )
    assert.equal(rows.rows.length, 1)
    const id = rows.rows[0]!.id
    for (const [width, height] of [
      [720, 1280],
      [480, 854],
      [720, 1280],
    ] as const) {
      await db.query('UPDATE business.jm_final_compositions SET width=$1, height=$2 WHERE id=$3', [
        width,
        height,
        id,
      ])
    }
    const rejectedFields: Array<[string, string[]]> = [
      ['width=$1, height=$2', ['480', '1280']],
      ['width=$1, height=$2', ['720', '854']],
      ['width=$1, height=$2', ['640', '854']],
      ['fps=$1', ['30']],
      ['video_codec=$1', ['vp9']],
      ['pixel_format=$1', ['yuv444p']],
      ['audio_codec=$1', ['mp3']],
      ['audio_channels=$1', ['2']],
      ['audio_sample_rate=$1', ['48000']],
    ]
    for (const [assignment, values] of rejectedFields) {
      await rejected(
        db,
        `UPDATE business.jm_final_compositions SET ${assignment} WHERE id=$${values.length + 1}`,
        '23514',
        [...values, id],
      )
    }
  } finally {
    await db.query('ROLLBACK')
    await db.end()
  }
})

test('SH-004 独立提示词表只含一条 IC 合成配置，五项及归属逐字段读回', async () => {
  const db = await createRuntimeDatabase(space.runtimeEnv)
  try {
    assert.deepEqual(await db.identity.icSystemPrompts.findMany(), [
      {
        id: 'ic-prompts-a1',
        workspaceId: 'workspace-a1',
        ownerNamespace: 'synthetic-owner-a1-ic',
        image: 'synthetic',
        video: '',
        text: '',
        workflow: '',
        workflowAgent: '',
        skills: [],
        skillsVersion: 0n,
        updatedByUserId: 'user-a1',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ])
  } finally {
    await db.disconnect()
  }
})

test('非 UTC 服务器时区下数据库会话固定为 UTC', async () => {
  const assetsUrl = space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL
  assert.ok(assetsUrl)
  const client = await connectGeneratedClient('business', assetsUrl)
  try {
    const raw = client as unknown as {
      $queryRaw<T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T>
    }
    const session = await raw.$queryRaw<{ readonly timezone: string; readonly localOffsetSeconds: number }[]>`
        SELECT
          current_setting('TimeZone')::text AS "timezone",
          EXTRACT(EPOCH FROM (
            CURRENT_TIMESTAMP::timestamp - (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
          ))::int AS "localOffsetSeconds"
      `
    assert.deepEqual(session, [{ timezone: 'UTC', localOffsetSeconds: 0 }])

    const persisted = await client.asset.create({
      data: {
        id: 'timezone-regression',
        workspaceId: 'workspace-timezone-regression',
        ownerNamespace: 'cy',
        name: 'timezone-regression',
      },
    })
    assert.ok(persisted.createdAt instanceof Date)
    assert.ok(Math.abs(Date.now() - persisted.createdAt.getTime()) < 5_000)
  } finally {
    await client.asset.deleteMany({ where: { id: 'timezone-regression' } })
    await client.$disconnect()
  }
})

test('启动入口以运行时角色读回合成记录', async () => {
  const output = await runStartScript(space.runtimeEnv)
  assert.equal(output.status, 'ready')
  assert.equal(output.service, 'optisensus-database')
  assert.deepEqual(output.roles, {
    auth: 'auth_app',
    identity: 'identity_app',
    project: 'project_app',
    assets: 'assets_app',
    templates: 'templates_app',
    canvas: 'canvas_app',
    books: 'books_app',
    imports: 'imports_app',
    delivery: 'delivery_app',
    library: 'library_app',
    gallery: 'gallery_app',
    observability: 'observability_app',
    jm: 'jm_app',
    workflows: 'workflows_app',
  })
  assert.deepEqual(output.counts, expectedTableCounts(batch))
})

test('运行时角色跨域跨模块读写与建表被拒，迁移角色不进入应用', async () => {
  await assertRuntimeRoleBoundary(container.adminUrl, database, passwords)
  await assertMigrationRoleBoundary(container.adminUrl, database, passwords)

  const migratorUrl = connectionUrl(container.adminUrl, {
    username: 'auth_migrator',
    password: passwords.auth_migrator,
    database,
    schema: 'auth',
  })
  await assert.rejects(
    () => createRuntimeDatabase({ ...space.runtimeEnv, OPTISENSUS_AUTH_DATABASE_URL: migratorUrl }),
    /迁移角色/,
  )

  const wrongRoleUrl = connectionUrl(container.adminUrl, {
    username: 'auth_app',
    password: passwords.auth_app,
    database,
    schema: 'business',
  })
  const wrongClient = await connectGeneratedClient('business', wrongRoleUrl)
  try {
    await assert.rejects(() => wrongClient.workbenchEntitlement.findMany(), /permission denied|42501/i)
  } finally {
    await wrongClient.$disconnect()
  }
})

test('DATA-001 原包导入业务约束、跨台引用与撤回保留副本', async () => {
  const connectionString = space.runtimeEnv.OPTISENSUS_IMPORTS_DATABASE_URL
  assert.ok(connectionString)
  const db = new Client({ connectionString })
  await db.connect()
  try {
    await db.query('BEGIN')
    assert.equal(
      (await db.query<{ current_user: string }>('SELECT current_user')).rows[0]!.current_user,
      'imports_app',
    )
    await assertBatchPolicy(db)
    await assertEntryPolicy(db)
    await assertCopyPolicy(db)
  } finally {
    await db.query('ROLLBACK')
    await db.end()
  }
})

async function rejected(db: Client, sql: string, code: string, params: Array<string | number> = []) {
  await db.query('SAVEPOINT probe')
  await assert.rejects(db.query(sql, params), { code })
  await db.query('ROLLBACK TO SAVEPOINT probe')
  await db.query('RELEASE SAVEPOINT probe')
}

async function assertBatchPolicy(db: Client) {
  const insert = `INSERT INTO business.bundle_batches
    (id,source,workbench,source_sha256,version,status,created_by_user_id,report)
    VALUES ($1,$2,$2,repeat('a',64),$3,'active','synthetic','{}')`
  await rejected(db, "DELETE FROM business.bundle_batches WHERE source='tutorial'", '23503')
  await db.query(insert, ['ic', 'ic', 1])
  await rejected(db, insert, '23505', ['second', 'ic', '2'])
  for (const field of [
    "status='other'",
    'version=0',
    "source='tutorial', workbench='cy'",
    "source='unknown'",
    "source='jm'",
    "source_sha256=' '",
  ]) {
    await rejected(db, `UPDATE business.bundle_batches SET ${field} WHERE id='ic'`, '23514')
  }
  await db.query("UPDATE business.bundle_batches SET status='superseded' WHERE id='ic'")
  await db.query(insert, ['second', 'ic', 2])
  await rejected(db, "UPDATE business.bundle_batches SET version=1 WHERE id='second'", '23505')
  for (const source of ['jm', 'cy']) await db.query(insert, [source, source, 1])
}

async function assertEntryPolicy(db: Client) {
  const entries = 'business.bundle_entries'
  await rejected(db, `DELETE FROM ${entries}`, '23503')
  await rejected(db, `UPDATE ${entries} SET batch_id='cy'`, '23503')
  await rejected(db, `UPDATE ${entries} SET media='{}'`, '23514')
  await rejected(db, `UPDATE ${entries} SET source_key=''`, '23514')
  const insert = `INSERT INTO business.bundle_entries (id,batch_id,workbench,source_key,kind,title,payload,media)
 SELECT 'other',$1,workbench,source_key,kind,title,payload,media FROM business.bundle_entries`
  const tutorial = await db.query<{ id: string }>(
    "SELECT id FROM business.bundle_batches WHERE source='tutorial'",
  )
  await rejected(db, insert, '23505', [tutorial.rows[0]!.id])
  await db.query(insert, ['second'])
}

async function assertCopyPolicy(db: Client) {
  const copies = 'business.bundle_copies'
  await rejected(db, `UPDATE ${copies} SET workbench='cy'`, '23503')
  await rejected(db, `UPDATE ${copies} SET revision=0`, '23514')
  await rejected(db, `UPDATE ${copies} SET request_id=''`, '23514')
  const insert = `INSERT INTO business.bundle_copies
 (id,entry_id,workspace_id,owner_namespace,workbench,user_id,request_id,title,payload,updated_at)
 SELECT 'other','other',workspace_id,owner_namespace,workbench,$1,request_id,title,payload,now()
 FROM business.bundle_copies`
  await rejected(db, insert, '23505', ['user-a1'])
  await db.query(insert, ['another'])
  await db.query(
    "UPDATE business.bundle_batches SET status='withdrawn',withdrawn_at=now(),withdrawn_by_user_id='synthetic' WHERE id='second'",
  )
  assert.deepEqual(
    (await db.query("SELECT id FROM business.bundle_batches WHERE source='ic' AND status='active'")).rows,
    [],
  )
  await rejected(db, "DELETE FROM business.bundle_batches WHERE id='second'", '23503')
  await rejected(db, "DELETE FROM business.bundle_entries WHERE id='other'", '23503')
  assert.deepEqual((await db.query('SELECT revision FROM business.bundle_copies ORDER BY id')).rows, [
    { revision: 1 },
    { revision: 1 },
  ])
  for (const table of ['bundle_batches', 'bundle_entries', 'bundle_copies']) {
    await rejected(db, 'TRUNCATE business.' + table + ' CASCADE', '42501')
  }
}

test('DATA-001 合成教程已撤回，不占正式来源版本，保留原报告、共享条目和个人副本', async () => {
  const db = await createRuntimeDatabase(space.runtimeEnv)
  try {
    const { bundleBatch, bundleEntry, bundleCopy } = db.imports
    assert.equal(await bundleBatch.count({ where: { status: 'active' } }), 0)
    assert.equal(await bundleBatch.count({ where: { source: { in: ['ic', 'cy', 'jm'] } } }), 0)
    const tutorial = await bundleBatch.findUnique({
      where: { source_version: { source: 'tutorial', version: 1 } },
    })
    assert.ok(tutorial)
    assert.equal(tutorial.status, 'withdrawn')
    assert.equal(tutorial.workbench, 'ic')
    assert.equal(tutorial.withdrawnByUserId, 'user-a1')
    assert.ok(tutorial.withdrawnAt instanceof Date)
    assert.deepEqual(tutorial.report, {
      counts: { discovered: 1, shared: 1, personal: 0, held: 0, failed: 0, excluded: 0 },
      rows: [{ key: 'synthetic-entry', status: 'shared', reason: 'approved' }],
    })
    const entry = await bundleEntry.findUnique({
      where: { batchId_sourceKey: { batchId: tutorial.id, sourceKey: 'synthetic-entry' } },
    })
    assert.ok(entry)
    assert.equal(entry.ownerUserId, null)
    assert.deepEqual(entry.media, [])
    const copy = await bundleCopy.findUnique({
      where: {
        ownerNamespace_userId_requestId: {
          ownerNamespace: 'synthetic-owner-a1-ic',
          userId: 'user-a1',
          requestId: 'bundle-request-a1',
        },
      },
    })
    assert.ok(copy)
    assert.equal(copy.entryId, entry.id)
    assert.equal(copy.revision, 1)
  } finally {
    await db.disconnect()
  }
})
