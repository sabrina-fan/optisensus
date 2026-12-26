import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { narrationBase, requestsOf, submitCurrent } from './support/jm-010-generation-api-checks.mts'
import { assertJmError, jmSend, jmTaskPath } from './support/jm-http-flow.mts'
import { channel } from 'node:diagnostics_channel'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  currentTask,
  readBudget,
  type GenerationBase,
  generationResponseOf,
  invocationSubmitBodies,
  refreshGeneration,
  GENERATION_ASYNC_PROFILE,
} from './support/jm-010-generation-fixtures.mts'
import {
  mutateGenerationRecord,
  previewOf,
  previewRemake,
  remakeGeneration,
} from './support/jm-011-recovery-fixtures.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: 'JM-009 模型热发布',
    media: true,
    models: true,
  })
})
after(async () => {
  await env?.stop()
})

function publish(base: GenerationBase) {
  assert.equal(base.models.publish(base.group.namespace, base.profileKey, { modelId: base.modelId }), 2)
}

function reserve(base: GenerationBase, expectedQuoteSignature: string) {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, base.project.id)}/${base.task.id}/budget/reserve`,
    {
      segmentIndex: 1,
      idempotencyKey: 'qa-jmconf-reserve',
      expectedQuoteSignature,
    },
  )
}

test('JM-009 同模型热发布后旧报价不得预留', async () => {
  const base = await narrationBase(env, 'conf-quote')
  const quote = (await readBudget(base)).rows[0]!.quote_signature
  const beforeTask = await currentTask(base)
  publish(base)
  const response = await reserve(base, quote)
  const budget = await readBudget(base)
  assert.deepEqual(
    [response.status, requestsOf(budget, 1).length, (await currentTask(base)).spent],
    [409, 0, beforeTask.spent],
  )
  assertJmError(response, base.group, 409, 'JM_MODEL_CONFIG_CHANGED')
  assert.equal(budget.paused, true)
})

test('JM-009 停用拒绝新增占额，已预留同键重放保留原单', async () => {
  const base = await narrationBase(env, 'conf-disabled')
  const quote = (await readBudget(base)).rows[0]!.quote_signature
  const enable = (enabled: boolean) =>
    base.models.setProfileEnabled(base.group.namespace, base.profileKey, enabled)
  enable(false)
  assertJmError(await reserve(base, quote), base.group, 403, 'JM_MODEL_DISABLED')
  assert.equal((await readBudget(base)).reserved_total, 0)
  enable(true)
  base.models.setAuthorization(base.group.namespace, base.profileKey, 'revoked', null)
  assertJmError(await reserve(base, quote), base.group, 403, 'JM_AUTHORIZATION_REVOKED')
  base.models.setAuthorization(base.group.namespace, base.profileKey, 'active', null)
  assert.equal((await reserve(base, quote)).status, 200)
  const original = await readBudget(base)
  publish(base)
  assert.equal((await reserve(base, quote)).status, 200)
  const replay = await readBudget(base)
  assert.deepEqual(replay.requests, original.requests)
  assert.deepEqual(replay.ledger_entries, original.ledger_entries)
})

for (const remake of [false, true]) {
  test(`JM-010/012 ${remake ? '重做' : '首次'}预留取得旧配置后发布新版，发送前释放且不扣款`, async () => {
    const base = await narrationBase(env, remake ? 'conf-remake' : 'conf-first')
    if (remake) generationResponseOf(await submitCurrent(base, 1, 'conf-original'))
    const preview = remake ? previewOf(await previewRemake(base, 1)) : null
    const beforeBudget = await readBudget(base)
    const sent = invocationSubmitBodies(base).length
    const events = channel('http.server.response.finish')
    const host = new URL(base.models.url).host
    // 模拟器按预览（仅重做）、生成预检、预留返回 v1，随后热发布。
    let remaining = remake ? 3 : 2
    function change(message: unknown) {
      const { response } = message as { response: ServerResponse }
      if (
        response.req.headers.host === host &&
        response.req.url?.startsWith('/v1/models/capabilities') &&
        --remaining === 0
      )
        publish(base)
    }
    events.subscribe(change)
    const result = await (
      preview
        ? remakeGeneration(base, {
            segmentIndex: 1,
            idempotencyKey: 'conf-replace',
            expectedVersion: preview.taskVersion,
            previewSignature: preview.previewSignature,
          })
        : submitCurrent(base, 1, 'conf-submit')
    ).finally(() => events.unsubscribe(change))
    const budget = await readBudget(base)
    assert.deepEqual(
      [
        result.status,
        invocationSubmitBodies(base).length - sent,
        budget.reserved_total,
        budget.actual_spent_total - beforeBudget.actual_spent_total,
      ],
      [409, 0, 0, 0],
    )
    assertJmError(result, base.group, 409, 'JM_MODEL_CONFIG_CHANGED')
    assert.ok(requestsOf(budget, 1).some((r) => r.status === 'released'))
  })
}

test('JM-011 热发布后找回已受理 v1 回执，只结算一次并允许原键重放', async () => {
  const base = await narrationBase(env, 'conf-receipt', { profileKey: GENERATION_ASYNC_PROFILE })
  const pending = generationResponseOf(await submitCurrent(base, 1, 'conf-paid')).attempt!
  publish(base)
  const done = generationResponseOf(await refreshGeneration(base, { attemptId: pending.attemptId })).attempt!
  assert.equal(done.status, 'succeeded')
  assert.equal(done.configVersion, 1)
  const paid = await readBudget(base)
  assert.ok(paid.actual_spent_total > 0)
  const replay = generationResponseOf(await submitCurrent(base, 1, 'conf-paid'))
  assert.equal(replay.attempt?.attemptId, pending.attemptId)
  assert.deepEqual((await readBudget(base)).ledger_entries, paid.ledger_entries)
  assert.equal(invocationSubmitBodies(base).length, 1)
})

test('JM-011 中断后查无原单，旧模型预留不能按新版补发', async () => {
  const base = await narrationBase(env, 'conf-retry')
  base.models.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const failed = generationResponseOf(await submitCurrent(base, 1, 'conf-retry-first')).attempt!
  assert.equal(failed.status, 'uncertain')
  await mutateGenerationRecord(env, base.task.id, failed.attemptId, (r) => ({
    ...r,
    status: 'submitting',
    submitLeaseUntil: 0,
    completedAt: null,
    errorCode: null,
    errorMessage: null,
  }))
  publish(base)
  const sent = invocationSubmitBodies(base).length
  const attempt = generationResponseOf(
    await refreshGeneration(base, { attemptId: failed.attemptId }),
  ).attempt!
  assert.equal(invocationSubmitBodies(base).length, sent)
  assert.equal(attempt.status, 'uncertain')
  assert.equal(attempt.errorCode, 'JM_MODEL_CONFIG_CHANGED')
  const budget = await readBudget(base)
  assert.equal(budget.actual_spent_total, 0)
  assert.equal(requestsOf(budget, 1)[0]?.status, 'review_required')
})

test('JM-010 最后一次预检之后才换版，中台拒绝旧报价，预留不滞留也不扣款', async () => {
  const base = await narrationBase(env, 'conf-admission')
  const before = await readBudget(base)
  const events = channel('http.server.request.start')
  const host = new URL(base.models.url).host
  function republish(message: unknown) {
    const { request } = message as { request: IncomingMessage }
    if (
      request.headers.host === host &&
      request.method === 'POST' &&
      request.url === '/v1/models/invocations'
    ) {
      publish(base)
    }
  }
  events.subscribe(republish)
  const result = await submitCurrent(base, 1, 'conf-atomic').finally(() => events.unsubscribe(republish))
  const requests = invocationSubmitBodies(base)
  assert.equal(requests.length, 1)
  assert.deepEqual(requests[0]?.expectedModel, { modelId: base.modelId, configVersion: 1 })
  assertJmError(result, base.group, 409, 'JM_MODEL_CONFIG_CHANGED')
  const budget = await readBudget(base)
  assert.equal(budget.reserved_total, before.reserved_total)
  assert.equal(budget.actual_spent_total, before.actual_spent_total)
  assert.equal(requestsOf(budget, 1).at(-1)?.status, 'released')
})
