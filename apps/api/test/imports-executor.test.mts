import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AccessError } from '../src/access-policy.ts'
import { executeImport } from '../src/imports-executor.ts'
import { createHarness, paramsOf, scope, type Harness } from './support/imports-executor-harness.mts'

function isAccessError(code: string, status?: number) {
  return (error: unknown): boolean =>
    error instanceof AccessError && error.code === code && (status === undefined || error.status === status)
}

function holderOf(release: string | undefined): string {
  assert.ok(release !== undefined)
  const holder = release.split('|')[1]
  assert.ok(holder !== undefined)
  return holder
}

function assertConflictRollback(h: Harness): void {
  assert.equal(h.deletedAssets.length, 1)
  const cleanup = h.deletedAssets[0] as {
    referenceIds: string[]
    linkIds: string[]
    assetIds: string[]
  }
  assert.equal(cleanup.referenceIds.length, 2)
  assert.equal(cleanup.linkIds.length, 2)
  assert.equal(cleanup.assetIds.length, 2)
  assert.equal(h.deletedProjects.length, 1)
  assert.equal(h.releases.length, 4)
  assert.ok(holderOf(h.releases[0]).startsWith('ref:'))
  assert.ok(holderOf(h.releases[1]).startsWith('ref:'))
  assert.ok(holderOf(h.releases[2]).startsWith('asset:'))
  assert.ok(holderOf(h.releases[3]).startsWith('asset:'))
  assert.equal(h.outbox.length, 0)
  const commitIndex = h.calls.indexOf('commitImports')
  const cleanupIndex = h.calls.indexOf('deleteImportedAssets')
  const projectIndex = h.calls.indexOf(`deleteProject:${h.deletedProjects[0]}`)
  const releaseIndex = h.calls.indexOf(`releaseHold:${holderOf(h.releases[0])}`)
  const preflightIndex = h.calls.indexOf('releasePreflight:ipf_test')
  assert.ok(commitIndex < cleanupIndex)
  assert.ok(cleanupIndex < projectIndex)
  assert.ok(projectIndex < releaseIndex)
  assert.ok(releaseIndex < preflightIndex)
}

test('执行导入上传新素材、登记项目与素材引用并在同一事务提交', async () => {
  const h = createHarness()
  const result = await executeImport(paramsOf(h), h.deps)
  assert.equal(result.records.length, 1)
  assert.equal(result.records[0]?.sourceProjectId, 'ic-project-1')
  assert.match(result.records[0]?.projectId ?? '', /^prj_/u)
  assert.equal(h.registered.length, 1)
  const registration = h.registered[0] as {
    assets: { references: unknown[]; sha256: string }[]
    reusedReferences: unknown[]
  }
  assert.equal(registration.assets.length, 2)
  assert.equal(registration.reusedReferences.length, 0)
  assert.equal(
    registration.assets.reduce((total, asset) => total + asset.references.length, 0),
    2,
  )
  assert.equal(h.holdCalls.length, 4)
  assert.equal(h.committed.length, 1)
  assert.equal(h.releases.length, 0)
  assert.equal(h.deletedAssets.length, 0)
  assert.equal(h.deletedProjects.length, 0)
  assert.ok(!h.calls.includes('releasePreflight:ipf_test'))
  const record = result.records[0]
  assert.ok(record)
  assert.equal((record.report as { preflight: { id: string } }).preflight.id, 'ipf_test')
})

test('提交冲突时逆序释放持有、删除本次项目与素材并回滚预检状态', async () => {
  const h = createHarness({ commitConflict: true })
  await assert.rejects(() => executeImport(paramsOf(h), h.deps), isAccessError('IMPORT_CONFLICT', 409))
  assertConflictRollback(h)
})

test('登记素材失败时仍清理本次项目、持有与预检并保留原始错误', async () => {
  const registerError = new Error('asset registration failed')
  const h = createHarness({ registerError })
  await assert.rejects(
    () => executeImport(paramsOf(h), h.deps),
    (error: unknown) => error === registerError,
  )
  assert.equal(h.deletedAssets.length, 1)
  assert.equal(h.deletedProjects.length, 1)
  assert.equal(h.releases.length, 4)
  assert.ok(h.calls.includes('releasePreflight:ipf_test'))
})

