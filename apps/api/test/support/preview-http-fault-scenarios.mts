import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { readGrantBytes, requestReadGrant } from './assets-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertOriginalReadable,
  cacheScopes,
  cleanupPreview,
  ensurePreview,
  executionsOf,
  mapPreview,
  preparePreviewScenario,
  previewRequestOf,
  proxyFixture,
  releaseLease,
  submissionsOf,
  syntheticVideo,
  type PreviewRequest,
  type PreviewScenario,
} from './preview-http-flow.mts'
import { previewOf, type PreviewView } from './preview-http-scenarios.mts'

async function memberPreviewRequest(s: PreviewScenario): Promise<PreviewRequest> {
  const member = await createActiveAccount(s.ctx, 'preview-member@example.test', '预览协作者')
  const invitationId = await inviteMember(
    s.ctx,
    s.group.account.cookie,
    s.group.workspaceId,
    member.email,
    'member',
  )
  await acceptInvitation(s.ctx, member.cookie, invitationId)
  const memberGroup: SyntheticGroup = {
    account: member,
    workspaceId: s.group.workspaceId,
    namespace: s.group.namespace,
    workbench: s.group.workbench,
  }
  return { ...previewRequestOf(s), group: memberGroup, cookie: member.cookie }
}

type SecondScope = {
  requestB: PreviewRequest
  previewA: PreviewView
  previewB: PreviewView
}

async function prepareSecondUserScope(s: PreviewScenario, requestA: PreviewRequest): Promise<SecondScope> {
  const ensuredA = await ensurePreview(s.ctx, requestA)
  assert.equal(ensuredA.status, 200, ensuredA.text)
  const previewA = previewOf(ensuredA)
  const requestB = await memberPreviewRequest(s)
  const preMapB = await mapPreview(s.ctx, requestB, '1')
  assert.equal(preMapB.status, 409)
  const ensuredB = await ensurePreview(s.ctx, requestB)
  assert.equal(ensuredB.status, 200, ensuredB.text)
  const previewB = previewOf(ensuredB)
  assert.equal(previewB.cache.hit, false)
  assert.notEqual(previewB.cache.scopeHash, previewA.cache.scopeHash)
  assert.notEqual(previewB.lease?.id, previewA.lease?.id)
  assert.equal(submissionsOf(s.simulator, s.asset.version.versionId).length, 2)
  const scopes = await cacheScopes(s.cacheDir)
  assert.ok(scopes.includes(previewA.cache.scopeHash))
  assert.ok(scopes.includes(previewB.cache.scopeHash))
  const againA = await ensurePreview(s.ctx, requestA)
  assert.equal(previewOf(againA).cache.hit, true)
  assert.equal(submissionsOf(s.simulator, s.asset.version.versionId).length, 2)
  const mapB = await mapPreview(s.ctx, requestB, '1')
  assert.equal(mapB.status, 200, mapB.text)
  return { requestB, previewA, previewB }
}

async function removeSecondUserScope(s: PreviewScenario, input: SecondScope): Promise<PreviewView> {
  const { requestB, previewA, previewB } = input
  const releasedB = await releaseLease(s.ctx, requestB, { leaseId: previewB.lease?.id })
  assert.equal(releasedB.status, 200, releasedB.text)
  const cleanupB = await cleanupPreview(s.ctx, requestB)
  assert.equal(cleanupB.status, 200, cleanupB.text)
  assert.equal((cleanupB.body as { cleanup: { outcome: string } }).cleanup.outcome, 'removed')
  assert.equal((await cacheScopes(s.cacheDir)).includes(previewB.cache.scopeHash), false)
  assert.ok((await cacheScopes(s.cacheDir)).includes(previewA.cache.scopeHash))
  const mapBAfter = await mapPreview(s.ctx, requestB, '1')
  assert.equal(mapBAfter.status, 409)
  return previewA
}

async function assertOwnerProtection(
  s: PreviewScenario,
  requestA: PreviewRequest,
  previewA: PreviewView,
  previewB: PreviewView,
): Promise<void> {
  const mapA = await mapPreview(s.ctx, requestA, '1')
  assert.equal(mapA.status, 200, mapA.text)
  const cleanupALocked = await cleanupPreview(s.ctx, requestA)
  assert.equal(cleanupALocked.status, 200)
  const locked = (cleanupALocked.body as { cleanup: { outcome: string; reason: string } }).cleanup
  assert.equal(locked.outcome, 'skipped')
  assert.equal(locked.reason, 'in_use')
  const mismatch = await releaseLease(s.ctx, requestA, { leaseId: previewB.lease?.id })
  assert.equal(mismatch.status, 409)
  assert.equal((mismatch.body as { code: string }).code, 'PREVIEW_LEASE_MISMATCH')
}

