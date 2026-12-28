import { expect, it } from 'vitest'
import { AccessError } from '../src/access-policy.ts'
import { isDefiniteRejection } from '../src/budgeted-call-errors.ts'
import { AccessDatabaseService } from '../src/access-database.service.ts'
import { IdentityService } from '../src/identity.service.ts'
import { ModelGatewayClient } from '../src/model-gateway.client.ts'
import { WorkbenchAccessService } from '../src/workbench-access.service.ts'
import { runBudgetedModelCall } from '../src/model-gateway-budget.ts'
import { PlatformGatewayService } from '../src/platform-gateway.service.ts'
import { SpeechGatewayService } from '../src/speech-gateway.service.ts'
import {
  captureErrors,
  context,
  fakeStore,
  handle,
  invocationOf,
  settledDetail,
  streamOf,
} from './support/budgeted-call-failure-fixtures.mts'

function openClient() {
  return new ModelGatewayClient({ baseUrl: 'http://127.0.0.1', timeoutMs: 100 }, undefined)
}

it('只有明确的非平台 4xx 拒绝才被视为确定拒绝', () => {
  for (const status of [400, 401, 403, 404, 422]) {
    expect(isDefiniteRejection(new AccessError('MODEL_ACCESS_DENIED', 'denied', status, 'denied'))).toBe(true)
  }
  for (const status of [409, 429, 500, 502, 503]) {
    expect(isDefiniteRejection(new AccessError('MODEL_RATE_LIMITED', 'retry', status, 'retry'))).toBe(false)
  }
  expect(
    isDefiniteRejection(new AccessError('PLATFORM_UNAVAILABLE', 'unavailable', 403, 'platform_unavailable')),
  ).toBe(false)
  expect(isDefiniteRejection(new Error('socket hang up'))).toBe(false)
})

it('MP-005 接单前换版明确拒绝，其他 409 仍待核对', () => {
  const rejected = (code: string, status = 409) =>
    isDefiniteRejection(new AccessError(code, 'changed', status, 'changed'))
  for (const code of ['PRICE_CHANGED', 'PRICE_NOT_FOUND', 'INSUFFICIENT_FUNDS']) {
    expect(rejected(code)).toBe(true)
    expect(rejected(code, 503)).toBe(false)
  }
  expect(rejected('MODEL_CONFIG_CHANGED')).toBe(true)
  expect(rejected('MODEL_CONFIG_CHANGED', 503)).toBe(false)
  expect(rejected('MODEL_IDEMPOTENCY_CONFLICT')).toBe(false)
  expect(rejected('LEDGER_IDEMPOTENCY_CONFLICT')).toBe(false)
})

it('handleError 明确 4xx 释放，未知/429/平台错误保留待核对', async () => {
  const released = fakeStore()
  const denied = new AccessError('MODEL_ACCESS_DENIED', 'denied', 403, 'model_access_denied')
  await expect(released.service.handleError(handle, denied)).resolves.toEqual({ kind: 'released' })
  expect(released.state.releases).toEqual([
    { taskId: 'bcall_test', reason: 'platform_rejected:MODEL_ACCESS_DENIED' },
  ])
  expect(released.state.reviews).toHaveLength(0)

  const unknown = fakeStore()
  await expect(unknown.service.handleError(handle, new Error('socket hang up'))).resolves.toEqual({
    kind: 'review',
    reason: 'call_outcome_unknown:unknown',
  })
  expect(unknown.state.releases).toHaveLength(0)
  expect(unknown.state.reviews[0]).toMatchObject({
    reason: 'call_outcome_unknown:unknown',
    executionId: null,
    usageId: null,
  })

  const limited = fakeStore()
  const rateError = new AccessError('MODEL_RATE_LIMITED', 'slow down', 429, 'rate_limited')
  await expect(limited.service.handleError(handle, rateError)).resolves.toEqual({
    kind: 'review',
    reason: 'call_outcome_unknown:model_rate_limited',
  })
  expect(limited.state.releases).toHaveLength(0)

  const platform = fakeStore()
  const platformError = new AccessError('PLATFORM_UNAVAILABLE', 'down', 503, 'unavailable')
  await expect(platform.service.handleError(handle, platformError)).resolves.toEqual({
    kind: 'review',
    reason: 'call_outcome_unknown:platform_unavailable',
  })
  expect(platform.state.releases).toHaveLength(0)
})

