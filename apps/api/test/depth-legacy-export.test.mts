import assert from 'node:assert/strict'
import { createHash, createPrivateKey, randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { provisionTestSpace, syntheticBatch, type TestSpace } from '@optisensus/database'
import { startTestPostgres, type TestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import {
  applyDepthPhase2Migration,
  depthArtifactColumns,
  depthArtifactMetadataAfterDrop,
  insertLegacyDepthArtifact,
  legacyDepthArtifact,
  legacyDepthOutbox,
  simulateLegacyDepthSchema,
} from '../../../infrastructure/database/support/depth-legacy-probe.mts'
import type * as LegacyExporterModule from '../src/depth-legacy-exporter.ts'
import type * as PlatformAssetsModule from '../src/platform-assets.client.ts'
import type { PlatformAssetsClient as PlatformAssetsClientInstance } from '../src/platform-assets.client.ts'

const legacyExporterUrl: string = new URL('../dist/depth-legacy-exporter.js', import.meta.url).href
const platformAssetsUrl: string = new URL('../dist/platform-assets.client.js', import.meta.url).href
const { checkDepthLegacy, exportDepthLegacy } = (await import(
  legacyExporterUrl
)) as typeof LegacyExporterModule
const { PlatformAssetsClient } = (await import(platformAssetsUrl)) as typeof PlatformAssetsModule

import { identityConfig, privatePem, publicKey } from './support/identity-http-fixtures.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './support/assets-platform-stub.mts'

const legacyId = 'legacy-artifact-1'
const legacyJobId = 'legacy-depth-job-1'
const legacyWorkspaceId = 'workspace-legacy-1'
const legacyProjectId = 'project-legacy-1'
const legacyOwnerNamespace = identityConfig.ownerNamespace
const legacyBytes = Buffer.from('RIFF-synthetic-depth-video')

let container: TestPostgres
let platform: AssetsPlatformStub
let platformClient: PlatformAssetsClientInstance
let space: TestSpace
let databaseUrl: string

async function openTestPostgres(): Promise<TestPostgres> {
  const override = process.env.OPTISENSUS_TEST_ADMIN_URL
  if (override !== undefined && override.length > 0) {
    const parsed = new URL(override)
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost' && parsed.hostname !== '::1') {
      throw new Error('OPTISENSUS_TEST_ADMIN_URL 仅允许本机回环地址')
    }
    return {
      adminUrl: override,
      host: parsed.hostname,
      port: Number(parsed.port || 5432),
      project: 'temp-loopback-pg',
      containerName: 'temp-loopback-pg',
      stop: async () => undefined,
    }
  }
  return startTestPostgres()
}

before(async () => {
  container = await openTestPostgres()
  const passwords = createRolePasswords()
  space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    passwords,
    batch: syntheticBatch('legacy'),
  })
  databaseUrl = space.migrationEnv.OPTISENSUS_BUSINESS_MIGRATION_URL!
  platform = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
  })
  platformClient = new PlatformAssetsClient(
    { baseUrl: platform.url, timeoutMs: 1500, requestTimeoutMs: 30000 },
    {
      privateKey: createPrivateKey(privatePem),
      keyId: identityConfig.keyId,
      issuer: identityConfig.issuer,
      audience: identityConfig.audience,
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      ownerNamespace: identityConfig.ownerNamespace,
      scope: identityConfig.scope,
      ttlSeconds: 30,
    },
  )
})

after(async () => {
  await platform?.close().catch(() => undefined)
  await container?.stop()
})

test('迁移 schema 无 data 列且空库重复应用第二阶段迁移幂等', async () => {
  const beforeColumns = await depthArtifactColumns(databaseUrl)
  assert.equal(
    beforeColumns.some((column) => column.column_name === 'data'),
    false,
  )
  for (const name of ['platform_version_id', 'holder_id', 'time_base_numerator', 'time_base_denominator']) {
    const column = beforeColumns.find((item) => item.column_name === name)
    assert.ok(column, `缺少列 ${name}`)
    assert.equal(column.is_nullable, 'NO')
  }
  await applyDepthPhase2Migration(databaseUrl)
  await applyDepthPhase2Migration(databaseUrl)
  const afterColumns = await depthArtifactColumns(databaseUrl)
  assert.deepEqual(afterColumns, beforeColumns)
})

async function prepareLegacyRow(sha256: string): Promise<void> {
  await applyDepthPhase2Migration(databaseUrl)
  await simulateLegacyDepthSchema(databaseUrl)
  await insertLegacyDepthArtifact(databaseUrl, {
    id: legacyId,
    jobId: legacyJobId,
    workspaceId: legacyWorkspaceId,
    ownerNamespace: legacyOwnerNamespace,
    projectId: legacyProjectId,
    bytes: legacyBytes,
    sha256,
    frameCount: 2,
    frameIntervalMs: 120,
    width: 4,
    height: 2,
  })
  const before = await checkDepthLegacy(databaseUrl)
  assert.equal(before.metadataColumnsReady, true)
  assert.equal(before.hasLegacyData, true)
  assert.equal(before.pending, 1)
  assert.equal(before.legacyBytes, legacyBytes.length)
  assert.equal(before.readyForDrop, false)
  await assert.rejects(() => applyDepthPhase2Migration(databaseUrl), /DEPTH_ARTIFACT_LEGACY_EXPORT_REQUIRED/)
  const preserved = await legacyDepthArtifact(databaseUrl, legacyId)
  assert.equal(preserved?.dataLength, legacyBytes.length)
  assert.equal(preserved?.platformVersionId, null)
  assert.equal(preserved?.timeBaseNumerator, null)
}

