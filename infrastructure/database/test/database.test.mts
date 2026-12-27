import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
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

test('从空库迁移、重复迁移不产生重复数据并读回合成记录', async () => {
  const counts = { ...originalCounts, 'business.ic_system_prompts': 1 }
  assert.deepEqual(expectedTableCounts(batch), counts)
  assert.equal(expectedTotal(batch), 164)
  assert.ok(existsSync(join(packageDirectory(), 'generated/auth/client.ts')))
  assert.ok(existsSync(join(packageDirectory(), 'generated/business/client.ts')))
  const beforeSummary = await summarizeSpace(container.adminUrl, database)
  assert.equal(beforeSummary.totalCount, expectedTotal(batch))
  const actualCounts = Object.fromEntries(
    Object.entries(beforeSummary.tables).map(([name, table]) => [name, table.count]),
  )
  const { 'business.ic_system_prompts': prompts, ...existing } = actualCounts
  assert.deepEqual(existing, originalCounts)
  assert.equal(
    Object.values(existing).reduce((total, n) => total + n, 0),
    163,
  )
  assert.equal(prompts, 1)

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