it('handleError 标记待核对失败时抛出并记录，不释放预留', async () => {
  const { service, state } = fakeStore({ failReview: true })
  let caught: unknown
  const logs = await captureErrors(async () => {
    try {
      await service.handleError(handle, new Error('timeout'))
    } catch (error) {
      caught = error
    }
  })
  expect(caught).toBeInstanceOf(Error)
  expect((caught as Error).message).toBe('review db down')
  expect(state.releases).toHaveLength(0)
  expect(state.reviewAttempts).toBe(1)
  expect(logs.join('\n')).toContain('budget.review_mark_failed')
})

it('runBudgetedModelCall 异常不被吞成成功，确定拒绝释放、markReview 失败保留可观测', async () => {
  const released = fakeStore()
  const denied = new AccessError('MODEL_ACCESS_DENIED', 'denied', 403, 'model_access_denied')
  await expect(
    runBudgetedModelCall({
      budgeted: released.service,
      context,
      purpose: 'text.generate',
      profileKey: 'budget-chat',
      idempotencyKey: 'call-403',
      openClient,
      trace: 'trace-403',
      execute: async () => {
        throw denied
      },
    }),
  ).rejects.toBe(denied)
  const stringMatcher: unknown = expect.any(String)
  expect(released.state.releases).toEqual([
    { taskId: stringMatcher, reason: 'platform_rejected:MODEL_ACCESS_DENIED' },
  ])

  const failed = fakeStore({ failReview: true })
  const original = new Error('connection reset')
  let caught: unknown
  const logs = await captureErrors(async () => {
    try {
      await runBudgetedModelCall({
        budgeted: failed.service,
        context,
        purpose: 'text.generate',
        profileKey: 'budget-chat',
        idempotencyKey: 'call-unknown',
        openClient,
        trace: 'trace-unknown',
        execute: async () => {
          throw original
        },
      })
    } catch (error) {
      caught = error
    }
  })
  expect(caught).toBe(original)
  expect(failed.state.releases).toHaveLength(0)
  expect(failed.state.reviewAttempts).toBe(1)
  expect(logs.join('\n')).toContain('budget.call_error_reconcile_failed')
})

it('runBudgetedModelCall 结算/待核对标记失败时传播错误而非返回成功', async () => {
  const { service, state } = fakeStore({ failReview: true })
  let resolved = false
  const logs = await captureErrors(async () => {
    try {
      await runBudgetedModelCall({
        budgeted: service,
        context,
        purpose: 'text.generate',
        profileKey: 'budget-chat',
        idempotencyKey: 'call-mark-fail',
        openClient,
        trace: 'trace-mark-fail',
        execute: async () => ({ invocation: invocationOf('succeeded', null) }),
      })
      resolved = true
    } catch {
      // 预期失败
    }
  })
  expect(resolved).toBe(false)
  expect(state.releases).toHaveLength(0)
  expect(state.settles).toHaveLength(0)
  expect(logs.join('\n')).toContain('budget.review_mark_failed')
})

it('语音与平台网关对账失败时仍抛出原错误并记录可观测事件', async () => {
  const original = new Error('review db down')
  const { service } = fakeStore()
  service.handleError = async () => {
    throw new Error('review db down')
  }
  const identity = new IdentityService()
  const workbench = new WorkbenchAccessService(identity, new AccessDatabaseService(identity))
  const platform = new PlatformGatewayService(identity, service)
  const speech = new SpeechGatewayService(workbench, platform, service)
  let speechCaught: unknown
  const speechLogs = await captureErrors(async () => {
    try {
      await speech['handleSubmitError'](handle, original)
    } catch (error) {
      speechCaught = error
    }
  })
  expect(speechCaught).toBe(original)
  expect(speechLogs.join('\n')).toContain('budget.speech_error_reconcile_failed')

  let platformCaught: unknown
  const platformLogs = await captureErrors(async () => {
    try {
      await platform['handleCallError'](handle, original)
    } catch (error) {
      platformCaught = error
    }
  })
  expect(platformCaught).toBe(original)
  expect(platformLogs.join('\n')).toContain('budget.call_error_reconcile_failed')
})