async function cleanupOwnerScope(
  s: PreviewScenario,
  requestA: PreviewRequest,
  previewA: PreviewView,
): Promise<void> {
  const sourceBefore = await requestReadGrant(
    s.ctx,
    s.group,
    s.project,
    s.asset.asset.id,
    s.asset.version.versionId,
    'transfer',
  )
  assert.deepEqual((await readGrantBytes(sourceBefore)).bytes, s.asset.bytes)
  const active = await ensurePreview(s.ctx, requestA)
  const releasedA = await releaseLease(s.ctx, requestA, { leaseId: previewOf(active).lease?.id })
  assert.equal((releasedA.body as { released: boolean }).released, true)
  const cleanupA = await cleanupPreview(s.ctx, requestA)
  assert.equal(cleanupA.status, 200, cleanupA.text)
  const removed = (cleanupA.body as { cleanup: { outcome: string; proxyVersionId: string } }).cleanup
  assert.equal(removed.outcome, 'removed')
  assert.notEqual(removed.proxyVersionId, s.asset.version.versionId)
  assert.equal((await cacheScopes(s.cacheDir)).includes(previewA.cache.scopeHash), false)
  const pvcReleases = s.platform.holdEvents.filter(
    (event) =>
      event.action === 'release' &&
      event.versionId === s.asset.version.versionId &&
      event.holderId.startsWith('pvc:'),
  )
  assert.deepEqual(pvcReleases, [])
  const proxyReleases = s.platform.holdEvents.filter(
    (event) => event.action === 'release' && event.versionId === removed.proxyVersionId,
  )
  assert.equal(proxyReleases.length, 1)
  assert.equal(s.platform.version(s.asset.version.versionId)?.status, 'ready')
  assert.equal(sourceBefore.status, 201)
  assert.deepEqual((await readGrantBytes(sourceBefore)).bytes, s.asset.bytes)
  const postCleanupMap = await mapPreview(s.ctx, requestA, '1')
  assert.equal(postCleanupMap.status, 409)
}

export async function runIsolationScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const s = await preparePreviewScenario(env, 'isolation', {
    seed: 14,
    fixture: proxyFixture(syntheticVideo(203)),
  })
  const requestA = previewRequestOf(s)
  const scope = await prepareSecondUserScope(s, requestA)
  const previewA = await removeSecondUserScope(s, scope)
  await assertOwnerProtection(s, requestA, previewA, scope.previewB)
  await cleanupOwnerScope(s, requestA, previewA)
}

export async function runFaultRecoveryScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const proxyBytes = syntheticVideo(208)
  const holdFault = await preparePreviewScenario(env, 'hold-fault', {
    seed: 19,
    fixture: proxyFixture(proxyBytes),
  })
  const holdReq = previewRequestOf(holdFault)
  holdFault.platform.failNext('hold')
  const holdFailed = await ensurePreview(holdFault.ctx, holdReq)
  assert.equal(holdFailed.status, 503, holdFailed.text)
  assert.equal(executionsOf(holdFault.simulator, holdFault.asset.version.versionId).length, 1)
  const holdRetried = await ensurePreview(holdFault.ctx, holdReq)
  assert.equal(holdRetried.status, 200, holdRetried.text)
  assert.equal(executionsOf(holdFault.simulator, holdFault.asset.version.versionId).length, 1)
  assert.equal(submissionsOf(holdFault.simulator, holdFault.asset.version.versionId).length, 1)
  await assertWriteAndCleanupFaults(env, proxyBytes)
}

