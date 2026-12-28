import SwaggerParser from '@apidevtools/swagger-parser'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { ajv, compileBody, compileNamed, doc, file, invocationExample } from './contract-fixture.mts'

test('OpenAPI 文档结构合法', async () => {
  await SwaggerParser.validate(file, { resolve: { external: false } })
})

test('消费端契约与固定的版本和文件摘要一致', () => {
  expect(JSON.parse(readFileSync('contracts/mp-005/pin.json', 'utf8'))).toEqual({
    version: doc.info.version,
    sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  })
})

function hasMediaTool(value: object): boolean {
  return 'input' in value && !!value.input && typeof value.input === 'object' && 'mediaTool' in value.input
}

for (const [path, methods] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    test(`${method.toUpperCase()} ${path} 的所有请求与响应样例符合契约`, () => {
      const bodies = Object.values(op.responses)
      if (op.requestBody) bodies.push(op.requestBody)
      for (const body of bodies) {
        const media = body.content['application/json']
        if (media === undefined) continue
        const { schema, examples } = media
        const validate = compileBody(schema)
        expect(Object.keys(examples).length).toBeGreaterThan(0)
        for (const example of Object.values(examples)) {
          expect(validate(example.value), ajv.errorsText(validate.errors)).toBe(true)
          if ('contractVersion' in example.value) {
            expect(example.value.contractVersion).toBe('0.8.0')
            const accepts = (contractVersion: string) => validate({ ...example.value, contractVersion })
            const mediaTool = hasMediaTool(example.value)
            expect(accepts('0.7.0')).toBe(body === op.requestBody && !mediaTool)
            expect(accepts('0.6.0')).toBe(
              body === op.requestBody && !mediaTool && !('expectedModel' in example.value),
            )
            expect(accepts('0.5.0')).toBe(false)
            expect(accepts('99.0.0')).toBe(false)
          }
        }
      }
    })
  }
}

const request = compileNamed('InvocationRequest')
const submit = doc.paths['/v1/models/invocations']!.post!
const body = submit.requestBody!.content['application/json'].examples.submit!.value as Record<string, unknown>
const context = body.context as Record<string, unknown>

test.each(['0.6.0', '0.7.0', '0.8.0'])('%s 调用可携带报价版本，保留模型版本限制', (contractVersion) => {
  const base = { ...body, contractVersion }
  expect(request(base)).toBe(true)
  for (const expectedPriceVersion of ['v', '报价 v2', 'a'.repeat(128), 'a\nb', '😀'.repeat(64)]) {
    expect(request({ ...base, expectedPriceVersion }), expectedPriceVersion).toBe(true)
  }
  for (const expectedPriceVersion of [
    '',
    ' ',
    ' v',
    'v\n',
    '\u00a0v',
    'v\ufeff',
    'a\0b',
    'a'.repeat(129),
    '😀'.repeat(64) + 'a',
    1,
    null,
  ]) {
    expect(request({ ...base, expectedPriceVersion }), JSON.stringify(expectedPriceVersion)).toBe(false)
  }
  const expectedModel = { modelId: 'model', configVersion: 1 }
  expect(request({ ...base, expectedPriceVersion: 'v', expectedModel })).toBe(contractVersion !== '0.6.0')
})

test('报价版本按 UTF-16 码元限制长度，覆盖每种补充平面字符数量', () => {
  for (let count = 1; count <= 64; count++) {
    const version = 'v'.repeat(128 - count * 2) + '😀'.repeat(count)
    expect(request({ ...body, expectedPriceVersion: version })).toBe(true)
    expect(request({ ...body, expectedPriceVersion: version + 'v' })).toBe(false)
  }
})

