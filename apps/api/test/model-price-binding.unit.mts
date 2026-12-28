import { expect, it } from 'vitest'
import { AccessError } from '../src/access-policy.ts'
import { ModelGatewayClient } from '../src/model-gateway.client.ts'
import { prepareBudgetedStream, runBudgetedModelCall } from '../src/model-gateway-budget.ts'
import { context, fakeStore } from './support/budgeted-call-failure-fixtures.mts'

const input = {
  purpose: 'text.generate',
  profileKey: 'budget-chat',
  idempotencyKey: 'order',
  input: {},
  parameters: {},
}
const trace = 'synthetic-trace'

function scenario(amount: string, metadata: Record<string, unknown> | null = null) {
  const { service, state } = fakeStore()
  Object.assign(state.reservations[0]!, {
    feeCurrency: 'CNY',
    multiplierNumerator: 1,
    multiplierDenominator: 1,
    metadata,
  })
  const client = new ModelGatewayClient({ baseUrl: 'http://127.0.0.1', timeoutMs: 100 }, undefined)
  const sent: unknown[] = []
  client.quoteCost = async () => ({ estimatedCny: { currency: 'CNY', amount }, priceVersion: 'v2' })
  client.submitInvocation = async (_caller, body) => {
    sent.push(body)
    throw new AccessError('MODEL_ACCESS_DENIED', 'denied', 403, 'denied')
  }
  service.bindModelRequest = async () => {}
  const submit = () =>
    runBudgetedModelCall({
      ...input,
      budgeted: service,
      context,
      trace,
      openClient: () => client,
      execute: (gateway) => gateway.submitInvocation(context.caller, input, trace),
    })
  const stream = () => prepareBudgetedStream(service, client, context, input, trace)
  return { sent, state, submit, stream }
}

it('MP-COST 人民币报价不同于本次预留时，普通和流式提交均拒绝并释放', async () => {
  for (const entry of ['submit', 'stream'] as const) {
    const test = scenario('0.000101')
    await expect(test[entry]()).rejects.toMatchObject({ code: 'PRICE_CHANGED', status: 409 })
    expect(test.sent).toEqual([])
    expect(test.state.releases).toHaveLength(1)
  }
})

it('MP-COST 发送核价版本，原单重放即使调价也只用原版本', async () => {
  for (const [metadata, version] of [
    [null, 'v2'],
    [{ modelPriceVersion: 'v1', modelRequestDigest: 'saved' }, 'v1'],
  ] as const) {
    const test = scenario(metadata ? '0.400000' : '0.000100', metadata)
    await expect(test.submit()).rejects.toMatchObject({ code: 'MODEL_ACCESS_DENIED' })
    expect(test.sent).toEqual([{ ...input, expectedPriceVersion: version }])
  }
})

it('MP-COST 旧单已绑定但没有可核价格时不按新价重发', async () => {
  const test = scenario('0.000100', { modelRequestDigest: 'legacy' })
  await expect(test.submit()).rejects.toMatchObject({ code: 'MODEL_PRICE_UNVERIFIED' })
  expect(test.sent).toEqual([])
  expect(test.state.releases).toEqual([])
})
