import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import type { PersonalAssetRecord, PersonalAssetScope } from '../src/personal-assets/types.ts'
import type {
  Adapter,
  AdapterContext,
  AdapterResult,
  MigrationCommand,
  MigrationDeps,
  PersonalAssetCompareAndRemove,
  MigrationPersonalAssetStore,
  MigrationProjectMapping,
  MigrationReport,
  MigrationRequest,
  MigrationScope,
} from '../src/original-migration/index.ts'
import { mappedResult } from './support/original-migration-unit-fixtures.mts'

const { LocalObjectStorePlatform, personalAssetHolderId, runOriginalMigration } = (await import(
  new URL('../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../src/original-migration/index.ts')

type Platform = InstanceType<typeof LocalObjectStorePlatform>
type PersonalTarget = AdapterResult['targets'][number]

async function temporaryDirectory(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'original-migration-shared-safety-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

async function sourceFile(root: string): Promise<string> {
  const source = join(root, 'source')
  await mkdir(source, { recursive: true, mode: 0o700 })
  await writeFile(join(source, 'note.txt'), 'synthetic-safe-source', { mode: 0o600 })
  return source
}

function pathsOf(root: string) {
  return {
    ledgerFile: join(root, 'migration-ledger.sqlite'),
    artifactsDir: join(root, 'artifacts'),
    objectStoreDir: join(root, 'object-store'),
  }
}

function baseScope(): MigrationScope {
  return { workspaceId: 'ws-shared-safety', ownerNamespace: 'ns-shared-safety', userId: 'user-shared-safety' }
}

function projectMapping(projectId: string): MigrationProjectMapping {
  return { workbench: 'ic', sourceKind: 'ic-zip', sourceProjectId: 'source-project', projectId }
}

async function assertExplicitScopeIsolation(input: {
  request: MigrationRequest
  deps: MigrationDeps
  scope: MigrationScope
}): Promise<void> {
  const { request, deps, scope } = input
  const crossUser: MigrationRequest = { ...request, scope: { ...scope, userId: 'other-user' } }
  const commands: MigrationCommand[] = ['plan', 'apply', 'verify', 'rollback', 'report']
  for (const command of commands) {
    await assert.rejects(runOriginalMigration(command, crossUser, deps), /MIGRATION_BATCH_SCOPE_CONFLICT/u)
  }
  const variants: MigrationRequest[] = [
    { ...request, scope: { ...scope, workspaceId: 'other-workspace' } },
    { ...request, scope: { ...scope, ownerNamespace: 'other-namespace' } },
    { ...request, scope: { ...scope, ownerNamespaces: { ic: 'other-ic' } } },
    { ...request, projectMappings: [projectMapping('project-other')] },
  ]
  for (const variant of variants) {
    await assert.rejects(runOriginalMigration('report', variant, deps), /MIGRATION_BATCH_SCOPE_CONFLICT/u)
  }
  const unchanged = await runOriginalMigration('report', request, deps)
  assert.equal(unchanged.batchId, request.batchId)
  assert.equal(unchanged.summary.files, 1)
}

function clearScopeFingerprint(path: string, batchId: string): void {
  const db = new DatabaseSync(path)
  try {
    db.prepare('UPDATE [batches] SET scope_fingerprint = NULL WHERE id = ?').run(batchId)
  } finally {
    db.close()
  }
}

async function assertAutomaticBatchKeys(input: {
  root: string
  source: string
  scope: MigrationScope
  deps: MigrationDeps
}): Promise<void> {
  const { root, source, scope, deps } = input
  const autoRoot = join(root, 'auto')
  await mkdir(autoRoot, { recursive: true, mode: 0o700 })
  const paths = pathsOf(autoRoot)
  const mappings = [projectMapping('project-one'), projectMapping('project-two')]
  const requests: MigrationRequest[] = [
    { sources: [source], scope, paths },
    { sources: [source], scope: { ...scope, userId: 'auto-other-user' }, paths },
    { sources: [source], scope: { ...scope, workspaceId: 'auto-other-workspace' }, paths },
    { sources: [source], scope: { ...scope, ownerNamespace: 'auto-other-namespace' }, paths },
    { sources: [source], scope: { ...scope, ownerNamespaces: { ic: 'a', cy: 'b', jm: 'c' } }, paths },
    { sources: [source], scope, paths, projectMappings: mappings },
    { sources: [source], scope, paths, projectMappings: [projectMapping('project-three')] },
  ]
  const ids: string[] = []
  for (const request of requests) {
    ids.push((await runOriginalMigration('plan', request, deps)).batchId)
  }
  assert.equal(new Set(ids).size, ids.length)
  const ordered = await runOriginalMigration(
    'plan',
    { sources: [source], scope, paths, projectMappings: mappings },
    deps,
  )
  const reordered = await runOriginalMigration(
    'plan',
    { sources: [source], scope, paths, projectMappings: [...mappings].reverse() },
    deps,
  )
  assert.equal(reordered.batchId, ordered.batchId)
}

test('批次作用域指纹隔离自动键、显式键、全部读命令与旧记录', { timeout: 180_000 }, async (t) => {
  const root = await temporaryDirectory(t)
  const source = await sourceFile(root)
  const paths = pathsOf(root)
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  t.after(() => platform.close())
  const deps = { platform } as MigrationDeps
  const scope = baseScope()
  const request: MigrationRequest = { sources: [source], scope, paths, batchId: 'mig_scope_guard' }
  const planned = await runOriginalMigration('plan', request, deps)
  assert.equal(planned.batchId, request.batchId)
  await assertExplicitScopeIsolation({ request, deps, scope })
  clearScopeFingerprint(paths.ledgerFile, request.batchId!)
  await assert.rejects(runOriginalMigration('report', request, deps), /MIGRATION_BATCH_SCOPE_UNVERIFIED/u)
  await assertAutomaticBatchKeys({ root, source, scope, deps })
})

function personalEntry(input: {
  id: string
  assetVersionId: string
  activeReferences?: number
}): PersonalAssetRecord {
  const reference = {
    id: `ref_${input.id}`,
    entryId: input.id,
    target: 'canvas:test',
    state: 'active',
    assetVersionId: input.assetVersionId,
    holderId: `holder:${input.id}`,
    generation: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
  return {
    id: input.id,
    kind: 'video',
    title: `synthetic-${input.id}`,
    content: null,
    assetVersionId: input.assetVersionId,
    tags: [],
    category: null,
    source: null,
    metadata: null,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    file: null,
    references: Array.from({ length: input.activeReferences ?? 0 }, () => reference),
  }
}

async function uploadVersion(
  platform: Platform,
  scope: MigrationScope,
  name: string,
  data: Buffer,
): Promise<string> {
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  const upload = await platform.createUpload(caller, {
    fileName: name,
    contentType: 'video/mp4',
    byteSize: data.byteLength,
  })
  assert.equal(await platform.uploadPart(`${upload.uploadGrant!.url}?partNumber=1`, data, 'video/mp4'), true)
  const completed = await platform.completeUpload(caller, upload.uploadId, {
    sha256: createHash('sha256').update(data).digest('hex'),
    byteSize: data.byteLength,
  })
  return completed.version.versionId
}

function personalScope(scope: MigrationScope) {
  return {
    userId: scope.userId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'ic' as const,
  }
}

function matchesPersonalScope(
  actual: { userId: string; workspaceId: string; ownerNamespace: string; workbench: string },
  expected: ReturnType<typeof personalScope>,
): boolean {
  return (
    actual.userId === expected.userId &&
    actual.workspaceId === expected.workspaceId &&
    actual.ownerNamespace === expected.ownerNamespace &&
    actual.workbench === expected.workbench
  )
}

function personalStore(input: {
  scope: MigrationScope
  entries: Map<string, PersonalAssetRecord>
  removed: string[]
}): MigrationPersonalAssetStore {
  const expected = personalScope(input.scope)
  return {
    entry: async (scope: PersonalAssetScope, entryId: string) =>
      matchesPersonalScope(scope, expected) ? (input.entries.get(entryId) ?? null) : null,
    createEntries: async () => {
      throw new Error('UNEXPECTED_CREATE_ENTRIES')
    },
    sync: async () => {
      throw new Error('UNEXPECTED_SYNC')
    },
    removeIfUnchanged: async ({ scope, entryId }: Parameters<PersonalAssetCompareAndRemove>[0]) => {
      if (!matchesPersonalScope(scope, expected) || !input.entries.has(entryId)) return { removed: false }
      input.entries.delete(entryId)
      input.removed.push(entryId)
      return { removed: true }
    },
  } as unknown as MigrationPersonalAssetStore
}

function personalResult(context: AdapterContext, targets: readonly PersonalTarget[]): AdapterResult {
  const base = mappedResult(context, {
    status: 'created',
    targetKind: 'personal_asset',
    targetId: targets[0]?.id ?? 'entry',
    targets,
  })
  return {
    ...base,
    mappings: base.mappings.map((mapping, index) => ({
      ...mapping,
      status: targets[index]?.status ?? mapping.status,
    })),
  }
}

function personalAdapter(versions: ReadonlyMap<string, string>, targets: readonly PersonalTarget[]): Adapter {
  return async (context: AdapterContext): Promise<AdapterResult> => {
    const caller = { ownerNamespace: context.scope.ownerNamespace, actorId: context.scope.userId }
    for (const [entryId, versionId] of versions) {
      await context.deps.platform.acquireHold(caller, versionId, personalAssetHolderId(entryId))
    }
    return personalResult(context, targets)
  }
}

function mixedPersonalTargets(): readonly PersonalTarget[] {
  return [
    { kind: 'personal_asset', id: 'entry-removed', status: 'created', rollback: 'removed' },
    { kind: 'personal_asset', id: 'entry-modified', status: 'created', rollback: 'removed' },
    { kind: 'personal_asset', id: 'entry-referenced', status: 'created', rollback: 'removed' },
    { kind: 'personal_asset', id: 'entry-reused', status: 'reused', rollback: 'retained' },
  ]
}

function assertRollbackChecks(report: MigrationReport): void {
  const checks = report.checks.filter((check) => check.id.startsWith('rollback_'))
  assert.ok(checks.length > 0)
  assert.ok(checks.every((check) => check.status !== 'failed'))
}

function targetReason(report: MigrationReport, id: string): string {
  const rollback = report.rollback
  assert.ok(rollback)
  const target = rollback.targets.find((item) => item.id === id)
  assert.ok(target)
  return target.reasonCodes[0] ?? ''
}

async function personalFixture(t: TestContext) {
  const root = await temporaryDirectory(t)
  const source = await sourceFile(root)
  const originalBytes = await readFile(join(source, 'note.txt'))
  const paths = pathsOf(root)
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  t.after(() => platform.close())
  const scope = baseScope()
  return { source, originalBytes, paths, platform, scope }
}

async function mixedPersonalSetup(input: {
  source: string
  paths: ReturnType<typeof pathsOf>
  platform: Platform
  scope: MigrationScope
}) {
  const { source, paths, platform, scope } = input
  const versions = new Map([
    ['entry-removed', await uploadVersion(platform, scope, 'removed.mp4', Buffer.from('synthetic-a'))],
    ['entry-modified', await uploadVersion(platform, scope, 'modified.mp4', Buffer.from('synthetic-b'))],
    ['entry-referenced', await uploadVersion(platform, scope, 'referenced.mp4', Buffer.from('synthetic-c'))],
    ['entry-reused', await uploadVersion(platform, scope, 'reused.mp4', Buffer.from('synthetic-d'))],
  ])
  const entries = new Map<string, PersonalAssetRecord>([
    ['entry-removed', personalEntry({ id: 'entry-removed', assetVersionId: versions.get('entry-removed')! })],
    [
      'entry-modified',
      personalEntry({ id: 'entry-modified', assetVersionId: versions.get('entry-modified')! }),
    ],
    [
      'entry-referenced',
      personalEntry({
        id: 'entry-referenced',
        assetVersionId: versions.get('entry-referenced')!,
        activeReferences: 1,
      }),
    ],
    ['entry-reused', personalEntry({ id: 'entry-reused', assetVersionId: versions.get('entry-reused')! })],
  ])
  const removed: string[] = []
  const deps = {
    platform,
    personalAssets: personalStore({ scope, entries, removed }),
  } as unknown as MigrationDeps
  const request: MigrationRequest = { sources: [source], scope, paths, batchId: 'mig_personal_safety' }
  const createdVersions = new Map(
    ['entry-removed', 'entry-modified', 'entry-referenced'].map((id) => [id, versions.get(id)!]),
  )
  const options = { adapters: { 'raw-file': personalAdapter(createdVersions, mixedPersonalTargets()) } }
  return { entries, removed, deps, request, options }
}

test('个人资产回滚只删本批 created 且未改无引用项，后改、活动引用与复用保留', async (t) => {
  const { source, originalBytes, paths, platform, scope } = await personalFixture(t)
  const { entries, removed, deps, request, options } = await mixedPersonalSetup({
    source,
    paths,
    platform,
    scope,
  })
  const applied = await runOriginalMigration('apply', request, deps, options)
  assert.equal(applied.thisRun.targetsCreated, 3)
  assert.equal(applied.thisRun.targetsReused, 1)
  assert.equal(platform.batchHoldCount(request.batchId!), 3)
  const modified = entries.get('entry-modified')!
  Object.assign(modified, { title: 'user-progress-after-migration', updatedAt: '2026-01-03T00:00:00.000Z' })
  const rolledBack = await runOriginalMigration('rollback', request, deps, options)
  assert.deepEqual(removed, ['entry-removed'])
  const rollback = rolledBack.rollback
  assert.ok(rollback)
  assert.equal(rollback.removed, 1)
  assert.equal(rollback.retained, 2)
  assert.equal(rollback.releasedObjects, 1)
  assert.equal(rollback.retainedHolds, 2)
  assert.equal(platform.batchHoldCount(request.batchId!), 2)
  assert.deepEqual([...entries.keys()].sort(), ['entry-modified', 'entry-referenced', 'entry-reused'])
  const modifiedEntry = entries.get('entry-modified')
  assert.ok(modifiedEntry)
  assert.equal(modifiedEntry.title, 'user-progress-after-migration')
  assert.equal(targetReason(rolledBack, 'entry-modified'), 'TARGET_MODIFIED_AFTER_MIGRATION')
  assert.equal(targetReason(rolledBack, 'entry-referenced'), 'PERSONAL_ASSET_HAS_ACTIVE_REFERENCES')
  assertRollbackChecks(rolledBack)
  assert.deepEqual(await readFile(join(source, 'note.txt')), originalBytes)
  const repeated = await runOriginalMigration('rollback', request, deps, options)
  assert.deepEqual(removed, ['entry-removed'])
  const repeatedRollback = repeated.rollback
  assert.ok(repeatedRollback)
  assert.equal(repeatedRollback.removed, 1)
  assert.equal(repeatedRollback.retained, 2)
  assert.equal(platform.batchHoldCount(request.batchId!), 2)
})

test('个人资产删除后释放持有失败时保留持有且不误报已移除', async (t) => {
  const { source, paths, platform, scope } = await personalFixture(t)
  const versionId = await uploadVersion(platform, scope, 'held.mp4', Buffer.from('synthetic-held'))
  const entries = new Map([['entry-held', personalEntry({ id: 'entry-held', assetVersionId: versionId })]])
  const removed: string[] = []
  const deps = {
    platform,
    personalAssets: personalStore({ scope, entries, removed }),
  } as unknown as MigrationDeps
  const request: MigrationRequest = { sources: [source], scope, paths, batchId: 'mig_personal_hold_failure' }
  const target: PersonalTarget = {
    kind: 'personal_asset',
    id: 'entry-held',
    status: 'created',
    rollback: 'removed',
  }
  const options = {
    adapters: { 'raw-file': personalAdapter(new Map([['entry-held', versionId]]), [target]) },
  }
  await runOriginalMigration('apply', request, deps, options)
  Object.defineProperty(platform, 'releaseHold', {
    value: async () => {
      throw new Error('SYNTHETIC_HOLD_RELEASE_FAILURE')
    },
  })
  const rolledBack = await runOriginalMigration('rollback', request, deps, options)
  assert.deepEqual(removed, ['entry-held'])
  assert.equal(rolledBack.rollback?.removed, 0)
  assert.equal(rolledBack.rollback?.retained, 1)
  assert.equal(rolledBack.rollback?.releasedObjects, 0)
  assert.equal(rolledBack.rollback?.retainedHolds, 1)
  assert.equal(platform.batchHoldCount(request.batchId!), 1)
  assert.equal(rolledBack.rollback?.targets[0]?.reasonCodes[0], 'PERSONAL_HOLD_RELEASE_FAILED')
  assertRollbackChecks(rolledBack)
})