test('调用请求拒绝缺失输入、非法标识、篡改身份或夹带凭据', () => {
  expect(request(body)).toBe(true)
  for (const missing of [
    'contractVersion',
    'context',
    'purpose',
    'profileKey',
    'idempotencyKey',
    'parameters',
    'input',
  ]) {
    const copy = { ...body }
    delete copy[missing]
    expect(request(copy), missing).toBe(false)
  }
  for (const extra of [
    { actorId: 'spoofed-actor' },
    { namespace: 'spoofed-namespace' },
    { credentialAlias: 'vendor-primary' },
    { secret: 'synthetic-secret-value' },
  ]) {
    expect(request({ ...body, ...extra })).toBe(false)
  }
  for (const purpose of ['', '1chat', 'text chat', 'a'.repeat(66), 7]) {
    expect(request({ ...body, purpose }), String(purpose)).toBe(false)
  }
  for (const field of ['profileKey', 'idempotencyKey']) {
    for (const value of ['', 'bad key', 'a'.repeat(129), 9]) {
      expect(request({ ...body, [field]: value }), field).toBe(false)
    }
  }
  for (const field of ['parameters', 'input']) {
    expect(request({ ...body, [field]: [] })).toBe(false)
    expect(request({ ...body, [field]: null })).toBe(false)
  }
  expect(request({ ...body, parameters: { nested: { values: [1, true, null, 'x'] } } })).toBe(true)
  expect(request({ ...body, parameters: { bad: undefined } })).toBe(false)
})

test('调用上下文必须完整且拒绝未知字段', () => {
  const contextSchema = compileNamed('Context')
  expect(contextSchema(context)).toBe(true)
  for (const key of ['clientId', 'environment', 'tenantId', 'namespace', 'actorId', 'traceId']) {
    const copy = { ...context }
    delete copy[key]
    expect(contextSchema(copy), key).toBe(false)
  }
  expect(contextSchema({ ...context, environment: '' })).toBe(false)
  expect(contextSchema({ ...context, traceId: 'bad trace' })).toBe(false)
  expect(contextSchema({ ...context, role: 'owner' })).toBe(false)
})

const capabilityExample = doc.paths['/v1/models/capabilities']!.get!.responses['200']!.content[
  'application/json'
].examples.capabilities!.value as { profiles: Record<string, unknown>[] }
const capabilitySchema = compileNamed('Capability')

test('能力项限定停用原因、授权状态与参数边界', () => {
  const profile = capabilityExample.profiles[0]!
  expect(capabilitySchema(profile)).toBe(true)
  for (const unavailableReason of [
    'MODEL_PROFILE_DISABLED',
    'MODEL_AUTHORIZATION_REVOKED',
    'MODEL_AUTHORIZATION_EXPIRED',
    null,
  ]) {
    expect(capabilitySchema({ ...profile, available: unavailableReason === null, unavailableReason })).toBe(
      true,
    )
  }
  expect(capabilitySchema({ ...profile, unavailableReason: 'MODEL_RATE_LIMITED' })).toBe(false)
  expect(
    capabilitySchema({
      ...profile,
      authorization: { ...(profile.authorization as object), state: 'expired' },
    }),
  ).toBe(false)
  expect(capabilitySchema({ ...profile, configVersion: 0 })).toBe(false)
  expect(capabilitySchema({ ...profile, rateLimit: { maxRequests: 0, windowMs: 1000 } })).toBe(false)
  expect(capabilitySchema({ ...profile, secret: 'synthetic-secret' })).toBe(false)
  expect(capabilitySchema({ ...profile, providerOptions: { endpoint: 'http://127.0.0.1:9' } })).toBe(false)
})

const invocationSchema = compileNamed('InvocationView')

test('调用记录状态、错误与用量遵守固定形状', () => {
  const invocation = invocationExample.invocation
  expect(invocationSchema(invocation)).toBe(true)
  for (const status of ['pending', 'running', 'succeeded', 'failed', 'cancelled', 'unknown', 'interrupted'])
    expect(invocationSchema({ ...invocation, status })).toBe(true)
  expect(invocationSchema({ ...invocation, status: 'retrying' })).toBe(false)
  expect(invocationSchema({ ...invocation, stream: { complete: true, chunkCount: 2 } })).toBe(true)
  expect(invocationSchema({ ...invocation, stream: { complete: false, chunkCount: 1 } })).toBe(true)
  expect(invocationSchema({ ...invocation, stream: { complete: true, chunkCount: -1 } })).toBe(false)
  expect(invocationSchema({ ...invocation, stream: { complete: true } })).toBe(false)
  expect(invocationSchema({ ...invocation, providerRequestId: null })).toBe(true)
  expect(
    invocationSchema({ ...invocation, error: { code: 'UPSTREAM_RESULT_UNKNOWN', retryable: false } }),
  ).toBe(true)
  expect(invocationSchema({ ...invocation, error: { code: 'X', retryable: false, message: 'x' } })).toBe(
    false,
  )
  expect(
    invocationSchema({ ...invocation, usage: { ...(invocation.usage as object), totalTokens: -1 } }),
  ).toBe(false)
  expect(invocationSchema({ ...invocation, inputDigest: 'A'.repeat(64) })).toBe(false)
  expect(invocationSchema({ ...invocation, output: { nested: [1, { text: 'ok' }, null] } })).toBe(true)
  expect(invocationSchema({ ...invocation, output: { bad: undefined } })).toBe(false)
  expect(invocationSchema({ ...invocation, credentialSecret: 'synthetic-secret' })).toBe(false)
})