it('流式消费者提前结束标记待核对，markReview 失败时迭代抛错', async () => {
  const { service, state } = fakeStore()
  const wrapped = service.wrapStream({
    handle,
    stream: streamOf([
      { type: 'chunk', invocationId: 'inv_test', index: 0, delta: '部分' },
      { type: 'chunk', invocationId: 'inv_test', index: 1, delta: '后续' },
    ]),
    readDetail: async () => settledDetail,
  })
  for await (const event of wrapped.events) {
    expect(event.type).toBe('chunk')
    break
  }
  expect(state.reviews).toEqual([
    { taskId: 'bcall_test', reason: 'stream_interrupted', executionId: null, usageId: null },
  ])
  expect(state.settles).toHaveLength(0)
  expect(state.releases).toHaveLength(0)

  const failing = fakeStore({ failReview: true })
  const wrappedFail = failing.service.wrapStream({
    handle,
    stream: streamOf([{ type: 'chunk', invocationId: 'inv_test', index: 0, delta: '部分' }]),
    readDetail: async () => settledDetail,
  })
  let caught: unknown
  const logs = await captureErrors(async () => {
    try {
      for await (const _event of wrappedFail.events) {
        break
      }
    } catch (error) {
      caught = error
    }
  })
  expect(caught).toBeInstanceOf(Error)
  expect((caught as Error).message).toBe('review db down')
  expect(failing.state.releases).toHaveLength(0)
  expect(failing.state.settles).toHaveLength(0)
  expect(logs.join('\n')).toContain('budget.review_mark_failed')
})

it('流式异常中断保留待核对，错误事件不吞成成功', async () => {
  const interrupted = fakeStore()
  const sourceError = new Error('socket reset')
  const wrapped = interrupted.service.wrapStream({
    handle,
    stream: {
      events: (async function* () {
        yield { type: 'chunk', invocationId: 'inv_test', index: 0, delta: '部分' } as const
        throw sourceError
      })(),
      abort() {},
    },
    readDetail: async () => settledDetail,
  })
  let caught: unknown
  try {
    for await (const _event of wrapped.events) {
      // 消费到中断
    }
  } catch (error) {
    caught = error
  }
  expect(caught).toBe(sourceError)
  expect(interrupted.state.reviews).toEqual([
    {
      taskId: 'bcall_test',
      reason: 'stream_interrupted:unknown',
      executionId: null,
      usageId: null,
    },
  ])
  expect(interrupted.state.settles).toHaveLength(0)
  expect(interrupted.state.releases).toHaveLength(0)

  const errored = fakeStore()
  const wrappedError = errored.service.wrapStream({
    handle,
    stream: streamOf([
      { type: 'chunk', invocationId: 'inv_test', index: 0, delta: '部分' },
      { type: 'error', code: 'UPSTREAM_FAILED', message: '供应商失败' },
    ]),
    readDetail: async () => settledDetail,
  })
  const events: string[] = []
  for await (const event of wrappedError.events) events.push(event.type)
  expect(events).toEqual(['chunk', 'error'])
  expect(errored.state.reviews[0]).toMatchObject({ reason: 'stream_error:upstream_failed' })
  expect(errored.state.settles).toHaveLength(0)
  expect(errored.state.releases).toHaveLength(0)
})

