import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { ServerResponse } from 'node:http'
import { after, before, test, type TestContext } from 'node:test'
import { channel } from 'node:diagnostics_channel'
import { seedJmPricingRules } from './support/jm-009-http-fixtures.mts'
import { setBudget } from './support/jm-http-narration-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { narrationBase, replaceCurrent, submitCurrent } from './support/jm-010-generation-api-checks.mts'
import {
  GENERATION_ASYNC_PROFILE,
  refreshGeneration,
  stopGeneration,
  currentTask,
  generationResponseOf,
  generationOf,
  getGeneration,
  invocationSubmitBodies,
  overridePrompt,
  readBudget,
  segmentBaseOf,
  type GenerationBase,
} from './support/jm-010-generation-fixtures.mts'
import {
  mutateGenerationRecord,
  previewOf,
  previewRemake,
  remakeGeneration,
} from './support/jm-011-recovery-fixtures.mts'
import { readSegmentState, restoreSegment } from './support/jm-013-segment-review-fixtures.mts'
import { assertJmError } from './support/jm-http-flow.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: 'JM-012 重做', media: true, models: true })
})
after(async () => {
  await env?.stop()
})

async function order(base: GenerationBase, idempotencyKey: string) {
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.eligible, true)
  return {
    segmentIndex: 1,
    idempotencyKey,
    expectedVersion: preview.taskVersion,
    previewSignature: preview.previewSignature,
  }
}

test('JM-012 重做仅在新片激活后更新实拍提示与片头秒数，失败保留旧片和手改', async () => {
  const base = await narrationBase(env, 'qa-activation')
  const first = generationResponseOf(await submitCurrent(base, 1, 'qa-initial')).attempt!
  const expected = '【先动作后讲话】开头0—3秒，人物走入画面。\n甲  乙😀'
  await overridePrompt(base, 1, expected)
  const state = async () => (await readSegmentState(segmentBaseOf(base))).segments[0]!
  const preview = previewOf(await previewRemake(base, 1))
  assert.equal(preview.plan!.prompt, expected)
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_REJECTED')
  assertJmError(
    await remakeGeneration(base, await order(base, 'qa-reject')),
    base.group,
    502,
    'MODEL_PROVIDER_REJECTED',
  )
  const failed = (await currentTask(base)).segments[0]!
  assert.equal(failed.prompt_override, expected)
  assert.ok(failed.prompt === first.prompt)
  assert.equal((await state()).activeVersionId, first.versionId)
  assert.equal((await state()).openingActivitySeconds, 0)
  const accepted = generationResponseOf(
    await remakeGeneration(base, await order(base, 'qa-confirm')),
  ).attempt!
  assert.equal(accepted.status, 'succeeded')
  assert.equal(accepted.prompt, expected)
  const sent = invocationSubmitBodies(base)
  assert.equal(sent.length, 3)
  assert.equal((sent[2]!.parameters as Record<string, unknown>).prompt, expected)
  const active = await state()
  assert.equal(active.activeVersionId, accepted.versionId)
  assert.notEqual(active.activeVersionId, first.versionId)
  assert.equal(active.openingActivitySeconds, 3)
  const saved = (await currentTask(base)).segments[0]!
  assert.equal(saved.prompt_override, expected)
  assert.equal(saved.prompt, expected)
  const history = generationOf(await getGeneration(base)).attempts.find(
    (r) => r.attemptId === first.attemptId,
  )
  assert.equal(history?.versionId, first.versionId)
  assert.ok(history?.prompt === first.prompt)
  await overridePrompt(base, 1, '')
  const reset = previewOf(await previewRemake(base, 1))
  assert.ok(reset.plan!.prompt === first.prompt)
  assert.equal((await state()).openingActivitySeconds, 3)
  generationResponseOf(await remakeGeneration(base, await order(base, 'qa-reset')))
  assert.equal((await state()).openingActivitySeconds, 0)
  const restored = (await currentTask(base)).segments[0]!
  assert.ok(restored.prompt === first.prompt)
  assert.equal(restored.prompt_override, undefined)
})