const streamPath = doc.paths['/v1/models/invocations/stream']!.post!
const streamStateSchema = compileNamed('StreamState')
const chunkEventSchema = compileNamed('StreamChunkEvent')
const completedEventSchema = compileNamed('StreamCompletedEvent')
const errorEventSchema = compileNamed('StreamErrorEvent')

test('流式调用契约固定 SSE 事件形状并拒绝缺失版本与畸形分块', () => {
  expect(Object.keys(streamPath.responses['200']!.content)).toEqual(['text/event-stream'])
  expect(Object.keys(streamPath.responses.default!.content)).toEqual(['application/json'])
  expect(streamStateSchema({ complete: true, chunkCount: 2 })).toBe(true)
  expect(streamStateSchema({ complete: false, chunkCount: 0 })).toBe(true)
  expect(streamStateSchema({ complete: true })).toBe(false)
  expect(streamStateSchema({ complete: true, chunkCount: -1 })).toBe(false)
  expect(streamStateSchema({ complete: true, chunkCount: 1, extra: true })).toBe(false)

  const chunk = {
    contractVersion: '0.8.0',
    traceId: 'trace-stream-01',
    invocationId: 'inv-1',
    index: 0,
    delta: '合成',
  }
  expect(chunkEventSchema(chunk)).toBe(true)
  expect(chunkEventSchema({ ...chunk, delta: '' })).toBe(false)
  expect(chunkEventSchema({ ...chunk, index: -1 })).toBe(false)
  expect(chunkEventSchema({ ...chunk, contractVersion: '0.1.0' })).toBe(false)
  expect(chunkEventSchema({ ...chunk, extra: true })).toBe(false)

  const completed = {
    contractVersion: '0.8.0',
    traceId: 'trace-stream-01',
    replayed: false,
    invocation: { ...invocationExample.invocation, stream: { complete: true, chunkCount: 2 } },
  }
  expect(completedEventSchema(completed)).toBe(true)
  expect(completedEventSchema({ ...completed, replayed: 'no' })).toBe(false)
  const missingStream = { ...invocationExample.invocation }
  delete missingStream.stream
  expect(completedEventSchema({ ...completed, invocation: missingStream })).toBe(false)

  const failure = {
    contractVersion: '0.8.0',
    traceId: 'trace-stream-01',
    code: 'MODEL_STREAM_INTERRUPTED',
    message: 'MODEL_STREAM_INTERRUPTED',
    retryable: false,
  }
  expect(errorEventSchema(failure)).toBe(true)
  expect(errorEventSchema({ ...failure, code: '' })).toBe(false)
  expect(errorEventSchema({ ...failure, retryable: 'no' })).toBe(false)
})

const depthInputSchema = compileNamed('DepthInput')
const depthOutputSchema = compileNamed('DepthOutput')
const depthFrameSchema = compileNamed('DepthFrame')

const depthSubmit = doc.paths['/v1/models/invocations']!.post!.requestBody!.content['application/json']
  .examples.submitDepth!.value as { input: { depth: Record<string, unknown> } }
const depthInput = depthSubmit.input.depth
const depthSample = depthInput.sample as Record<string, unknown>
const depthFrame = { index: 0, timeMs: 0, width: 2, height: 2, depth: [0.1, 0.2, 0.3, 0.4] }