it('流式完成事件按统一用量结算；详情不可用保留待核对且不伪成功', async () => {
  const settled = fakeStore()
  const wrapped = settled.service.wrapStream({
    handle,
    stream: streamOf([
      { type: 'chunk', invocationId: 'inv_test', index: 0, delta: '完成' },
      {
        type: 'completed',
        replayed: false,
        invocation: invocationOf('succeeded', 'usage_test'),
      },
    ]),
    readDetail: async () => settledDetail,
  })
  const events: string[] = []
  for await (const event of wrapped.events) events.push(event.type)
  expect(events).toEqual(['chunk', 'completed'])
  expect(settled.state.settles).toEqual([
    {
      taskId: 'bcall_test',
      measured: { provider_fee_micros: 120, compute_ms: 17 },
    },
  ])
  expect(settled.state.reviews).toHaveLength(0)

  const unavailable = fakeStore()
  const wrappedNoDetail = unavailable.service.wrapStream({
    handle,
    stream: streamOf([
      {
        type: 'completed',
        replayed: false,
        invocation: invocationOf('succeeded', 'usage_test'),
      },
    ]),
    readDetail: async () => {
      throw new AccessError('PLATFORM_UNAVAILABLE', 'down', 503, 'unavailable')
    },
  })
  const noDetailEvents: string[] = []
  for await (const event of wrappedNoDetail.events) noDetailEvents.push(event.type)
  expect(noDetailEvents).toEqual(['completed'])
  expect(unavailable.state.reviews).toEqual([
    {
      taskId: 'bcall_test',
      reason: 'usage_detail_unavailable:platform_unavailable',
      executionId: 'exec_test',
      usageId: 'usage_test',
    },
  ])
  expect(unavailable.state.settles).toHaveLength(0)
  expect(unavailable.state.releases).toHaveLength(0)
})

const amount = (value: string) => ({ currency: 'CNY' as const, amount: value })
const bill = {
  usageId: 'usage_test',
  subjectId: 'inv_test',
  subjectKind: 'model_invocation' as const,
  state: 'confirmed' as const,
  priceVersion: 'seed-v1',
  estimatedCny: amount('5.000000'),
  calculatedCny: amount('3.250000'),
  chargedCny: amount('3.100000'),
}

async function reconcileCny(patch: Record<string, unknown>, rawUnknown = false) {
  const { state, service } = fakeStore()
  Object.assign(state.reservations[0]!, {
    feeCurrency: 'CNY',
    metadata: { modelPriceVersion: 'seed-v1' },
    multiplierNumerator: 1,
    multiplierDenominator: 1,
  })
  const readDetail = Object.assign(
    async () =>
      rawUnknown
        ? {
            ...settledDetail,
            totals: [
              { unit: 'provider_fee_micros' as const, measured: null, estimated: null, unknownCount: 1 },
            ],
          }
        : settledDetail,
    { readCost: async () => ({ ...bill, ...patch }) },
  )
  await service.finish(
    handle,
    { usageId: 'usage_test', modelInvocationId: 'inv_test', executionId: 'exec_test' },
    readDetail,
    true,
  )
  return state
}

it('MP-COST 已有用量但没有同一原单实扣凭据时保留人民币预留', async () => {
  for (const patch of [
    { state: 'pending', chargedCny: null },
    { state: 'conflict', chargedCny: null },
    { subjectId: 'inv_other' },
    { usageId: 'usage_other' },
    { priceVersion: 'seed-v2' },
    { chargedCny: amount('999999999999.999999') },
  ]) {
    const result = await reconcileCny(patch)
    expect(result.settles).toHaveLength(0)
    expect(result.releases).toHaveLength(0)
    expect(result.reviews).toHaveLength(1)
  }
})

it('MP-COST 按确认实扣结算，不拿实测或计算替代，非金额单位保持原值', async () => {
  const confirmed = await reconcileCny({})
  expect(confirmed.settles).toMatchObject([{ measured: { provider_fee_micros: 3100000, compute_ms: 17 } }])
  const zero = await reconcileCny({ chargedCny: amount('0.000000') }, true)
  expect(zero.settles).toMatchObject([{ measured: { provider_fee_micros: 0 } }])
})
