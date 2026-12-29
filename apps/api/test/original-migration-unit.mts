import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { AdapterContext, AdapterResult } from '../src/original-migration/adapter-types.ts'
import type { MigrationDeps, MigrationRequest } from '../src/original-migration/index.ts'
import { buildZip, symlinkEntry } from './support/imports-zip-builder.mts'

const { ArtifactStore, LocalObjectStorePlatform, MigrationLedger, catalogSources, runOriginalMigration } =
  (await import(
    new URL('../dist/original-migration/index.js', import.meta.url).href
  )) as typeof import('../src/original-migration/index.ts')
const { readZip, ZipReadError } = (await import(
  new URL('../dist/original-migration/zip.js', import.meta.url).href
)) as typeof import('../src/original-migration/zip.ts')
const { sanitizeValue, sha256 } = (await import(
  new URL('../dist/original-migration/util.js', import.meta.url).href
)) as typeof import('../src/original-migration/util.ts')

const root = fileURLToPath(new URL('../../../', import.meta.url))
const cliPath = join(root, 'tools/original-data-migration/cli.mts')

function zipErrorCode(bytes: Buffer): string | null {
  try {
    readZip(bytes)
    return null
  } catch (error) {
    return error instanceof ZipReadError ? error.code : 'UNEXPECTED_ERROR'
  }
}

async function temporaryDirectory(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'optisensus-original-migration-'))
}

function requestOf(source: string, cache: string): MigrationRequest {
  return {
    sources: [source],
    scope: {
      workspaceId: 'ws-original-unit',
      ownerNamespace: 'ns-original-unit',
      userId: 'user-original-unit',
    },
    paths: {
      ledgerFile: join(cache, 'migration-ledger.sqlite'),
      artifactsDir: join(cache, 'artifacts'),
      objectStoreDir: join(cache, 'object-store'),
    },
  }
}

function mappedResult(
  context: AdapterContext,
  options: {
    status: 'created' | 'reused'
    targetKind?: string
    targetId?: string
    targets?: AdapterResult['targets']
  },
): AdapterResult {
  const file = context.unit.manifest ?? context.unit.files[0]!
  const targetKind = options.targetKind ?? 'jm_task'
  const targetId = options.targetId ?? 'jmt_unit_test'
  const targets = options.targets ?? [
    {
      kind: targetKind,
      id: targetId,
      status: options.status,
      rollback: targetKind === 'canvas_project' ? ('removed' as const) : ('retained' as const),
    },
  ]
  return {
    status: 'mapped',
    metrics: { files: context.unit.files.length },
    targets,
    mappings: targets.map((target) => ({
      sourceKey: file.sourceKey,
      targetKind: target.kind,
      targetId: target.id,
      status: options.status,
      reasonCodes: ['UNIT_TEST_MAPPED'],
    })),
    fileOutcomes: context.unit.files.map((entry) => ({
      sourceKey: entry.sourceKey,
      disposition: entry.sourceKey === file.sourceKey ? ('mapped' as const) : ('raw_preserved' as const),
      reasonCodes: ['UNIT_TEST_PRESERVED'],
      ...(entry.sourceKey === file.sourceKey ? { targetKind, targetId } : {}),
    })),
    missingReferenceDigests: [],
    unmappedFields: [],
    reasonCodes: ['UNIT_TEST_MAPPED'],
    originalPreserved: true,
  }
}

test('ZIP 读取拒绝穿越、符号链接、重复成员、加密与 CRC 损坏', () => {
  assert.deepEqual([...readZip(buildZip([{ name: 'ok.txt', data: 'ok' }])).keys()], ['ok.txt'])
  assert.equal(zipErrorCode(buildZip([{ name: '../escape.txt', data: 'x' }])), 'ARCHIVE_MEMBER_PATH_INVALID')
  assert.equal(zipErrorCode(buildZip([symlinkEntry('link', '/etc/passwd')])), 'ARCHIVE_MEMBER_SYMLINK')
  assert.equal(
    zipErrorCode(
      buildZip([
        { name: 'same.txt', data: 'a' },
        { name: 'same.txt', data: 'b' },
      ]),
    ),
    'ARCHIVE_MEMBER_DUPLICATE',
  )
  assert.equal(
    zipErrorCode(buildZip([{ name: 'encrypted.txt', data: 'x', flags: 1 }])),
    'ARCHIVE_MEMBER_ENCRYPTED',
  )
  assert.equal(
    zipErrorCode(buildZip([{ name: 'corrupt.txt', data: 'x', corruptCrc: true }])),
    'ARCHIVE_MEMBER_CRC_MISMATCH',
  )
})