test('深度请求固定视频样片版本与帧数、间隔和单帧数值边界', () => {
  expect(depthInputSchema(depthInput)).toBe(true)
  for (const bad of [
    { ...depthInput, sample: { ...depthSample, mediaType: 'image/png' } },
    { ...depthInput, sample: { ...depthSample, digest: 'A'.repeat(64) } },
    { ...depthInput, sample: { ...depthSample, mediaType: 'VIDEO/MP4' } },
    { ...depthInput, sample: { ...depthSample, extra: true } },
    { ...depthInput, frameCount: 0 },
    { ...depthInput, frameCount: 1001 },
    { ...depthInput, frameCount: 1.5 },
    { ...depthInput, frameIntervalMs: 0 },
    { ...depthInput, frameIntervalMs: 60_001 },
    { ...depthInput, extra: true },
  ]) {
    expect(depthInputSchema(bad)).toBe(false)
  }
  expect(depthFrameSchema(depthFrame)).toBe(true)
  for (const bad of [
    { ...depthFrame, index: -1 },
    { ...depthFrame, timeMs: -1 },
    { ...depthFrame, width: 0 },
    { ...depthFrame, height: 4097 },
    { ...depthFrame, depth: [] },
    { ...depthFrame, depth: [0, 1.1] },
    { ...depthFrame, depth: [-0.1, 0.5] },
    { ...depthFrame, depth: [0, '0.5'] },
    { ...depthFrame, extra: true },
  ]) {
    expect(depthFrameSchema(bad)).toBe(false)
  }
})

test('深度回片固定连续帧、归一化输出与调用记录示例', () => {
  const depthOutput = {
    sample: depthSample,
    frameCount: 3,
    frameIntervalMs: 100,
    frames: [0, 1, 2].map((index) => ({ ...depthFrame, index, timeMs: index * 100 })),
  }
  expect(depthOutputSchema(depthOutput)).toBe(true)
  for (const bad of [
    { ...depthOutput, sample: { ...depthSample, digest: 'A'.repeat(64) } },
    { ...depthOutput, frameCount: 0 },
    { ...depthOutput, frameIntervalMs: 60_001 },
    { ...depthOutput, frames: [] },
    { ...depthOutput, extra: true },
  ]) {
    expect(depthOutputSchema(bad)).toBe(false)
  }
  const depthView = doc.paths['/v1/models/invocations/{invocationId}']!.get!.responses['200']!.content[
    'application/json'
  ].examples.depthSucceeded!.value as { invocation: Record<string, unknown> }
  expect(invocationSchema(depthView.invocation)).toBe(true)
  expect(depthOutputSchema(depthView.invocation.output)).toBe(true)
  expect(depthView.invocation).toMatchObject({ purpose: 'vision.depth', status: 'succeeded', stream: null })
})

const generationInputSchema = compileNamed('GenerationInput')
const generationArtifactSchema = compileNamed('GenerationArtifact')
const generationOutputSchema = compileNamed('GenerationOutput')
const generationConfigSchema = compileNamed('GenerationConfig')
const mediaSampleSchema = compileNamed('MediaSample')

const generationSubmit = doc.paths['/v1/models/invocations']!.post!.requestBody!.content['application/json']
  .examples.submitGeneration!.value as { input: { generation: Record<string, unknown> } }
const generationInput = generationSubmit.input.generation
const sample = (generationInput.references as Record<string, unknown>[])[0]!.sample as Record<string, unknown>

test('生成请求固定任务类型、参考角色、比例、数量与工作流版本', () => {
  expect(generationInputSchema(generationInput)).toBe(true)
  expect(mediaSampleSchema(sample)).toBe(true)
  expect(mediaSampleSchema({ ...sample, mediaType: 'application/octet-stream' })).toBe(false)
  expect(mediaSampleSchema({ ...sample, mediaType: 'IMAGE/PNG' })).toBe(false)
  expect(mediaSampleSchema({ ...sample, digest: 'A'.repeat(64) })).toBe(false)
  expect(mediaSampleSchema({ ...sample, extra: true })).toBe(false)
  const reference = (generationInput.references as Record<string, unknown>[])[0]!
  expect(
    generationInputSchema({ ...generationInput, references: [{ ...reference, role: 'background' }] }),
  ).toBe(false)
  expect(
    generationInputSchema({ ...generationInput, references: [reference, { ...reference, role: 'mask' }] }),
  ).toBe(true)
  expect(
    generationInputSchema({ ...generationInput, references: Array.from({ length: 9 }, () => reference) }),
  ).toBe(false)
  for (const bad of [
    { ...generationInput, kind: 'audio' },
    { ...generationInput, aspectRatio: '16x9' },
    { ...generationInput, aspectRatio: '0:1' },
    { ...generationInput, count: 0 },
    { ...generationInput, count: 11 },
    { ...generationInput, count: 1.5 },
    { ...generationInput, workflow: { key: 'upscale', version: 'v1', extra: true } },
    { ...generationInput, workflow: { key: '', version: 'v1' } },
    { ...generationInput, extra: true },
  ]) {
    expect(generationInputSchema(bad)).toBe(false)
  }
  expect(generationInputSchema({ kind: 'workflow', workflow: { key: 'upscale', version: 'v1' } })).toBe(true)
  expect(generationInputSchema({ kind: 'video', aspectRatio: '9:16', count: 2, references: [] })).toBe(true)
  expect(generationInputSchema({ kind: 'video', aspectRatio: 'adaptive', references: [] })).toBe(true)
})

