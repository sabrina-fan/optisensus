import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseGenerationBody } from '../src/mp-005-contract.ts'
import { parseGenerationConfigView } from '../src/mp-005-generation-view.ts'
const { preflightGeneration } = (await import(
  new URL('../dist/mp-005-generation-preflight.js', import.meta.url).href
)) as typeof import('../src/mp-005-generation-preflight.ts')
import type { ModelCapabilityView } from '../src/mp-005-views.ts'

const sourceDraft = { invocationId: 'inv-original', platformVersionId: 'pv-480' }
const expectedModel = { modelId: 'test-clip', configVersion: 3 }
const body = {
  purpose: 'video.generate',
  profileKey: 'authorized',
  idempotencyKey: 'promote-1',
  parameters: {},
  kind: 'video',
  resolution: '1080p',
  expectedModel,
  sourceDraft,
}
const base = {
  kinds: ['video'],
  aspectRatios: [],
  resolutions: ['480p', '1080p'],
  maxCount: 1,
  referenceRoles: [],
  maxReferences: 0,
  workflows: [],
}
test('IC-VIDEO-DRAFT 仅明确发布且锁定同一版本的档案可以提交原稿转正', () => {
  const parsed = parseGenerationBody(body)
  assert.ok(parsed)
  assert.deepEqual(parsed, { ...body, references: [] })
  const generation = parseGenerationConfigView(
    { ...base, videoControls: { draftPromotion: { resolutions: ['1080p'] } } },
    'video-test',
  )
  assert.ok(generation)
  const profile: ModelCapabilityView = {
    ...expectedModel,
    purpose: body.purpose,
    profileKey: body.profileKey,
    provider: 'video-test',
    displayName: '离线专测',
    generation,
    capabilities: ['generation.video'],
    parameters: { prompt: { type: 'string', required: true } },
    rateLimit: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
    available: true,
    unavailableReason: null,
  }
  const accepted = preflightGeneration(profile, parsed, [])
  assert.ok(accepted.ok)
  assert.deepEqual(accepted.plan.parameters, {})
  assert.equal(preflightGeneration({ ...profile, configVersion: 4 }, parsed, []).ok, false)
  assert.equal(
    preflightGeneration(
      { ...profile, authorization: { state: 'revoked', authorized: false, expiresAt: null } },
      parsed,
      [],
    ).ok,
    false,
  )
  assert.equal(
    preflightGeneration({ ...profile, generation: base as typeof generation }, parsed, []).ok,
    false,
  )
})
test('IC-VIDEO-DRAFT 不得夹带参数、换规格、脱离原调用或混入普通参考', () => {
  for (const patch of [
    { parameters: { prompt: '修改' } },
    { parameters: { durationSec: 6 } },
    { sourceDraft: { invocationId: 'inv-original' } },
    { sourceDraft: { ...sourceDraft, expiresAt: '2099-01-01T00:00:00Z' } },
    { resolution: '720p' },
    { expectedModel: undefined },
    { count: 2 },
    { kind: 'image' },
    { references: [{ role: 'reference', assetId: 'other', versionId: 'other' }] },
  ]) {
    assert.equal(parseGenerationBody({ ...body, ...patch }), undefined)
  }
})

test('MP-005 0.8 可回读原单但禁止新增字段，0.9 明确发布，未知响应版拒绝', async () => {
  const { parseEnvelope } = (await import(
    new URL('../dist/mp-005-views.js', import.meta.url).href
  )) as typeof import('../src/mp-005-views.ts')
  const envelope = { traceId: 'test', contractVersion: '0.8.0' }
  assert.ok(parseEnvelope(envelope))
  assert.equal(parseEnvelope({ ...envelope, contractVersion: '1.0.0' }), undefined)
  const profiles = [{ generation: { videoControls: { draftPromotion: { resolutions: ['1080p'] } } } }]
  assert.equal(parseEnvelope({ ...envelope, profiles }), undefined)
  assert.equal(parseEnvelope({ ...envelope, invocation: { output: { draftPromotion: {} } } }), undefined)
  assert.ok(parseEnvelope({ ...envelope, profiles, contractVersion: '0.9.0' }))
})