async function assertWriteAndCleanupFaults(env: ApiHttpTestEnvironment, proxyBytes: Buffer): Promise<void> {
  const writeFault = await preparePreviewScenario(env, 'write-fault', {
    seed: 20,
    fixture: proxyFixture(proxyBytes),
  })
  const writeReq = previewRequestOf(writeFault)
  writeFault.platform.failNext('writeComplete')
  const writeFailed = await ensurePreview(writeFault.ctx, writeReq)
  assert.equal(writeFailed.status, 503, writeFailed.text)
  const writeRetried = await ensurePreview(writeFault.ctx, writeReq)
  assert.equal(writeRetried.status, 200, writeRetried.text)
  assert.equal(previewOf(writeRetried).state, 'ready')
  assert.equal(executionsOf(writeFault.simulator, writeFault.asset.version.versionId).length, 1)
  const cleanupFault = await preparePreviewScenario(env, 'release-fault', {
    seed: 21,
    fixture: proxyFixture(proxyBytes),
  })
  const cleanupReq = previewRequestOf(cleanupFault)
  const ready = await ensurePreview(cleanupFault.ctx, cleanupReq)
  assert.equal(ready.status, 200, ready.text)
  const proxyVersionId = String(previewOf(ready).proxy?.versionId)
  await releaseLease(cleanupFault.ctx, cleanupReq, { leaseId: previewOf(ready).lease?.id })
  cleanupFault.platform.failNext('release')
  const failedCleanup = await cleanupPreview(cleanupFault.ctx, cleanupReq)
  assert.equal(failedCleanup.status, 503, failedCleanup.text)
  const stillReady = await mapPreview(cleanupFault.ctx, cleanupReq, '1')
  assert.equal(stillReady.status, 200, stillReady.text)
  assert.equal(
    cleanupFault.platform.holdEvents.some(
      (event) =>
        event.action === 'release' && event.versionId === proxyVersionId && event.outcome === 'fault',
    ),
    true,
  )
  const retriedCleanup = await cleanupPreview(cleanupFault.ctx, cleanupReq)
  assert.equal(retriedCleanup.status, 200, retriedCleanup.text)
  assert.equal((retriedCleanup.body as { cleanup: { outcome: string } }).cleanup.outcome, 'removed')
  await assertOriginalReadable(cleanupFault.ctx, cleanupFault)
}

export async function runTranscodeFailureScenario(env: ApiHttpTestEnvironment): Promise<void> {
  await assertRetryableTranscode(env)
  await assertFatalTranscode(env)
  await assertInvalidOutputs(env)
}

async function assertRetryableTranscode(env: ApiHttpTestEnvironment): Promise<void> {
  const retryable = await preparePreviewScenario(env, 'fail-retry', {
    seed: 22,
    fixture: proxyFixture(syntheticVideo(209), {
      fail: { code: 'SIMULATED_TRANSCODE_FAILED', retryable: true },
    }),
  })
  const retryReq = previewRequestOf(retryable)
  const autoRetried = await ensurePreview(retryable.ctx, retryReq)
  assert.equal(autoRetried.status, 200, autoRetried.text)
  assert.equal(executionsOf(retryable.simulator, retryable.asset.version.versionId).length, 2)
  const keys = executionsOf(retryable.simulator, retryable.asset.version.versionId).map(
    (execution) => execution.idempotencyKey,
  )
  assert.notEqual(keys[0], keys[1])
  assert.equal(previewOf(autoRetried).state, 'ready')
}

async function assertFatalTranscode(env: ApiHttpTestEnvironment): Promise<void> {
  const fatal = await preparePreviewScenario(env, 'fail-fatal', {
    seed: 23,
    fixture: proxyFixture(syntheticVideo(210), {
      fail: { code: 'SIMULATED_FATAL', retryable: false },
    }),
  })
  const fatalReq = previewRequestOf(fatal)
  const failed = await ensurePreview(fatal.ctx, fatalReq)
  assert.equal(failed.status, 502, failed.text)
  assert.equal((failed.body as { code: string }).code, 'PREVIEW_TRANSCODE_FAILED')
  const fatalRetry = await ensurePreview(fatal.ctx, fatalReq)
  assert.equal(fatalRetry.status, 200, fatalRetry.text)
  assert.equal(previewOf(fatalRetry).state, 'ready')
  const fatalKeys = executionsOf(fatal.simulator, fatal.asset.version.versionId).map(
    (execution) => execution.idempotencyKey,
  )
  assert.equal(fatalKeys.length, 2)
  assert.notEqual(fatalKeys[0], fatalKeys[1])
}

async function assertInvalidOutputs(env: ApiHttpTestEnvironment): Promise<void> {
  const invalidProbe = await preparePreviewScenario(env, 'invalid-probe', {
    seed: 24,
    probe: { rotation: 90 },
  })
  const invalid = await ensurePreview(invalidProbe.ctx, previewRequestOf(invalidProbe))
  assert.equal(invalid.status, 502, invalid.text)
  assert.equal((invalid.body as { code: string }).code, 'PREVIEW_PROBE_INVALID')
  const badOutput = await preparePreviewScenario(env, 'bad-output', {
    seed: 25,
    fixture: proxyFixture(syntheticVideo(211), { width: 640, height: 480 }),
  })
  const bad = await ensurePreview(badOutput.ctx, previewRequestOf(badOutput))
  assert.equal(bad.status, 502, bad.text)
  assert.equal((bad.body as { code: string }).code, 'PREVIEW_OUTPUT_INVALID')
  assert.equal(executionsOf(badOutput.simulator, badOutput.asset.version.versionId).length, 1)
}
