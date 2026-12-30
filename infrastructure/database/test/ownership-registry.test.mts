import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { originalCounts } from './pre-ic-prompt-counts.mts'
import { OWNERSHIP } from '../src/roles.mts'
import {
  checkAccess,
  validateRealTableRegistry,
  validateRegistry,
  type OwnershipRegistry,
  type RealTableEvidence,
} from '../../../tools/dev/ownership.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))

function migrationFiles(schema: 'auth' | 'business'): string[] {
  const files: string[] = []
  const walk = (path: string): void => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.sql')) files.push(full)
    }
  }
  walk(join(root, 'infrastructure/database/prisma', schema, 'migrations'))
  return files.sort()
}

function evidence(): RealTableEvidence {
  return {
    schemas: (['auth', 'business'] as const).map((schema) => ({
      schema,
      source: readFileSync(join(root, `infrastructure/database/prisma/${schema}/schema.prisma`), 'utf8'),
    })),
    migrations: (['auth', 'business'] as const).map((schema) => ({
      schema,
      sources: migrationFiles(schema).map((full) => ({
        file: relative(root, full),
        source: readFileSync(full, 'utf8'),
      })),
    })),
    roles: OWNERSHIP,
  }
}

function registry(): OwnershipRegistry {
  return JSON.parse(readFileSync(join(root, 'tools/dev/ownership.json'), 'utf8')) as OwnershipRegistry
}

function cloneRegistry(): OwnershipRegistry {
  return structuredClone(registry())
}

const bundles = [
  ['bundle_batches', 'bundleBatch', 'BundleBatch'],
  ['bundle_entries', 'bundleEntry', 'BundleEntry'],
  ['bundle_copies', 'bundleCopy', 'BundleCopy'],
] as const
const bundleNames = new Set(bundles.map(([table]) => 'business.' + table))

test('DATA-001 三表限 imports_app 及两处导入存储入口', () => {
  const current = registry()
  const sources = current.sources['platform/imports']
  assert.deepEqual(sources, ['apps/api/src/imports-store.ts', 'apps/api/src/bundle-store.ts'])
  for (const [table, delegate, model] of bundles) {
    const row = { schema: 'business', table, owner: 'platform/imports', role: 'imports_app' }
    assert.deepEqual(
      current.tables.filter((t) => t.table === table),
      [{ ...row, model: delegate }],
    )
    assert.deepEqual(
      OWNERSHIP.filter((t) => t.table === table),
      [{ ...row, model, delegate }],
    )
    for (const statement of ['tx.' + delegate + '.create({})', 'DELETE FROM business.' + table]) {
      const check = (file: string) => checkAccess(file, statement, current.tables, current)
      for (const file of sources) assert.doesNotThrow(() => check(file))
      for (const file of ['apps/api/src/canvas-store.ts', 'apps/api/src/bundle-store-other.ts'])
        assert.throws(() => check(file), /数据所有权/)
    }
  }
})

test('SH-002 目录与 IC-007/008 生成历史仅素材模块写入，历史不可删除、审计只追加', () => {
  const policy = registry()
  for (const [table, delegate, grants] of [
    ['asset_catalog_entries', 'assetCatalogEntry', 'SELECT, UPDATE, INSERT'],
    ['asset_catalog_publications', 'assetCatalogPublication', 'SELECT, UPDATE, INSERT'],
    ['generation_history', 'generationHistory', 'SELECT, UPDATE, INSERT'],
    ['generation_history_events', 'generationHistoryEvent', 'SELECT, INSERT'],
  ] as const) {
    const rows = policy.tables.filter((row) => row.table === table)
    assert.deepEqual(rows, [
      { owner: 'platform/assets', schema: 'business', table, model: delegate, role: 'assets_app' },
    ])
    assert.throws(
      () =>
        checkAccess(
          'apps/api/src/canvas-store.ts',
          'tx.' + delegate + '.findMany({})',
          policy.tables,
          policy,
        ),
      /数据所有权/,
    )
    for (const invalid of [grants + ', DELETE', 'SELECT', 'SELECT, INSERT, UPDATE, DELETE']) {
      const changed = evidence()
      const expected = 'GRANT ' + grants + ' ON TABLE "business"."' + table + '"'
      const sql = changed.migrations.flatMap((m) => m.sources).find((file) => file.source.includes(expected))
      assert.ok(sql, table)
      sql.source = sql.source.replace(expected, expected.replace(grants, invalid))
      assert.throws(() => validateRealTableRegistry(policy, changed), /数据所有权/)
    }
  }
})