test('JM-012 取消已受理的重做不切换片头或成片，预留释放', async () => {
  const base = await narrationBase(env, 'qa-remake-cancel', { profileKey: GENERATION_ASYNC_PROFILE })
  const pending = generationResponseOf(await submitCurrent(base, 1, 'qa-cancel-first')).attempt!
  const first = generationResponseOf(await refreshGeneration(base, { attemptId: pending.attemptId })).attempt!
  assert.equal(first.status, 'succeeded')
  const edit = '【先动作后讲话】开头0—4秒。'
  await overridePrompt(base, 1, edit)
  const waiting = generationResponseOf(
    await remakeGeneration(base, await order(base, 'qa-cancel-remake')),
  ).attempt!
  assert.equal(waiting.status, 'pending')
  assert.ok(waiting.invocationId)
  const invocation = base.models.invocation(base.group.namespace, waiting.invocationId)
  assert.ok(invocation)
  // 取消只确认任务状态；用户预留按独立用量查单确认已释放后释放。
  base.models.setUsageOverride(invocation.usageId, { state: 'released' })
  const stopped = generationResponseOf(await stopGeneration(base, { reason: '合成取消' })).attempt!
  assert.equal(stopped.status, 'cancelled')
  const segment = (await currentTask(base)).segments[0]!
  assert.equal(segment.prompt_override, edit)
  assert.ok(segment.prompt === first.prompt)
  const state = (await readSegmentState(segmentBaseOf(base))).segments[0]!
  assert.equal(state.activeVersionId, first.versionId)
  assert.equal(state.openingActivitySeconds, 0)
  assert.deepEqual((await readBudget(base)).requests.map((r) => r.status).sort(), ['cancelled', 'settled'])
})

test('JM-012 无签名历史替换只能按旧入口找回，不能用新预览认领旧单', async () => {
  const base = await narrationBase(env, 'qa-legacy')
  generationResponseOf(await submitCurrent(base, 1, 'qa-legacy-initial'))
  const key = 'qa-legacy-order'
  const old = generationResponseOf(await replaceCurrent(base, 1, key)).attempt!
  const legacy = JSON.stringify({ mode: 'replace', segmentIndex: 1, taskId: base.task.id })
  await mutateGenerationRecord(env, base.task.id, old.attemptId, (record) => ({
    ...record,
    requestDigest: createHash('sha256').update(legacy).digest('hex'),
  }))
  const replay = generationResponseOf(await replaceCurrent(base, 1, key))
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt!.attemptId, old.attemptId)
  const before = await readBudget(base)
  const signed = await order(base, key)
  const result = await remakeGeneration(base, signed)
  assert.equal(result.status, 409)
  assertJmError(result, base.group, 409, 'JM_GENERATION_CONFLICT')
  assert.deepEqual((await readBudget(base)).requests, before.requests)
  assert.equal(invocationSubmitBodies(base).length, 2)
})

test('JM-012 确认期间同配置号的档案换到另一可用模型，旧预览不得生成或计费', async (t) => {
  const base = await narrationBase(env, 'qa-remake-model')
  generationResponseOf(await submitCurrent(base, 1, 'qa-model-initial'))
  const model = 'synthetic-remake-other'
  await setBudget(base.ctx, base.group, model, 'provider_fee_micros', 500000)
  await seedJmPricingRules({ ...base, simulator: base.models }, { model, rate720: 100, rate480: 50 })
  const signed = await order(base, 'qa-model-change')
  const before = await readBudget(base)
  const events = channel('http.server.response.finish')
  const offset = base.models.requests.length
  let changed = false
  const switchModel = () => {
    if (!base.models.requests.slice(offset).some((r) => r.path === '/v1/models/capabilities')) return
    events.unsubscribe(switchModel)
    changed = true
    base.models.setCapabilityExtra({ modelId: model })
  }
  t.after(() => {
    events.unsubscribe(switchModel)
    base.models.setCapabilityExtra(undefined)
  })
  events.subscribe(switchModel)
  const result = await remakeGeneration(base, signed)
  assert.equal(changed, true)
  assert.equal(invocationSubmitBodies(base).length, 1)
  assertJmError(result, base.group, 409, 'JM_REMAKE_PREVIEW_STALE')
  assert.deepEqual((await readBudget(base)).requests, before.requests)
})

test('JM-012 调价不沿用旧预览，重新预览后只按新价预留一次', async () => {
  const base = await narrationBase(env, 'qa-remake-price')
  generationResponseOf(await submitCurrent(base, 1, 'qa-price-initial'))
  const signed = await order(base, 'qa-price-order')
  const before = await readBudget(base)
  await seedJmPricingRules(
    { ...base, simulator: base.models },
    { model: base.modelId, rate720: 120, rate480: 60 },
  )
  const stale = await remakeGeneration(base, signed)
  assertJmError(stale, base.group, 409, 'JM_REMAKE_PREVIEW_STALE')
  assert.equal(invocationSubmitBodies(base).length, 1)
  assert.deepEqual((await readBudget(base)).requests, before.requests)
  const next = previewOf(await previewRemake(base, 1))
  assert.equal(next.cost.additionalEstimatedAmount, 600)
  const fresh = { ...signed, previewSignature: next.previewSignature }
  const accepted = generationResponseOf(await remakeGeneration(base, fresh))
  assert.equal(accepted.attempt!.status, 'succeeded')
  assert.equal(generationResponseOf(await remakeGeneration(base, fresh)).replayed, true)
  assert.equal(invocationSubmitBodies(base).length, 2)
  assert.deepEqual(
    (await readBudget(base)).requests.map((r) => r.estimated_amount).sort((a, b) => a - b),
    [500, 600],
  )
})

