import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { ModelGatewayClient } from '../src/model-gateway.client.ts'
import { SpeechGatewayClient } from '../src/speech-gateway.client.ts'

const platform = { baseUrl: 'https://usage.invalid', timeoutMs: 1000 }
const caller = { ownerNamespace: 'other-space', actorId: 'member' }
const identity = {
  privateKey: generateKeyPairSync('ed25519').privateKey,
  keyId: 'fixture',
  issuer: 'fixture',
  audience: 'fixture',
  clientId: 'fixture',
  environment: 'test',
  tenantId: 'fixture',
  ownerNamespace: caller.ownerNamespace,
  scope: 'platform.probe',
  ttlSeconds: 30,
}
const model = new ModelGatewayClient(platform, identity)
const speech = new SpeechGatewayClient(platform, identity)

afterEach(() => {
  vi.unstubAllGlobals()
})

function rejectWith(status: number, code: string) {
  vi.stubGlobal('fetch', async () => Response.json({ code, retryable: false }, { status }))
}

it.each([
  [404, 'NOT_FOUND', 404, 'USAGE_NOT_FOUND'],
  [404, 'USAGE_NOT_FOUND', 404, 'USAGE_NOT_FOUND'],
  [403, 'USAGE_ACCESS_DENIED', 403, 'USAGE_ACCESS_DENIED'],
  [404, 'UNEXPECTED', 502, 'PLATFORM_REQUEST_FAILED'],
] as const)('模型与语音查询用量时统一处理 %i %s', async (http, problem, status, code) => {
  rejectWith(http, problem)
  for (const client of [model, speech]) {
    for (const read of ['getUsage', 'getUsageDetail'] as const) {
      await expect(client[read](caller, 'usage-1', randomUUID())).rejects.toMatchObject({ status, code })
    }
  }
})

it('普通 404 不能证明模型或语音原单不存在', async () => {
  rejectWith(404, 'NOT_FOUND')
  const unknown = { status: 502, code: 'PLATFORM_REQUEST_FAILED' }
  await expect(model.lookupInvocation(caller, 'original-key', randomUUID())).rejects.toMatchObject(unknown)
  await expect(speech.getTranscription(caller, 'original-id', randomUUID())).rejects.toMatchObject(unknown)
})

const money = (amount: string) => ({ currency: 'CNY', amount })
const cost = {
  usageId: 'usage-1',
  subjectKind: 'model_invocation',
  subjectId: 'inv-1',
  state: 'confirmed',
  estimatedCny: money('5.000000'),
  calculatedCny: money('3.250000'),
  chargedCny: money('3.100000'),
  priceVersion: 'seed-v1',
}

it('MP-COST 计算、预估与实扣各自保留，未知与实扣零有区别', async () => {
  for (const expected of [
    cost,
    { ...cost, state: 'pending', chargedCny: null },
    { ...cost, chargedCny: money('0.000000') },
  ]) {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      expect(String(url)).toBe('https://usage.invalid/v1/usage/usage-1/cost')
      const headers = new Headers(init.headers)
      expect(headers.get('x-actor-id')).toBe(caller.actorId)
      expect(headers.get('x-namespace')).toBe(caller.ownerNamespace)
      return Response.json(expected)
    })
    expect(await model.getUsageCost(caller, cost.usageId, randomUUID())).toEqual(expected)
  }
})

it('MP-COST 错账、未确认实扣、漏字段、浮点和跨币种均拒绝', async () => {
  for (const patch of [
    { usageId: 'usage-2' },
    { subjectKind: 'media_execution' },
    { subjectId: '' },
    { state: 'pending' },
    { state: 'conflict' },
    { state: 'settled' },
    { priceVersion: '' },
    { chargedCny: null },
    { estimatedCny: undefined },
    { calculatedCny: money('1.0000001') },
    { chargedCny: money('1e-1') },
    { chargedCny: money('-1.000000') },
    { chargedCny: { currency: 'USD', amount: '3.100000' } },
    { chargedCny: { currency: 'CNY', amount: 3.1 } },
  ]) {
    vi.stubGlobal('fetch', async () => Response.json({ ...cost, ...patch }))
    await expect(model.getUsageCost(caller, cost.usageId, randomUUID())).rejects.toMatchObject({
      status: 502,
      code: 'PLATFORM_RESPONSE_INVALID',
    })
  }
})

it.each([
  { path: '/v1/models/cost/quote', version: '0.8.0', mismatch: '0.9.0', client: model },
  {
    path: '/v1/models/v0.9/cost/quote',
    version: '0.9.0',
    mismatch: '0.8.0',
    client: new ModelGatewayClient({ ...platform, mp005Version: '0.9.0' }, identity),
  },
])(
  'MP-COST 同一输入只读核价并锁定版本，拒绝错请求或缺价 $version',
  async ({ path, version, mismatch, client }) => {
    const request = {
      purpose: 'media.generate',
      profileKey: 'seedance-cost',
      idempotencyKey: 'order-1',
      parameters: { durationSec: 5 },
      input: { generation: { kind: 'video', resolution: '720p' } },
    }
    const traceId = randomUUID()
    const quote = { priceVersion: 'seed-v1', estimatedCny: money('5.000000') }
    let response: Record<string, unknown> = {}
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      expect(String(url)).toBe(platform.baseUrl + path)
      if (typeof init.body !== 'string') throw new Error('缺少报价请求正文')
      const body: unknown = JSON.parse(init.body)
      expect(body).toMatchObject({
        ...request,
        contractVersion: '0.8.0',
        context: { traceId, actorId: caller.actorId },
      })
      return Response.json({ contractVersion: version, traceId, quote, ...response })
    })
    expect(await client.quoteCost(caller, request, traceId)).toEqual(quote)
    for (const invalid of [
      { traceId: randomUUID() },
      { contractVersion: mismatch },
      { contractVersion: '0.0.0' },
      { quote: { ...quote, estimatedCny: null } },
      { quote: { ...quote, priceVersion: '' } },
    ]) {
      response = invalid
      await expect(client.quoteCost(caller, request, traceId)).rejects.toMatchObject({
        status: 502,
        code: 'PLATFORM_RESPONSE_INVALID',
      })
    }
  },
)