const assetTables = new Set([
  'asset_catalog_entries',
  'asset_catalog_publications',
  'generation_history',
  'generation_history_events',
  'hypit_build_runs',
  'hypit_media_runs',
  'hypit_media_receipts',
  'text_usage_orders',
])

test('SH-001 创建意图仅允许项目模块读写', () => {
  const current = registry()
  const row = {
    schema: 'business',
    table: 'project_create_intents',
    owner: 'platform/project',
    role: 'project_app',
  }
  assert.deepEqual(
    current.tables.filter((t) => t.table === row.table),
    [{ ...row, model: 'projectCreateIntent' }],
  )
  assert.deepEqual(
    OWNERSHIP.filter((t) => t.table === row.table),
    [{ ...row, model: 'ProjectCreateIntent', delegate: 'projectCreateIntent' }],
  )
  for (const statement of [
    'tx.projectCreateIntent.create({})',
    'SELECT * FROM business.project_create_intents',
  ]) {
    const check = (file: string) => checkAccess(file, statement, current.tables, current)
    assert.doesNotThrow(() => check('apps/api/src/access-project-store.ts'))
    assert.throws(() => check('apps/api/src/canvas-store.ts'), /数据所有权/)
  }
})

test('IC-NODE-WRITEBACK 原单登记仅允许画布存储访问', () => {
  const current = registry()
  const table = 'canvas_node_orders'
  const model = 'canvasNodeOrder'
  assert.deepEqual(
    current.tables.filter((row) => row.table === table),
    [{ owner: 'platform/canvas', schema: 'business', table, model, role: 'canvas_app' }],
  )
  const query = 'tx.canvasNodeOrder.findMany({})'
  assert.doesNotThrow(() => checkAccess('apps/api/src/canvas-node-orders.ts', query, current.tables, current))
  assert.throws(() => checkAccess('apps/api/src/book-store.ts', query, current.tables, current), /数据所有权/)
})

const clipboardTables = [
  ['canvas_clipboard_snapshots', 'canvasClipboardSnapshot'],
  ['canvas_clipboard_pastes', 'canvasClipboardPaste'],
] as const

test('IC-CLIPBOARD-CROSS 快照与粘贴回执归画布模块，未登记入口和其他角色不能访问', () => {
  const current = registry()
  for (const [table, model] of clipboardTables) {
    const row = { owner: 'platform/canvas', schema: 'business', table, model, role: 'canvas_app' }
    assert.deepEqual(
      current.tables.filter((item) => item.table === table),
      [row],
    )
    for (const query of ['tx.' + model + '.findMany({})', 'DELETE FROM business.' + table]) {
      const check = (file: string) => checkAccess(file, query, current.tables, current)
      assert.doesNotThrow(() => check('apps/api/src/canvas-clipboard-store.ts'))
      for (const file of ['apps/api/src/canvas-clipboard-service.ts', 'apps/api/src/book-store.ts'])
        assert.throws(() => check(file), /数据所有权/)
    }
  }
})

function checkClipboardTables(names: string[]) {
  const clipboardNames = clipboardTables.map(([table]) => 'business.' + table)
  assert.deepEqual(names.filter((name) => clipboardNames.includes(name)).sort(), clipboardNames.sort())
  return names.filter((name) => !clipboardNames.includes(name))
}

