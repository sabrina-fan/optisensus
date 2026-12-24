import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { Client, escapeIdentifier, escapeLiteral } from 'pg'
import {
  DATABASE_MARKER,
  UnsafeTestSpaceError,
  createRuntimeDatabase,
  databaseAdminUrl,
  provisionTestSpace,
  rebuildTestSpace,
  summarizeSpace,
  syntheticBatch,
  type RolePasswords,
  type RuntimeDatabase,
  type SyntheticBatch,
  type TestSpace,
} from '../src/index.mts'
import { startTestPostgres, type TestPostgres } from '../support/container.mts'
import { createRolePasswords } from '../support/passwords.mts'
import { expectedTotal } from '../support/readback.mts'

async function createRawDatabase(adminUrl: string, name: string, marker?: string): Promise<void> {
  const admin = new Client({ connectionString: adminUrl })
  await admin.connect()
  try {
    await admin.query(`CREATE DATABASE ${escapeIdentifier(name)}`)
    if (marker !== undefined) {
      await admin.query(`COMMENT ON DATABASE ${escapeIdentifier(name)} IS ${escapeLiteral(marker)}`)
    }
  } finally {
    await admin.end()
  }
  const target = new Client({ connectionString: databaseAdminUrl(adminUrl, name) })
  await target.connect()
  try {
    await target.query('CREATE TABLE public.sentinel (id integer PRIMARY KEY)')
    await target.query('INSERT INTO public.sentinel (id) VALUES (1)')
  } finally {
    await target.end()
  }
}

async function connectDatabase(adminUrl: string, database: string): Promise<Client> {
  const target = new Client({ connectionString: databaseAdminUrl(adminUrl, database) })
  await target.connect()
  return target
}

async function sentinelCount(adminUrl: string, name: string): Promise<number> {
  const target = await connectDatabase(adminUrl, name)
  try {
    const result = await target.query<{ count: number }>('SELECT count(*)::int AS count FROM public.sentinel')
    return result.rows[0]?.count ?? 0
  } finally {
    await target.end()
  }
}

async function projectIds(db: RuntimeDatabase): Promise<string[]> {
  const rows = await db.project.project.findMany()
  return rows.map((row) => String(row.id)).sort()
}

let container: TestPostgres
let passwords: RolePasswords
let token: string
let batchA1: SyntheticBatch
let batchA2: SyntheticBatch
let batchB: SyntheticBatch
let spaceA: TestSpace
let spaceB: TestSpace

before(async () => {
  container = await startTestPostgres()
  passwords = createRolePasswords()
  token = randomUUID().replaceAll('-', '').slice(0, 10)
  batchA1 = syntheticBatch('a1')
  batchA2 = syntheticBatch('a2')
  batchB = syntheticBatch('b1')
  spaceA = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: `optisensus_test_${token}_a`,
    passwords,
    batch: batchA1,
  })
  spaceB = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: `optisensus_test_${token}_b`,
    passwords,
    batch: batchB,
  })
})

after(async () => {
  await container.stop()
})

test('仅重建指定测试空间，另一批同名记录的数量与摘要不变', async () => {
  assert.equal(batchA1.names.user, batchB.names.user)
  assert.equal(batchA1.names.project, batchB.names.project)
  assert.equal(batchA1.names.asset, batchB.names.asset)
  const beforeA = await summarizeSpace(container.adminUrl, spaceA.database)
  const beforeB = await summarizeSpace(container.adminUrl, spaceB.database)
  assert.equal(beforeA.totalCount, expectedTotal(batchA1))
  assert.equal(beforeB.totalCount, expectedTotal(batchB))
  assert.notEqual(beforeA.digest, beforeB.digest)

  const rebuiltA = await rebuildTestSpace({
    adminUrl: container.adminUrl,
    database: spaceA.database,
    passwords,
    batch: batchA2,
  })
  const afterA = await summarizeSpace(container.adminUrl, spaceA.database)
  const afterB = await summarizeSpace(container.adminUrl, spaceB.database)
  assert.deepEqual(afterB, beforeB)
  assert.equal(afterA.totalCount, expectedTotal(batchA2))
  assert.notEqual(afterA.digest, beforeA.digest)
  assert.notEqual(afterA.digest, beforeB.digest)

  const dbA = await createRuntimeDatabase(rebuiltA.runtimeEnv)
  try {
    assert.deepEqual(await projectIds(dbA), batchA2.business.projects.map((row) => String(row.id)).sort())
  } finally {
    await dbA.disconnect()
  }
  const dbB = await createRuntimeDatabase(spaceB.runtimeEnv)
  try {
    assert.deepEqual(await projectIds(dbB), batchB.business.projects.map((row) => String(row.id)).sort())
  } finally {
    await dbB.disconnect()
  }
})