test('生成结果固定产物版本描述、尺寸、时长与类型', () => {
  const artifact = {
    index: 0,
    platformVersionId: 'pv_generated_001',
    digest: 'd'.repeat(64),
    mediaType: 'image/png',
    byteSize: 204800,
    width: 1024,
    height: 576,
  }
  const output = { kind: 'image', artifacts: [artifact] }
  expect(generationArtifactSchema(artifact)).toBe(true)
  expect(generationOutputSchema(output)).toBe(true)
  expect(generationOutputSchema({ kind: 'image', artifacts: [artifact, { ...artifact, index: 1 }] })).toBe(
    true,
  )
  expect(
    generationOutputSchema({
      kind: 'video',
      artifacts: [{ ...artifact, mediaType: 'video/mp4', durationMs: 5000 }],
    }),
  ).toBe(true)
  expect(
    generationOutputSchema({ kind: 'workflow', artifacts: [{ ...artifact, mediaType: 'video/mp4' }] }),
  ).toBe(true)
  for (const bad of [
    { ...artifact, index: -1 },
    { ...artifact, index: 10 },
    { ...artifact, platformVersionId: '' },
    { ...artifact, digest: 'D'.repeat(64) },
    { ...artifact, mediaType: 'audio/mpeg' },
    { ...artifact, mediaType: 'IMAGE/PNG' },
    { ...artifact, byteSize: 0 },
    { ...artifact, width: 0 },
    { ...artifact, height: 16385 },
    { ...artifact, durationMs: 0 },
    { ...artifact, durationMs: 3_600_001 },
    { ...artifact, extra: true },
  ]) {
    expect(generationArtifactSchema(bad)).toBe(false)
  }
  for (const bad of [
    { ...output, kind: 'audio' },
    { ...output, artifacts: [] },
    { ...output, artifacts: Array.from({ length: 11 }, (_, index) => ({ ...artifact, index })) },
    { ...output, extra: true },
  ]) {
    expect(generationOutputSchema(bad)).toBe(false)
  }
})

test('生成配置由配置声明任务类型并规范化默认值', () => {
  expect(generationConfigSchema({ kinds: ['image'] })).toBe(true)
  expect(
    generationConfigSchema({
      kinds: ['image', 'video', 'workflow'],
      aspectRatios: ['1:1', '16:9', 'adaptive'],
      maxCount: 4,
      referenceRoles: ['reference', 'first_frame', 'mask'],
      maxReferences: 3,
      workflows: [{ key: 'upscale', versions: ['v1', 'v2'] }],
    }),
  ).toBe(true)
  for (const bad of [
    { kinds: [] },
    { kinds: ['image', 'image'] },
    { kinds: ['audio'] },
    { kinds: ['image'], aspectRatios: ['1:0'] },
    { kinds: ['video'], aspectRatios: ['adaptive-x'] },
    { kinds: ['image'], maxCount: 0 },
    { kinds: ['image'], maxCount: 11 },
    { kinds: ['image'], referenceRoles: ['background'] },
    { kinds: ['image'], maxReferences: 9 },
    { kinds: ['image'], workflows: [{ key: 'upscale', versions: [] }] },
    { kinds: ['image'], workflows: [{ key: 'upscale', versions: ['v1'], extra: true }] },
    { kinds: ['image'], extra: true },
    {},
  ]) {
    expect(generationConfigSchema(bad)).toBe(false)
  }
})