test('真实表登记与 roles.mts、两个 Prisma schema、中央迁移授权一致', () => {
  const current = registry()
  assert.doesNotThrow(() => validateRegistry(current))
  assert.doesNotThrow(() => validateRealTableRegistry(current, evidence()))
  const originalTables = Object.keys(originalCounts).sort()
  assert.equal(originalTables.length, 137)
  for (const entries of [current.tables, OWNERSHIP]) {
    for (const name of assetTables) {
      const runs = entries.filter((item) => item.table === name)
      assert.equal(runs.length, 1)
      assert.equal(runs[0]?.schema, 'business')
      assert.equal(runs[0]?.role, 'assets_app')
      assert.equal(runs[0]?.owner, 'platform/assets')
    }
    const withClipboard = entries
      .filter((item) => !assetTables.has(item.table))
      .map(({ schema, table }) => `${schema}.${table}`)
    const withIntent = checkNodeOrders(withClipboard)
    const namesWithOrders = withIntent.filter((name) => name !== 'business.project_create_intents')
    assert.equal(namesWithOrders.length, 142)
    const allNames = namesWithOrders.filter((name) => name !== 'business.image_order_bindings')
    assert.equal(allNames.length, 141)
    const names = allNames.filter((name) => !bundleNames.has(name))
    assert.deepEqual(names.filter((name) => name !== 'business.ic_system_prompts').sort(), originalTables)
    assert.equal(names.length, 138)
  }
  const registration = {
    schema: 'business',
    table: 'ic_system_prompts',
    owner: 'platform/identity',
    role: 'identity_app',
  }
  assert.deepEqual(
    current.tables.filter((row) => row.table === registration.table),
    [{ ...registration, model: 'icSystemPrompts' }],
  )
  assert.deepEqual(
    OWNERSHIP.filter((row) => row.table === registration.table),
    [{ ...registration, model: 'IcSystemPrompts', delegate: 'icSystemPrompts' }],
  )
  const owners = [...new Set(current.tables.map((row) => row.owner))].sort()
  assert.deepEqual(owners, [
    'platform/assets',
    'platform/auth',
    'platform/books',
    'platform/canvas',
    'platform/delivery',
    'platform/gallery',
    'platform/identity',
    'platform/imports',
    'platform/jm',
    'platform/library',
    'platform/observability',
    'platform/project',
    'platform/templates',
    'platform/workflows',
  ])
})

test('未登记的 Prisma 模型或中央迁移表会失败', () => {
  const missing = cloneRegistry()
  missing.tables = missing.tables.filter((row) => row.table !== 'templates')
  assert.throws(() => validateRealTableRegistry(missing, evidence()), /数据所有权/)

  const ghostSchema = evidence()
  ghostSchema.schemas[0]!.source += '\nmodel Ghost { id String @id @@map("ghosts") @@schema("auth") }\n'
  assert.throws(() => validateRealTableRegistry(registry(), ghostSchema), /数据所有权/)

  const ghostMigration = evidence()
  ghostMigration.migrations[0]!.sources[0]!.source += '\nCREATE TABLE "auth"."ghosts" ("id" TEXT);\n'
  assert.throws(() => validateRealTableRegistry(registry(), ghostMigration), /数据所有权/)
})

test('缺失授权、错误角色授权和 roles.mts 漂移会失败', () => {
  const missingGrant = evidence()
  for (const migration of missingGrant.migrations) {
    for (const source of migration.sources) {
      source.source = source.source.replace(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."templates" TO "templates_app";',
        '',
      )
    }
  }
  assert.throws(() => validateRealTableRegistry(registry(), missingGrant), /数据所有权/)

  const wrongGrant = evidence()
  for (const migration of wrongGrant.migrations) {
    for (const source of migration.sources) {
      source.source = source.source.replaceAll('TO "templates_app"', 'TO "identity_app"')
    }
  }
  assert.throws(() => validateRealTableRegistry(registry(), wrongGrant), /数据所有权/)

  const extraGrant = evidence()
  for (const migration of extraGrant.migrations) {
    for (const source of migration.sources) {
      source.source = source.source.replace(
        'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."templates" TO "templates_app";',
        'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "business"."templates" TO "templates_app";\nGRANT TRUNCATE ON TABLE "business"."templates" TO "templates_app";',
      )
    }
  }
  assert.throws(() => validateRealTableRegistry(registry(), extraGrant), /数据所有权/)

  const roles = OWNERSHIP.filter((entry) => entry.table !== 'template_versions')
  assert.throws(() => validateRealTableRegistry(registry(), { ...evidence(), roles }), /数据所有权/)
})

function checkNodeOrders(withClipboard: string[]) {
  const withIntent = checkClipboardTables(withClipboard).filter(
    (name) => name !== 'business.canvas_node_orders',
  )
  assert.equal(withClipboard.filter((name) => name === 'business.canvas_node_orders').length, 1)
  assert.equal(withIntent.length, 143)
  return withIntent
}