test('误指非测试库或缺少测试标记时拒绝执行且不修改数据', async () => {
  const production = `optisensus_prod_${token}`
  const unmarked = `optisensus_test_${token}_raw`
  await createRawDatabase(container.adminUrl, production, DATABASE_MARKER)
  await createRawDatabase(container.adminUrl, unmarked)
  const base = { adminUrl: container.adminUrl, passwords, batch: batchA2 }

  await assert.rejects(
    () => rebuildTestSpace({ ...base, database: production }),
    (error: unknown) => error instanceof UnsafeTestSpaceError && error.message.includes('optisensus_test_'),
  )
  await assert.rejects(
    () => rebuildTestSpace({ ...base, database: unmarked }),
    (error: unknown) => error instanceof UnsafeTestSpaceError && error.message.includes('测试库标记'),
  )
  await assert.rejects(() => rebuildTestSpace({ ...base, database: 'postgres' }), UnsafeTestSpaceError)
  await assert.rejects(
    () => provisionTestSpace({ adminUrl: container.adminUrl, database: unmarked, passwords, batch: batchA2 }),
    (error: unknown) => error instanceof UnsafeTestSpaceError && error.message.includes('已存在'),
  )
  assert.equal(await sentinelCount(container.adminUrl, production), 1)
  assert.equal(await sentinelCount(container.adminUrl, unmarked), 1)
})

test('存在跨区依赖视图或约束时拒绝重建并保留原数据', async () => {
  const database = `optisensus_test_${token}_dep`
  const batch = syntheticBatch('c1')
  const target = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database,
    passwords,
    batch,
  })
  const before = await summarizeSpace(container.adminUrl, database)
  const setup = await connectDatabase(container.adminUrl, database)
  try {
    await setup.query('CREATE SCHEMA "external_report"')
    await setup.query(
      'CREATE VIEW "external_report"."project_names" AS SELECT "id", "name" FROM "business"."projects"',
    )
    await setup.query(
      'CREATE TABLE "external_report"."project_refs" ("project_id" text NOT NULL REFERENCES "business"."projects" ("id"))',
    )
    await setup.query(
      'INSERT INTO "external_report"."project_refs" ("project_id") SELECT "id" FROM "business"."projects" LIMIT 1',
    )
  } finally {
    await setup.end()
  }

  await assert.rejects(
    () =>
      rebuildTestSpace({
        adminUrl: container.adminUrl,
        database,
        passwords,
        batch: syntheticBatch('c2'),
      }),
    (error: unknown) => error instanceof UnsafeTestSpaceError && error.message.includes('跨区依赖'),
  )
  const after = await summarizeSpace(container.adminUrl, database)
  assert.deepEqual(after, before)

  const check = await connectDatabase(container.adminUrl, database)
  try {
    const view = await check.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM "external_report"."project_names"',
    )
    assert.equal(view.rows[0]?.count, batch.business.projects.length)
    const refs = await check.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM "external_report"."project_refs"',
    )
    assert.equal(refs.rows[0]?.count, 1)
  } finally {
    await check.end()
  }
  const db = await createRuntimeDatabase(target.runtimeEnv)
  try {
    assert.deepEqual(await projectIds(db), batch.business.projects.map((row) => String(row.id)).sort())
  } finally {
    await db.disconnect()
  }
})
