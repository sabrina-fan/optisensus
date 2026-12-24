import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import {
  assertNoInternalLeak,
  assertServiceClaims,
  capabilitiesOf,
  type ProfileView,
} from './support/mp-005-test-support.mts'

let harness: ModelHarness
let sc: ModelScenario
let ns: string

function seedCapabilityProfiles(): void {
  harness.simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'chat-basic',
    displayName: '基础对话',
    modelId: 'vendor-a-sync-v1',
    provider: 'http',
    credentialAlias: 'vendor-a',
    capabilities: ['text.generate'],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 100 },
      temperature: { type: 'number', min: 0, max: 2, default: 0.2 },
      mode: { type: 'enum', enum: ['fast', 'accurate'], default: 'fast' },
    },
    rateLimit: { maxRequests: 5, windowMs: 60000 },
  })
  harness.simulator.seedProfile(ns, {
    purpose: 'image.generate',
    profileKey: 'paint-basic',
    displayName: '基础绘图',
    modelId: 'vendor-a-image-v1',
    provider: 'http',
    credentialAlias: 'vendor-a-image',
    capabilities: ['image.generate'],
  })
}

function expectedChatBasic(): ProfileView {
  return {
    profileKey: 'chat-basic',
    purpose: 'text.generate',
    displayName: '基础对话',
    provider: 'http',
    modelId: 'vendor-a-sync-v1',
    capabilities: ['text.generate'],
    configVersion: 1,
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 100 },
      temperature: { type: 'number', required: false, default: 0.2, min: 0, max: 2 },
      mode: {
        type: 'enum',
        required: false,
        default: 'fast',
        enum: ['fast', 'accurate'],
      },
    },
    rateLimit: { maxRequests: 5, windowMs: 60000 },
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
  }
}

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  seedCapabilityProfiles()
})

after(async () => {
  await harness.close()
})

test('MP-005 按用途查询能力显示版本、授权和参数，响应剥离密钥与额外字段', async () => {
  harness.simulator.setCapabilityExtra({
    credentialAlias: 'vendor-a',
    secret: 'synthetic-secret-leak',
    ownerNamespace: ns,
    internal: { note: 'hidden' },
  })
  const requestsBefore = harness.simulator.requests.length
  const traceHeader = 'trace-models-cap-01'
  const filtered = await harness.api(sc, '/capabilities?purpose=text.generate', {
    headers: { 'x-trace-id': traceHeader },
  })
  assert.deepEqual(capabilitiesOf(filtered), [expectedChatBasic()])
  assert.equal(filtered.headers.get('x-trace-id'), traceHeader)
  assert.ok(!filtered.text.includes('synthetic-secret-leak'))
  assert.ok(!filtered.text.includes('credentialAlias'))
  assert.ok(!filtered.text.includes(ns))
  assertNoInternalLeak(filtered, ns)
  const record = harness.simulator.requests[requestsBefore]
  assert.ok(record)
  assert.equal(record.method, 'GET')
  assert.equal(record.path, '/v1/models/capabilities')
  assert.equal(record.search, '?purpose=text.generate')
  assert.equal(record.traceHeader, traceHeader)
  assertServiceClaims(record, ns, sc.group.account.userId, 'platform.probe model.read')
  harness.simulator.setCapabilityExtra(undefined)
})

test('MP-005 能力按用途过滤，追踪号超长或缺失时按契约规范化', async () => {
  const all = capabilitiesOf(await harness.api(sc, '/capabilities'))
  assert.deepEqual(
    all.map((item) => item.profileKey),
    ['chat-basic', 'paint-basic'],
  )
  const images = capabilitiesOf(await harness.api(sc, '/capabilities?purpose=image.generate'))
  assert.deepEqual(
    images.map((item) => item.profileKey),
    ['paint-basic'],
  )
  assert.equal(images[0]?.rateLimit, null)
  assert.deepEqual(capabilitiesOf(await harness.api(sc, '/capabilities?purpose=audio.tts')), [])

  const longTrace = `trace-${'a'.repeat(80)}`
  const longResponse = await harness.api(sc, '/capabilities', {
    headers: { 'x-trace-id': longTrace },
  })
  capabilitiesOf(longResponse)
  assert.equal(longResponse.headers.get('x-trace-id'), longTrace)
  const longRecord = harness.simulator.requests.at(-1)
  assert.notEqual(longRecord?.traceHeader, longTrace)
  assert.match(longRecord?.traceHeader ?? '', /^[A-Za-z0-9._:-]{1,64}$/u)
  assert.match(longRecord?.traceHeader ?? '', /^[0-9a-f-]{36}$/u)

  const generated = await harness.api(sc, '/capabilities')
  capabilitiesOf(generated)
  const generatedTrace = generated.headers.get('x-trace-id')
  assert.ok(generatedTrace)
  assert.match(generatedTrace, /^[A-Za-z0-9._:-]{8,127}$/u)
  assert.equal(harness.simulator.requests.at(-1)?.traceHeader, generatedTrace)
})