test('目录编目按文件标记凭据，敏感值不进入报告且凭据单元不调用转换器', async () => {
  const rootDir = await temporaryDirectory()
  try {
    const source = join(rootDir, 'source')
    const cache = join(rootDir, 'cache')
    await mkdir(join(source, 'task'), { recursive: true })
    await writeFile(
      join(source, 'task/task.json'),
      JSON.stringify({
        id: 'task-safe',
        name: 'synthetic',
        segments: [],
        output: '',
      }),
    )
    await writeFile(join(source, 'task/media.mp4'), 'safe-media')
    await writeFile(join(source, 'task/cookies.txt'), 'token = UNIT_SECRET_VALUE')
    await writeFile(
      join(source, 'secret.zip'),
      buildZip([
        {
          name: 'projects.json',
          data: JSON.stringify({ app: 'infinite-canvas', version: 3, apiKey: 'ZIP_SECRET_VALUE' }),
        },
      ]),
    )

    const catalog = await catalogSources([source])
    const byName = new Map(catalog.files.map((file) => [file.name, file]))
    assert.equal(byName.get('task.json')?.credentialBearing, false)
    assert.equal(byName.get('media.mp4')?.credentialBearing, false)
    assert.equal(byName.get('cookies.txt')?.credentialBearing, true)
    assert.equal(byName.get('secret.zip')?.credentialBearing, true)

    const sanitized = sanitizeValue({
      passwordHash: 'UNIT_PASSWORD_HASH',
      nested: { apiKey: 'UNIT_API_KEY', safe: 1 },
    })
    assert.equal(sanitized.credentialBearing, true)
    assert.deepEqual([...sanitized.excludedFields].sort(), ['nested.apiKey', 'passwordHash'])
    assert.deepEqual(sanitized.value, { nested: { safe: 1 } })

    let called = false
    const platform = new LocalObjectStorePlatform(join(cache, 'object-store'))
    try {
      const report = await runOriginalMigration(
        'apply',
        requestOf(source, cache),
        { platform },
        {
          adapters: {
            'ic-zip': async () => {
              called = true
              throw new Error('CREDENTIAL_ADAPTER_MUST_NOT_RUN')
            },
          },
        },
      )
      const serialized = JSON.stringify(report)
      assert.equal(called, false)
      assert.ok(report.summary.credentialsExcluded >= 2)
      assert.ok(!serialized.includes('UNIT_SECRET_VALUE'))
      assert.ok(!serialized.includes('ZIP_SECRET_VALUE'))
      assert.ok(!serialized.includes('UNIT_PASSWORD_HASH'))
      assert.ok(!serialized.includes('UNIT_API_KEY'))
      assert.ok(!serialized.includes(rootDir))
      const credentialItems = report.files.filter((file) => file.disposition === 'credential_excluded')
      assert.ok(credentialItems.every((file) => file.artifactKind === 'quarantine'))
    } finally {
      platform.close()
    }
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})

test('私有归档内容寻址、摘要校验与 0600 权限', async () => {
  const rootDir = await temporaryDirectory()
  try {
    const store = new ArtifactStore(join(rootDir, 'artifacts'))
    const bytes = Buffer.from('synthetic-private-artifact')
    const raw = await store.put('raw', bytes, false)
    assert.equal(raw.digest, sha256(bytes))
    assert.equal(raw.storageKind, 'raw')
    assert.equal(await store.verify(raw), true)
    assert.deepEqual(await store.read(raw), bytes)
    const target = join(rootDir, 'artifacts', 'raw', raw.digest.slice(0, 2), raw.digest)
    assert.equal((await stat(target)).mode & 0o777, 0o600)
    await writeFile(target, 'tampered')
    assert.equal(await store.verify(raw), false)
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})

test('本地对象存储分片上传、去重、批次 hold 与释放', async () => {
  const rootDir = await temporaryDirectory()
  const platform = new LocalObjectStorePlatform(join(rootDir, 'objects'))
  try {
    const caller = { ownerNamespace: 'ns-unit', actorId: 'user-unit' }
    const bytes = Buffer.from('synthetic-object-store-bytes')
    const upload = await platform.createUpload(caller, {
      fileName: 'synthetic.mp4',
      contentType: 'video/mp4',
      byteSize: bytes.byteLength,
    })
    assert.equal(
      await platform.uploadPart(`${upload.uploadGrant!.url}?partNumber=1`, bytes, 'video/mp4'),
      true,
    )
    const completed = await platform.completeUpload(caller, upload.uploadId, {
      sha256: sha256(bytes),
      byteSize: bytes.byteLength,
    })
    assert.equal(completed.deduplicated, false)
    platform.beginBatch('batch-unit')
    await platform.acquireHold(caller, completed.version.versionId, 'holder-unit')
    assert.equal(platform.versionCount(), 1)
    assert.equal(platform.holdCount(), 1)
    assert.equal(platform.batchHoldCount('batch-unit'), 1)
    platform.endBatch()
    assert.equal(platform.releaseBatchHolds('batch-unit'), 1)
    assert.equal(platform.holdCount(), 0)

    const second = await platform.createUpload(caller, {
      fileName: 'duplicate.mp4',
      contentType: 'video/mp4',
      byteSize: bytes.byteLength,
    })
    await platform.uploadPart(`${second.uploadGrant!.url}?partNumber=1`, bytes, 'video/mp4')
    const duplicate = await platform.completeUpload(caller, second.uploadId, {
      sha256: sha256(bytes),
      byteSize: bytes.byteLength,
    })
    assert.equal(duplicate.deduplicated, true)
    assert.equal(platform.versionCount(), 1)
  } finally {
    platform.close()
    await rm(rootDir, { recursive: true, force: true })
  }
})

test('迁移账本租约隔离、映射所有权保持与审计追加', async () => {
  const rootDir = await temporaryDirectory()
  const ledger = new MigrationLedger(join(rootDir, 'ledger.sqlite'))
  try {
    const batch = ledger.createBatch({
      id: 'batch-unit',
      sourceDigest: 'a'.repeat(64),
      workspaceId: 'ws-unit',
      ownerNamespace: 'ns-unit',
      userId: 'user-unit',
      scopeFingerprint: 'scope-unit',
    })
    ledger.replacePlan({
      batchId: batch.id,
      files: [
        {
          sourceKey: 'src_unit',
          kind: 'jm-task',
          digest: 'b'.repeat(64),
          bytes: 1,
          extension: 'json',
          disposition: 'raw_preserved',
          reasonCodes: ['ORIGINAL_PRESERVED'],
          artifactKind: 'raw',
        },
      ],
      artifacts: [],
    })
    const firstLease = ledger.claimLease({
      batchId: batch.id,
      itemKey: 'unit',
      owner: 'worker-a',
      ttlMs: 60_000,
    })
    assert.ok(firstLease)
    assert.equal(
      ledger.claimLease({ batchId: batch.id, itemKey: 'unit', owner: 'worker-b', ttlMs: 60_000 }),
      null,
    )
    const renewed = ledger.claimLease({
      batchId: batch.id,
      itemKey: 'unit',
      owner: 'worker-a',
      ttlMs: 60_000,
    })
    assert.ok(renewed)
    ledger.releaseLease(batch.id, 'unit', firstLease)
    assert.equal(
      ledger.claimLease({ batchId: batch.id, itemKey: 'unit', owner: 'worker-b', ttlMs: 60_000 }),
      null,
    )
    ledger.releaseLease(batch.id, 'unit', renewed)

    const mapping = {
      sourceKey: 'src_unit',
      sourceKind: 'jm-task' as const,
      sourceDigest: 'b'.repeat(64),
      targetKind: 'jm_task',
      targetId: 'jmt_unit',
      status: 'created' as const,
      reasonCodes: ['UNIT_TEST_MAPPED'],
    }
    ledger.recordMapping({ batchId: batch.id, mapping })
    ledger.recordMapping({ batchId: batch.id, mapping: { ...mapping, status: 'reused' } })
    assert.equal(ledger.listMappings(batch.id)[0]?.status, 'created')
    ledger.audit({
      batchId: batch.id,
      event: 'unit_audit',
      sourceKey: 'src_unit',
      detail: { count: 1 },
    })
    assert.equal(ledger.listAudit(batch.id)[0]?.event, 'unit_audit')
  } finally {
    ledger.close()
    await rm(rootDir, { recursive: true, force: true })
  }
})

test('失败保留原件，修复后重试可收敛且重复执行不重复写入', async () => {
  const rootDir = await temporaryDirectory()
  try {
    const source = join(rootDir, 'source')
    const cache = join(rootDir, 'cache')
    await mkdir(join(source, 'task'), { recursive: true })
    const taskBytes = JSON.stringify({
      id: 'task-retry',
      name: 'synthetic',
      segments: [],
      output: '',
    })
    await writeFile(join(source, 'task/task.json'), taskBytes)
    await writeFile(join(source, 'task/media.mp4'), 'synthetic-media')
    const platform = new LocalObjectStorePlatform(join(cache, 'object-store'))
    let writes = 0
    let fail = true
    const deps: MigrationDeps = { platform }
    const adapter = async (context: AdapterContext): Promise<AdapterResult> => {
      if (fail) {
        const error = new Error('synthetic failure')
        error.name = 'UNIT_FAILURE'
        throw error
      }
      writes += 1
      return mappedResult(context, { status: writes === 1 ? 'created' : 'reused' })
    }
    try {
      const failed = await runOriginalMigration('apply', requestOf(source, cache), deps, {
        adapters: { 'jm-task': adapter },
      })
      assert.equal(failed.summary.rejected, 2)
      assert.ok(failed.failures.some((failure) => failure.code === 'UNIT_FAILURE'))
      assert.ok(failed.retainedOriginals.length >= 2)
      assert.equal(await readFile(join(source, 'task/task.json'), 'utf8'), taskBytes)

      fail = false
      const recovered = await runOriginalMigration('apply', requestOf(source, cache), deps, {
        adapters: { 'jm-task': adapter },
      })
      assert.equal(recovered.failures.length, 0)
      assert.equal(recovered.summary.mapped, 1)
      assert.equal(writes, 1)

      const repeated = await runOriginalMigration('apply', requestOf(source, cache), deps, {
        adapters: { 'jm-task': adapter },
      })
      assert.equal(repeated.summary.mapped, 1)
      assert.equal(writes, 2)
      assert.equal(repeated.mappings.length, 1)
    } finally {
      platform.close()
    }
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})

test('回滚按创建证据撤回未改目标、保留已改或不可撤回目标且不释放保留 hold', async () => {
  const rootDir = await temporaryDirectory()
  try {
    const source = join(rootDir, 'source')
    const cache = join(rootDir, 'cache')
    await mkdir(source, { recursive: true })
    const archive = buildZip([
      { name: 'projects.json', data: JSON.stringify({ app: 'infinite-canvas', version: 3, projects: [] }) },
    ])
    await writeFile(join(source, 'archive.zip'), archive)

    const platform = new LocalObjectStorePlatform(join(cache, 'object-store'))
    const caller = { ownerNamespace: 'ns-original-unit', actorId: 'user-original-unit' }
    const upload = await platform.createUpload(caller, {
      fileName: 'held.mp4',
      contentType: 'video/mp4',
      byteSize: 4,
    })
    await platform.uploadPart(`${upload.uploadGrant!.url}?partNumber=1`, Buffer.from('held'), 'video/mp4')
    const completed = await platform.completeUpload(caller, upload.uploadId, {
      sha256: sha256('held'),
      byteSize: 4,
    })
    const deleted: string[] = []
    const states = new Map(
      ['prj_unit_removed', 'prj_unit_modified'].map((id) => [
        id,
        {
          id,
          name: 'migrated-canvas',
          version: 1,
          status: 'active' as const,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          deletedAt: null,
          document: {},
        },
      ]),
    )
    const deps = {
      platform,
      canvas: {
        open: async ({ projectId }: { projectId: string }) => {
          const state = states.get(projectId)
          if (state === undefined) throw new Error('CANVAS_NOT_FOUND')
          return state
        },
        softDelete: async ({
          projectId,
          expectedVersion,
        }: {
          projectId: string
          expectedVersion: number
        }) => {
          const state = states.get(projectId)
          if (state === undefined || state.version !== expectedVersion)
            throw new Error('CANVAS_VERSION_CONFLICT')
          deleted.push(projectId)
          states.delete(projectId)
          return { version: 2 }
        },
      },
    } as unknown as MigrationDeps
    try {
      const applied = await runOriginalMigration('apply', requestOf(source, cache), deps, {
        adapters: {
          'ic-zip': async (context) => {
            await context.deps.platform.acquireHold(
              caller,
              completed.version.versionId,
              'unit-rollback-holder',
            )
            return mappedResult(context, {
              status: 'created',
              targets: [
                {
                  kind: 'canvas_project',
                  id: 'prj_unit_removed',
                  status: 'created',
                  rollback: 'removed',
                },
                {
                  kind: 'canvas_project',
                  id: 'prj_unit_modified',
                  status: 'created',
                  rollback: 'removed',
                },
                {
                  kind: 'jm_task',
                  id: 'jmt_unit_retained',
                  status: 'created',
                  rollback: 'retained',
                },
              ],
            })
          },
        },
      })
      assert.equal(platform.batchHoldCount(applied.batchId), 1)
      const modified = states.get('prj_unit_modified')!
      modified.name = 'user-progress-after-migration'
      modified.version = 2
      modified.updatedAt = '2026-01-02T00:00:00.000Z'
      const rolledBack = await runOriginalMigration('rollback', requestOf(source, cache), deps)
      assert.deepEqual(deleted, ['prj_unit_removed'])
      assert.equal(rolledBack.rollback?.removed, 1)
      assert.equal(rolledBack.rollback?.retained, 2)
      assert.equal(rolledBack.rollback?.releasedObjects, 0)
      assert.equal(rolledBack.rollback?.retainedHolds, 1)
      assert.equal(rolledBack.rollback?.targets.find((item) => item.kind === 'jm_task')?.status, 'retained')
      assert.equal(
        rolledBack.rollback?.targets.find((item) => item.id === 'prj_unit_modified')?.reasonCodes[0],
        'TARGET_MODIFIED_AFTER_MIGRATION',
      )
      assert.equal(platform.holdCount(), 1)
      assert.equal(platform.batchHoldCount(applied.batchId), 1)
      assert.equal(
        rolledBack.checks.find((check) => check.id === 'rollback_targets_retained')?.status,
        'passed',
      )
      assert.equal(
        rolledBack.checks.find((check) => check.id === 'rollback_objects_released')?.status,
        'skipped',
      )
      const repeated = await runOriginalMigration('rollback', requestOf(source, cache), deps)
      assert.deepEqual(deleted, ['prj_unit_removed'])
      assert.equal(repeated.rollback?.removed, 1)
      assert.equal(repeated.rollback?.retained, 2)
      assert.equal(platform.holdCount(), 1)
      const ledger = new MigrationLedger(join(cache, 'migration-ledger.sqlite'))
      try {
        assert.equal(ledger.getBatch(applied.batchId)?.status, 'rolled_back')
        assert.equal(ledger.listTargetEvidence(applied.batchId).length, 2)
      } finally {
        ledger.close()
      }
      assert.deepEqual(await readFile(join(source, 'archive.zip')), archive)
    } finally {
      platform.close()
    }
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})

test('仅存在不可撤回保留目标时也不释放批次 hold', async () => {
  const rootDir = await temporaryDirectory()
  try {
    const source = join(rootDir, 'source')
    const cache = join(rootDir, 'cache')
    await mkdir(source, { recursive: true })
    await writeFile(
      join(source, 'archive.zip'),
      buildZip([
        {
          name: 'projects.json',
          data: JSON.stringify({ app: 'infinite-canvas', version: 3, projects: [] }),
        },
      ]),
    )
    const platform = new LocalObjectStorePlatform(join(cache, 'object-store'))
    const caller = { ownerNamespace: 'ns-original-unit', actorId: 'user-original-unit' }
    const upload = await platform.createUpload(caller, {
      fileName: 'retained.mp4',
      contentType: 'video/mp4',
      byteSize: 4,
    })
    await platform.uploadPart(`${upload.uploadGrant!.url}?partNumber=1`, Buffer.from('held'), 'video/mp4')
    const completed = await platform.completeUpload(caller, upload.uploadId, {
      sha256: sha256('held'),
      byteSize: 4,
    })
    const removed: string[] = []
    const canvas = {
      id: 'prj_unit_removable',
      name: 'migrated-canvas',
      version: 1,
      status: 'active' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      document: {},
    }
    const deps = {
      platform,
      canvas: {
        open: async () => canvas,
        softDelete: async ({ projectId }: { projectId: string }) => {
          removed.push(projectId)
          return { version: 2 }
        },
      },
    } as unknown as MigrationDeps
    try {
      const applied = await runOriginalMigration('apply', requestOf(source, cache), deps, {
        adapters: {
          'ic-zip': async (context) => {
            await context.deps.platform.acquireHold(
              caller,
              completed.version.versionId,
              'unit-retained-holder',
            )
            return mappedResult(context, {
              status: 'created',
              targets: [
                {
                  kind: 'canvas_project',
                  id: 'prj_unit_removable',
                  status: 'created',
                  rollback: 'removed',
                },
                {
                  kind: 'jm_task',
                  id: 'jmt_unit_retained',
                  status: 'created',
                  rollback: 'retained',
                },
              ],
            })
          },
        },
      })
      assert.equal(platform.batchHoldCount(applied.batchId), 1)
      const rolledBack = await runOriginalMigration('rollback', requestOf(source, cache), deps)
      assert.deepEqual(removed, ['prj_unit_removable'])
      assert.equal(rolledBack.rollback?.removed, 1)
      assert.equal(rolledBack.rollback?.retained, 1)
      assert.equal(rolledBack.rollback?.releasedObjects, 0)
      assert.equal(rolledBack.rollback?.retainedHolds, 1)
      assert.equal(platform.holdCount(), 1)
      assert.equal(platform.batchHoldCount(applied.batchId), 1)
      assert.equal(rolledBack.rollback?.targets.find((item) => item.kind === 'jm_task')?.status, 'retained')
    } finally {
      platform.close()
    }
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})

test('CLI 帮助与 plan 命令输出脱敏报告', async () => {
  const rootDir = await temporaryDirectory()
  try {
    const source = join(rootDir, 'source')
    const cache = join(rootDir, 'cache')
    const output = join(rootDir, 'report.json')
    const markdown = join(rootDir, 'report.md')
    await mkdir(source, { recursive: true })
    await writeFile(join(source, 'settings.json'), JSON.stringify({ model: 'synthetic' }))
    const env: NodeJS.ProcessEnv = {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('OPTISENSUS_'))),
      NODE_ENV: process.env.NODE_ENV ?? 'test',
    }
    const help = spawnSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8', env })
    assert.equal(help.status, 0)
    assert.match(help.stdout, /node tools\/original-data-migration\/cli\.mts/u)
    const planned = spawnSync(
      process.execPath,
      [
        cliPath,
        'plan',
        '--source',
        source,
        '--workspace-id',
        'ws-cli',
        '--owner-namespace',
        'ns-cli',
        '--user-id',
        'user-cli',
        '--cache-dir',
        cache,
        '--output',
        output,
        '--markdown',
        markdown,
      ],
      { encoding: 'utf8', env },
    )
    assert.equal(planned.status, 0, planned.stderr)
    assert.match(planned.stdout, /batch=mig_/u)
    assert.match(planned.stdout, /batch_targets_created=0/u)
    assert.match(planned.stdout, /this_run_targets_created=0/u)
    assert.ok(!planned.stdout.includes(rootDir))
    const report = await readFile(output, 'utf8')
    assert.ok(!report.includes(rootDir))
    const markdownBody = await readFile(markdown, 'utf8')
    assert.match(markdownBody, /# Original data migration plan/u)
    assert.match(markdownBody, /## Batch cumulative/u)
    assert.match(markdownBody, /## This run/u)
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
})
