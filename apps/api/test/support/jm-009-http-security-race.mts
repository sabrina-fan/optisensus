import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import { assertJmError, jmSend, jmTaskPath } from './jm-http-flow.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import { setBudget } from './jm-http-narration-fixtures.mts'
import type { SimGenerationConfig } from './mp-005-simulator-types.mts'
import {
  applyBudgetLibrary,
  budgetOf,
  budgetTestBase,
  createBudgetTask,
  getBudget,
  markBudgetReview,
  refreshBudgetGeneration,
  releaseBudget,
  reserveBudget,
  seedJmPricingRules,
  setTwoTenSecondSegments,
  submitBudgetGeneration,
} from './jm-009-http-fixtures.mts'

const ASYNC_PROFILE = 'video-async-sec'
const ASYNC_MODEL = 'synthetic-video-async-sec-v1'

const ASYNC_PARAMS = {
  prompt: { type: 'string' as const, required: true, minLength: 1, maxLength: 4000 },
  durationSec: { type: 'integer' as const, required: false, min: 1, max: 30 },
  ratio: { type: 'enum' as const, required: false, enum: ['720p', '480p'], default: '720p' },
  draft: { type: 'boolean' as const, required: false },
  omniReferenceTaskType: {
    type: 'enum' as const,
    required: false,
    enum: ['auto', 'reference', 'edit', 'extend'],
  },
}

const ASYNC_GENERATION: SimGenerationConfig = {
  kinds: ['video'],
  aspectRatios: ['9:16', '16:9'],
  resolutions: ['480p', '720p', '1080p'],
  maxCount: 1,
  referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference'],
  maxReferences: 8,
  workflows: [],
}

function seedAsyncProfile(base: NarrationBase): void {
  base.simulator.seedProfile(base.group.namespace, {
    purpose: 'video.generate',
    profileKey: ASYNC_PROFILE,
    displayName: '合成异步视频模型',
    modelId: ASYNC_MODEL,
    provider: 'http',
    credentialAlias: 'vendor-video',
    capabilities: ['video.generate'],
    parameters: ASYNC_PARAMS,
    generation: ASYNC_GENERATION,
  })
}

export async function assertInProgressReleaseBlocked(ctxBase: NarrationBase): Promise<void> {
  const base = await budgetTestBase(ctxBase.ctx, ctxBase.simulator, `async-${Date.now()}`)
  seedAsyncProfile(base)
  await setBudget(base.ctx, base.group, ASYNC_MODEL, 'provider_fee_micros', 5000)
  await seedJmPricingRules(base, { rate720: 20, rate480: 9, model: ASYNC_MODEL })
  const task = await createBudgetTask(base, { budget: 1000, modelProfileKey: ASYNC_PROFILE })
  await setTwoTenSecondSegments(base, task.id, task.version, task.segments)
  await applyBudgetLibrary(base, task.id)
  const attempt = await submitBudgetGeneration(base, task.id, 1, 'sec-async-1')
  assert.equal(attempt.status, 'pending')
  assert.ok(attempt.invocationId)
  const active = budgetOf(await getBudget(base, task.id))
  const request = active.requests.find((entry) => entry.segment_index === 1 && entry.status === 'reserved')
  assert.ok(request, '进行中的生成应保留预留')
  const snapshot = JSON.stringify(active)
  assertJmError(
    await releaseBudget(base, task.id, request.idempotency_key, {
      reason: 'cancel_while_running',
      kind: 'cancelled',
      confirmedNotCharged: true,
    }),
    base.group,
    409,
    'JM_BUDGET_STATE_INVALID',
  )
  assertJmError(
    await markBudgetReview(base, task.id, request.idempotency_key, {
      reason: 'forged_ref',
      providerRequestId: 'prov-forged',
    }),
    base.group,
    409,
    'JM_BUDGET_REQUEST_CONFLICT',
  )
  assert.equal(JSON.stringify(budgetOf(await getBudget(base, task.id))), snapshot)
  const refreshed = await refreshBudgetGeneration(base, task.id, attempt.attemptId)
  assert.equal(refreshed.status, 'succeeded')
  const final = budgetOf(await getBudget(base, task.id))
  const settled = final.requests.find((entry) => entry.idempotency_key === request.idempotency_key)!
  assert.equal(settled.status, 'settled')
  assert.equal(settled.measured_quantity, 80)
  assert.equal(final.actual_spent_total, 80)
  assert.equal(final.reconciliation.balanced, true)
}

async function submitRaw(
  base: NarrationBase,
  taskId: string,
  segmentIndex: number,
  idempotencyKey: string,
): Promise<ApiResponse> {
  return jmSend(base.ctx, base.group, 'POST', budgetGenerationPath(base, taskId), {
    segmentIndex,
    idempotencyKey,
  })
}

function budgetGenerationPath(base: NarrationBase, taskId: string): string {
  return `${jmTaskPath(base.group, base.project.id)}/${taskId}/generation/submit`
}

async function assertRaceOutcome(
  base: NarrationBase,
  taskId: string,
  releaseRes: ApiResponse,
  submitRes: ApiResponse,
): Promise<void> {
  if (releaseRes.status === 409) {
    assertJmError(releaseRes, base.group, 409, 'JM_BUDGET_STATE_INVALID')
    assert.equal(submitRes.status, 409, submitRes.text)
  } else {
    assert.equal(releaseRes.status, 200, releaseRes.text)
  }
  assert.ok([200, 409].includes(submitRes.status), submitRes.text)
  if (submitRes.status === 409) {
    const code = (submitRes.body as { code: string }).code
    assert.ok(['JM_SEGMENT_BUDGET_ACTIVE', 'JM_TASK_CONFLICT'].includes(code), code)
  }
  const released = budgetOf(
    await releaseBudget(base, taskId, 'sec-race-manual', {
      reason: 'race_release',
      kind: 'cancelled',
    }),
  )
  assert.equal(released.reserved_total, 0)
  assert.equal(released.reconciliation.balanced, true)
  const generated = released.requests.filter((entry) => entry.idempotency_key !== 'sec-race-manual')
  if (submitRes.status === 200 && generated.length > 0) {
    assert.equal(
      generated.some((entry) => entry.status === 'settled'),
      true,
    )
    assert.equal(released.actual_spent_total, 80)
  } else {
    assert.equal(generated.length, 0)
    assert.equal(released.actual_spent_total, 0)
  }
}

export async function assertReleaseSubmitRace(base: NarrationBase): Promise<void> {
  const task = await createBudgetTask(base, { budget: 1000 })
  await setTwoTenSecondSegments(base, task.id, task.version, task.segments)
  await applyBudgetLibrary(base, task.id)
  budgetOf(await reserveBudget(base, task.id, { segmentIndex: 1, idempotencyKey: 'sec-race-manual' }))
  const [releaseRes, submitRes] = await Promise.all([
    releaseBudget(base, task.id, 'sec-race-manual', { reason: 'race_release', kind: 'cancelled' }),
    submitRaw(base, task.id, 1, 'sec-race-gen'),
  ])
  await assertRaceOutcome(base, task.id, releaseRes, submitRes)
}
