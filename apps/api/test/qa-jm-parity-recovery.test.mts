import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { createReferenceUpload } from './support/jm-008-reference-http-flow.mts'
import { narrationBase, replaceCurrent, submitCurrent } from './support/jm-010-generation-api-checks.mts'
import {
  attemptOfAttempt,
  invocationSubmitBodies,
  lookupRequests,
  readBudget,
  referenceBaseOf,
  refreshGeneration,
  seedGeneratedArtifact,
  segmentBaseOf,
  submitOperations,
  type GenerationBase,
} from './support/jm-010-generation-fixtures.mts'
import { fetchGrant, issueSegmentGrant, sha256Hex } from './support/jm-013-segment-review-fixtures.mts'
import { assertJmError, listModels, modelsOf } from './support/jm-http-flow.mts'

function useHappyWan(base: GenerationBase) {
  const ns = base.group.namespace
  base.models.seedCredential(ns, {
    alias: 'parity-happywan',
    provider: 'happywan',
    mode: 'encrypted',
    secret: 'synthetic-parity',
  })
  // 合成档案仅开放本次口播首段需要的两份参考和 720p。
  base.models.seedProfile(ns, {
    purpose: 'video.generate',
    profileKey: base.profileKey,
    modelId: base.modelId,
    provider: 'happywan',
    credentialAlias: 'parity-happywan',
    capabilities: ['video.generate', 'generation.video'],
    parameters: {
      prompt: { type: 'string', required: true, maxLength: 14500 },
      durationSec: { type: 'integer', required: true, min: 2, max: 45 },
      generateAudio: { type: 'boolean' },
      watermark: { type: 'boolean' },
      omniReferenceTaskType: { type: 'enum', enum: ['reference'] },
    },
    generation: {
      kinds: ['video'],
      aspectRatios: ['9:16'],
      resolutions: ['720p'],
      maxCount: 1,
      referenceRoles: ['reference', 'audio_reference'],
      maxReferences: 2,
      workflows: [],
    },
  })
}

async function loseReceipt(base: GenerationBase) {
  base.models.loseNextResponseAfterCommit()
  base.models.failNextLookup(503, 'MODEL_PROVIDER_UNAVAILABLE')
  const first = attemptOfAttempt(await submitCurrent(base, 1, 'jm-parity-lost'))
  assert.equal(first.status, 'uncertain')
  assert.equal(first.invocationId, null)
  assert.equal(first.versionId, null)
  assert.ok(lookupRequests(base) > 0)
  const budget = await readBudget(base)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(budget.reserved_total, 500)
  assert.equal(budget.requests[0]?.status, 'review_required')
  return first.attemptId
}

async function revokeAndCheckLock(base: GenerationBase) {
  base.models.setAuthorization(base.group.namespace, base.profileKey, 'revoked', null)
  const catalog = modelsOf(await listModels(base.ctx, base.group))
  const model = catalog.models.find((item) => item.profileKey === base.profileKey)
  assert.equal(model?.available, false)
  assert.equal(model?.unavailableReason, 'MODEL_AUTHORIZATION_REVOKED')
  const before = base.platform.requests.length
  const upload = await createReferenceUpload(referenceBaseOf(base), base.task.id, 'product', {
    fileName: 'example.png',
    contentType: 'image/png',
    byteSize: 20,
  })
  assertJmError(upload, base.group, 409, 'JM_TASK_LOCKED')
  assert.equal(
    base.platform.requests.slice(before).filter((req) => req.pathname === '/v1/storage/uploads').length,
    0,
  )
}

for (const provider of ['seedance', 'happywan']) {
  test(
    'JM-003/008 ' + provider + ' 受理丢回执且首查失败后撤权，锁定参考、恢复原单并下载，不再生成',
    async (t) => {
      const env = await startApiHttpTestEnvironment({
        batch: 'jm',
        label: 'QA-JM 权限与恢复',
        models: true,
        media: true,
      })
      t.after(() => env.stop())
      const base = await narrationBase(env, 'jm-parity-' + provider, {
        modelParameters: { generateAudio: true, watermark: true },
      })
      if (provider === 'happywan') useHappyWan(base)
      const attemptId = await loseReceipt(base)
      await revokeAndCheckLock(base)
      const refresh = async () => attemptOfAttempt(await refreshGeneration(base, { attemptId }))
      const offset = base.models.requests.length
      const recovered = await refresh()
      const lookup = base.models.requests
        .slice(offset)
        .find((request) => request.method === 'GET' && request.path === '/v1/models/invocations/lookup')
      assert.ok(lookup)
      assert.equal(lookup.headers.actorId, base.group.account.userId)
      assert.equal(lookup.headers.namespace, base.group.namespace)
      const key = invocationSubmitBodies(base)[0]?.idempotencyKey
      assert.ok(typeof key === 'string' && key.length > 0)
      assert.equal(new URLSearchParams(lookup.search).get('idempotencyKey'), key)
      assert.equal(recovered.status, 'succeeded')
      assert.equal(recovered.attemptId, attemptId)
      assert.ok(recovered.artifact && recovered.invocationId && recovered.versionId)
      assert.equal(base.models.invocation(base.group.namespace, recovered.invocationId)?.provider, provider)
      assert.equal((await refresh()).versionId, recovered.versionId)
      seedGeneratedArtifact(base, recovered)
      const grant = await issueSegmentGrant(segmentBaseOf(base), 0, { purpose: 'transfer' })
      assert.equal(grant.versionId, recovered.artifact.platformVersionId)
      const file = await fetchGrant(grant)
      assert.equal(file.status, 200)
      assert.equal(sha256Hex(file.bytes), recovered.artifact.digest)
      assertJmError(
        await replaceCurrent(base, 1, 'jm-parity-new'),
        base.group,
        403,
        'JM_AUTHORIZATION_REVOKED',
      )
      const budget = await readBudget(base)
      assert.equal(budget.reserved_total, 0)
      assert.equal(budget.actual_spent_total, 80)
      assert.equal(budget.requests.length, 1)
      assert.equal(budget.ledger_entries.filter((entry) => entry.kind === 'settle').length, 1)
      assert.equal(budget.reconciliation.balanced, true)
      assert.equal(invocationSubmitBodies(base).length, 1)
      assert.equal(submitOperations(base), 1)
    },
  )
}