test('JM-012 中断重做无受理号，预留模型与待发单不符时不得续发', async () => {
  const base = await narrationBase(env, 'qa-remake-resume')
  generationResponseOf(await submitCurrent(base, 1, 'qa-resume-initial'))
  const signed = await order(base, 'qa-resume-order')
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const failed = generationResponseOf(await remakeGeneration(base, signed)).attempt!
  assert.equal(failed.status, 'uncertain')
  await mutateGenerationRecord(env, base.task.id, failed.attemptId, (r) => ({
    ...r,
    modelId: 'synthetic-other',
    status: 'submitting',
    submitLeaseUntil: 0,
    completedAt: null,
    errorCode: null,
    errorMessage: null,
  }))
  const before = invocationSubmitBodies(base).length
  const response = generationResponseOf(await refreshGeneration(base, { attemptId: failed.attemptId }))
  assert.equal(invocationSubmitBodies(base).length, before)
  assert.equal(response.attempt!.status, 'uncertain')
  assert.equal(response.attempt!.errorCode, 'JM_BUDGET_STATE_INVALID')
})

// Hold only the local simulator's next capability response after confirmation
// revalidated the preview. Complete the concurrent public operation before replying.
async function confirmDuringChange(t: TestContext, base: GenerationBase, change: () => Promise<void>) {
  const signed = await order(base, 'qa-confirm-drift')
  const events = channel('http.server.request.start')
  const host = new URL(base.models.url).host
  let seen = false
  let pending: Promise<void> | undefined
  const intercept = (message: unknown) => {
    const { response } = message as { response: ServerResponse }
    if (response.req.headers.host !== host || !response.req.url?.startsWith('/v1/models/capabilities')) return
    if (!seen) {
      seen = true
      return
    }
    events.unsubscribe(intercept)
    const end = response.end.bind(response)
    t.mock.method(response, 'end', (bytes: Buffer) => {
      pending = change().finally(() => {
        end(bytes)
      })
      void pending.catch(() => undefined)
      return response
    })
  }
  events.subscribe(intercept)
  try {
    const result = await remakeGeneration(base, signed)
    assert.ok(pending, '未触发确认期间的并发操作')
    await pending
    return result
  } finally {
    events.unsubscribe(intercept)
  }
}

test('JM-012 确认后、预留前调价，原报价不得占额或派单', async (t) => {
  const base = await narrationBase(env, 'qa-price-drift')
  generationResponseOf(await submitCurrent(base, 1, 'qa-price-first'))
  const before = await readBudget(base)
  const result = await confirmDuringChange(t, base, () =>
    seedJmPricingRules(
      { ...base, simulator: base.models },
      { model: base.modelId, rate720: 130, rate480: 50 },
    ),
  )
  assert.equal(invocationSubmitBodies(base).length, 1)
  assert.deepEqual((await readBudget(base)).requests, before.requests)
  assertJmError(result, base.group, 409, 'JM_REMAKE_PREVIEW_STALE')
})

test('JM-012 确认期间切回历史版本，旧预览不能替换恢复后的片段', async (t) => {
  const base = await narrationBase(env, 'qa-version-drift')
  const first = generationResponseOf(await submitCurrent(base, 1, 'qa-version-first')).attempt!
  const second = generationResponseOf(await replaceCurrent(base, 1, 'qa-version-next')).attempt!
  assert.notEqual(first.versionId, second.versionId)
  const before = await readBudget(base)
  const result = await confirmDuringChange(t, base, async () => {
    const state = await restoreSegment(segmentBaseOf(base), 0, first.versionId!)
    assert.equal(state.segments[0]!.activeVersionId, first.versionId)
  })
  assert.equal(invocationSubmitBodies(base).length, 2)
  assert.deepEqual((await readBudget(base)).requests, before.requests)
  assertJmError(result, base.group, 409, 'JM_REMAKE_PREVIEW_STALE')
})