async function assertFailedLegacyExport(): Promise<void> {
  platform.failNext('hold')
  const failed = await exportDepthLegacy({ databaseUrl, platform: platformClient })
  assert.equal(failed.exported, 0)
  assert.equal(failed.failed, 1)
  assert.equal(failed.pending, 1)
  assert.match(failed.errors[0] ?? '', new RegExp(legacyId))
  const failedRow = await legacyDepthArtifact(databaseUrl, legacyId)
  assert.equal(failedRow?.dataLength, legacyBytes.length)
  assert.equal(failedRow?.platformVersionId, null)
  const compensated = await legacyDepthOutbox(databaseUrl, legacyWorkspaceId)
  assert.equal(compensated.length, 1)
  assert.equal(compensated[0]?.status, 'done')
  assert.equal(compensated[0]?.leaseOwner, null)
  const failedVersionId = compensated[0]?.platformVersionId
  assert.ok(failedVersionId)
  assert.equal(platform.isHeld(failedVersionId, compensated[0]!.holderId), false)
  assert.deepEqual(platform.activeHolds(failedVersionId), [])
}

async function assertExportedLegacy(sha256: string): Promise<{ versionId: string; holderId: string }> {
  const retried = await exportDepthLegacy({ databaseUrl, platform: platformClient })
  assert.equal(retried.failed, 0)
  assert.equal(retried.exported, 1)
  assert.equal(retried.pending, 0)
  const exportedRow = await legacyDepthArtifact(databaseUrl, legacyId)
  assert.equal(exportedRow?.dataLength, legacyBytes.length)
  assert.equal(exportedRow?.timeBaseNumerator, 3)
  assert.equal(exportedRow?.timeBaseDenominator, 25)
  const versionId = exportedRow?.platformVersionId
  const holderId = exportedRow?.holderId
  assert.ok(versionId)
  assert.ok(holderId)
  const version = platform.version(versionId)
  assert.ok(version)
  assert.equal(version.status, 'ready')
  assert.equal(version.contentType, 'video/x-msvideo')
  assert.equal(version.byteSize, legacyBytes.length)
  assert.equal(version.sha256, sha256)
  assert.equal(version.retentionClass, 'result')
  assert.equal(version.ownerNamespace, legacyOwnerNamespace)
  assert.deepEqual(version.activeHolds, [holderId])
  const outbox = await legacyDepthOutbox(databaseUrl, legacyWorkspaceId)
  assert.equal(outbox.length, 2)
  assert.equal(
    outbox.every((row) => row.status === 'done'),
    true,
  )
  assert.deepEqual(
    outbox.filter((row) => row.platformVersionId === versionId).map((row) => row.holderId),
    [holderId],
  )
  return { versionId, holderId }
}

async function assertRepeatedLegacyExport(versionId: string, holderId: string): Promise<void> {
  const repeated = await exportDepthLegacy({ databaseUrl, platform: platformClient })
  assert.equal(repeated.exported, 0)
  assert.equal(repeated.failed, 0)
  assert.equal(repeated.pending, 0)
  assert.equal((await legacyDepthArtifact(databaseUrl, legacyId))?.platformVersionId, versionId)
  assert.deepEqual((await legacyDepthOutbox(databaseUrl, legacyWorkspaceId)).length, 2)
  assert.equal(platform.version(versionId)?.activeHolds[0], holderId)
}

async function assertLegacyColumnDropped(versionId: string, holderId: string): Promise<void> {
  await applyDepthPhase2Migration(databaseUrl)
  const droppedColumns = await depthArtifactColumns(databaseUrl)
  assert.equal(
    droppedColumns.some((column) => column.column_name === 'data'),
    false,
  )
  assert.deepEqual(await depthArtifactMetadataAfterDrop(databaseUrl, legacyId), [
    {
      platformVersionId: versionId,
      holderId,
      timeBaseNumerator: 3,
      timeBaseDenominator: 25,
    },
  ])
  const finalCheck = await checkDepthLegacy(databaseUrl)
  assert.equal(finalCheck.hasLegacyData, false)
  assert.equal(finalCheck.pending, 0)
  assert.equal(finalCheck.readyForDrop, true)
  await applyDepthPhase2Migration(databaseUrl)
  assert.deepEqual(await depthArtifactColumns(databaseUrl), droppedColumns)
}

test('存量二进制行拒绝第二阶段迁移，迁出后保留元数据并安全移除列', async () => {
  const sha256 = createHash('sha256').update(legacyBytes).digest('hex')
  await prepareLegacyRow(sha256)
  await assertFailedLegacyExport()
  const ids = await assertExportedLegacy(sha256)
  await assertRepeatedLegacyExport(ids.versionId, ids.holderId)
  await assertLegacyColumnDropped(ids.versionId, ids.holderId)
})
