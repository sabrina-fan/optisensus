import { expect, it } from 'vitest'
import { AccessError } from '../src/access-policy.ts'
import { IdentityService } from '../src/identity.service.ts'
import { PlatformGatewayService } from '../src/platform-gateway.service.ts'
import { context, fakeStore, invocationOf, settledDetail } from './support/budgeted-call-failure-fixtures.mts'

const call = {
  scope: context.scope,
  userId: context.userId,
  operation: 'text.generate',
  idempotencyKey: 'recover-bound',
}
const receipt = {
  ...invocationOf('succeeded', 'usage_test'),
  purpose: call.operation,
  modelId: 'synthetic-chat',
}
function pending(hasUsage = true) {
  return fakeStore({
    reservations: [
      {
        ...context.scope,
        userId: call.userId,
        model: receipt.modelId,
        metadata: { modelInvocationId: 'inv_test' },
        status: 'reserved',
        usageId: hasUsage ? 'usage_test' : null,
        executionId: hasUsage ? 'exec_test' : null,
        unit: 'compute_ms',
      },
    ],
  })
}

it('原单已持久化引用但未结算时，恢复必须补记实际用量', async () => {
  const { service, state } = pending()
  await service.recoverModelInvocation(
    call,
    async () => receipt,
    async () => settledDetail,
  )
  expect(state.settles.map((s) => s.measured.compute_ms)).toEqual([17])
  expect(state.releases).toHaveLength(0)
})

for (const change of [
  { modelId: 'other' },
  { usageId: 'other' },
  { invocationId: 'other' },
  { purpose: 'media.generate' },
]) {
  it('恢复拒绝不一致的回执 ' + JSON.stringify(change), async () => {
    const { service, state } = pending()
    await expect(
      service.recoverModelInvocation(
        call,
        async () => ({ ...receipt, ...change }),
        async () => settledDetail,
      ),
    ).rejects.toMatchObject({ code: 'LEDGER_IDEMPOTENCY_CONFLICT' })
    expect(state.settles).toHaveLength(0)
    expect(state.releases).toHaveLength(0)
  })
}

it('只有持久化调用号时，查单 404 不得解释为可重新提交', async () => {
  const { service, state } = pending(false)
  const missing = new AccessError('MODEL_INVOCATION_NOT_FOUND', '合成查无原单', 404, 'missing')
  await expect(
    service.recoverModelInvocation(
      call,
      async () => {
        throw missing
      },
      async () => settledDetail,
    ),
  ).rejects.toBe(missing)
  expect(state.releases).toHaveLength(0)
  expect(state.settles).toHaveLength(0)
})

it('托管网关拒绝借用原发起人的身份重放', async () => {
  const { service, state } = pending()
  const gateway = new PlatformGatewayService(new IdentityService(), service).forModel(call.scope, call.userId)
  await expect(
    gateway.submitInvocation(
      { ...context.caller, actorId: 'other' },
      {
        purpose: call.operation,
        profileKey: 'budget-chat',
        idempotencyKey: call.idempotencyKey,
        parameters: {},
        input: {},
      },
      'synthetic-trace',
    ),
  ).rejects.toMatchObject({ status: 403, code: 'MODEL_ACCESS_DENIED' })
  expect(state.releases).toHaveLength(0)
  expect(state.settles).toHaveLength(0)
})

it('旧预留只有原单引用时允许对账，不足以证明提交参数未改', async () => {
  const { service } = pending()
  const replay = await service.pendingModelReplay({
    ...call,
    taskKind: 'model_invocation',
    resolveModel: async () => receipt.modelId,
  })
  expect(replay).toBeNull()
})