test('上传中断只释放已获取的持有并保留预检可重试', async () => {
  const h = createHarness({ failCompleteCall: 2 })
  await assert.rejects(() => executeImport(paramsOf(h), h.deps), /platform complete interrupted/)
  assert.equal(h.deletedAssets.length, 0)
  assert.equal(h.deletedProjects.length, 0)
  assert.equal(h.releases.length, 1)
  assert.ok(holderOf(h.releases[0]).startsWith('asset:'))
  assert.ok(h.calls.includes('releasePreflight:ipf_test'))
  assert.equal(h.committed.length, 0)
})

test('平台持有获取失败不登记本地项目或素材且回滚预检', async () => {
  const h = createHarness({ failAcquireHold: true })
  await assert.rejects(() => executeImport(paramsOf(h), h.deps), /hold interrupted/)
  assert.equal(h.deletedAssets.length, 0)
  assert.equal(h.deletedProjects.length, 0)
  assert.equal(h.releases.length, 0)
  assert.ok(h.calls.includes('releasePreflight:ipf_test'))
})

test('清理阶段释放持有失败时登记补偿 outbox 且继续剩余清理', async () => {
  const h = createHarness({ commitConflict: true, failReleaseCount: 1 })
  await assert.rejects(() => executeImport(paramsOf(h), h.deps), isAccessError('IMPORT_CONFLICT'))
  assert.equal(h.outbox.length, 1)
  const firstReleased = h.releases[0]
  assert.ok(firstReleased)
  const [versionId, holderId] = firstReleased.split('|')
  const entry = h.outbox[0] as {
    id: string
    workspaceId: string
    ownerNamespace: string
    platformVersionId: string
    holderId: string
  }
  assert.match(entry.id, /^obx_/u)
  assert.equal(entry.workspaceId, scope.workspaceId)
  assert.equal(entry.ownerNamespace, scope.ownerNamespace)
  assert.equal(entry.platformVersionId, versionId)
  assert.equal(entry.holderId, holderId)
  assert.equal(h.releases.length, 4)
  assert.ok(h.calls.includes('releasePreflight:ipf_test'))
})

test('平台完成响应摘要不符时拒绝登记并回滚已创建资源', async () => {
  const h = createHarness({ wrongCompleteSha: true })
  await assert.rejects(
    () => executeImport(paramsOf(h), h.deps),
    isAccessError('PLATFORM_RESPONSE_INVALID', 502),
  )
  assert.equal(h.registered.length, 0)
  assert.equal(h.deletedProjects.length, 0)
  assert.equal(h.deletedAssets.length, 0)
  assert.equal(h.releases.length, 0)
  assert.ok(h.calls.includes('releasePreflight:ipf_test'))
})

test('同命名空间活跃且摘要一致的素材复用版本并只新建项目引用', async () => {
  const h = createHarness({ reuseImage: true })
  const result = await executeImport(paramsOf(h), h.deps)
  assert.equal(result.records.length, 1)
  assert.equal(h.registered.length, 1)
  const registration = h.registered[0] as {
    assets: { sha256: string }[]
    reusedReferences: { assetId: string; versionLinkId: string; platformVersionId: string }[]
  }
  assert.equal(registration.assets.length, 1)
  assert.equal(registration.reusedReferences.length, 1)
  assert.equal(registration.reusedReferences[0]?.assetId, 'ast_existing')
  assert.equal(registration.reusedReferences[0]?.versionLinkId, 'alv_existing')
  assert.equal(registration.reusedReferences[0]?.platformVersionId, 'ver_existing')
  assert.equal(h.holdCalls.length, 3)
  assert.equal(h.holdCalls.filter((hold) => hold.startsWith('ver_existing|')).length, 1)
})