test('MP-005 同一 SSE 只接受一个已知版本，目录与原键按实际响应版读取', async () => {
  const { readPlatformModelStream } = (await import(
    new URL('../dist/mp-005-stream.js', import.meta.url).href
  )) as typeof import('../src/mp-005-stream.ts')
  const { parseCapabilitiesResponse, parseInvocationResponse } = (await import(
    new URL('../dist/mp-005-views.js', import.meta.url).href
  )) as typeof import('../src/mp-005-views.ts')
  async function chunks(...versions: string[]) {
    const frames = versions.map(
      (contractVersion, index) =>
        'event: chunk\ndata: ' +
        JSON.stringify({ contractVersion, index, traceId: 'test', delta: 'ok', invocationId: 'inv' }) +
        '\n\n',
    )
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(frames.join('')))
        c.close()
      },
    })
    const items = []
    for await (const item of readPlatformModelStream(stream)) items.push(item)
    return items
  }
  const now = new Date().toISOString()
  const invocation = {
    invocationId: 'inv',
    profileKey: 'p',
    purpose: 'video.generate',
    modelId: 'm',
    provider: 'video-test',
    configVersion: 1,
    credentialAlias: 'alias',
    status: 'succeeded',
    usageId: null,
    parameters: {},
    inputDigest: '1'.repeat(64),
    providerRequestId: null,
    cancelRequested: false,
    output: null,
    error: null,
    usage: null,
    stream: null,
    createdAt: now,
    updatedAt: now,
    completedAt: now,
  }
  for (const contractVersion of ['0.8.0', '0.9.0']) {
    const envelope = { contractVersion, traceId: 'test', profiles: [], invocation }
    assert.deepEqual(parseCapabilitiesResponse(envelope), [])
    assert.equal(parseInvocationResponse(envelope)?.invocationId, 'inv')
    assert.equal((await chunks(contractVersion)).length, 1)
  }
  await assert.rejects(chunks('0.8.0', '0.9.0'))
  await assert.rejects(chunks('0.10.0'))
})

test('MP-005 普通报价仍发旧版，高级请求拒绝旧中台回执，不降级重试', async (t) => {
  const { generateKeyPairSync } = await import('node:crypto')
  const { ModelGatewayClient } = (await import(
    new URL('../dist/model-gateway.client.js', import.meta.url).href
  )) as typeof import('../src/model-gateway.client.ts')
  const caller = { ownerNamespace: 'test', actorId: 'actor' }
  const client = new ModelGatewayClient(
    { baseUrl: 'https://offline.invalid', timeoutMs: 1000 },
    {
      privateKey: generateKeyPairSync('ed25519').privateKey,
      keyId: 'test',
      issuer: 'test',
      audience: 'test',
      clientId: 'test',
      environment: 'test',
      tenantId: 'test',
      ownerNamespace: 'test',
      scope: 'platform.probe',
      ttlSeconds: 30,
    },
  )
  const sent: string[] = []
  let contractVersion = '0.8.0'
  const quote = { estimatedCny: { currency: 'CNY', amount: '1.000000' }, priceVersion: 'test' }
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    assert.equal(typeof init.body, 'string')
    const data = JSON.parse(init.body as string) as { contractVersion: string; context: { traceId: string } }
    sent.push(data.contractVersion)
    return Response.json({ contractVersion, traceId: data.context.traceId, quote })
  })
  const request = {
    purpose: body.purpose,
    profileKey: body.profileKey,
    idempotencyKey: 'test',
    parameters: {},
    expectedModel,
    input: { generation: { kind: 'video' } },
  }
  const advanced = { ...request, input: { generation: { kind: 'video', sourceDraft, resolution: '1080p' } } }
  const get = (input: typeof request) => client.quoteCost(caller, input, 'trace')
  assert.deepEqual(await get(request), quote)
  await assert.rejects(get(advanced), { code: 'PLATFORM_RESPONSE_INVALID' })
  contractVersion = '0.9.0'
  assert.deepEqual(await get(request), quote)
  assert.deepEqual(await get(advanced), quote)
  contractVersion = '1.0.0'
  await assert.rejects(get(request), { code: 'PLATFORM_RESPONSE_INVALID' })
  assert.deepEqual(sent, ['0.8.0', '0.9.0', '0.8.0', '0.9.0', '0.8.0'])
})

test('通用入口禁止以工作区 input 或直接 parameters 携带未映射的视频控制', async () => {
  const { parseInvocationBody } = await import('../src/mp-005-contract.ts')
  const { purpose, profileKey, idempotencyKey } = body
  for (const field of [
    'sourceDraft',
    'shots',
    'elements',
    'multiShot',
    'videoMultiPrompt',
    'videoElementList',
  ]) {
    const patch = { [field]: true }
    assert.equal(
      parseInvocationBody({ purpose, profileKey, idempotencyKey, parameters: {}, input: patch }),
      undefined,
    )
    assert.equal(
      parseInvocationBody({ purpose, profileKey, idempotencyKey, parameters: patch, input: {} }),
      undefined,
    )
    assert.equal(
      parseGenerationBody({ purpose, profileKey, idempotencyKey, parameters: patch, kind: 'video' }),
      undefined,
    )
  }
})
