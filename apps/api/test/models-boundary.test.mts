import { assertCurrentRoutes } from './support/mp-005-version.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { patternViolations } from '../../../tools/migration/patterns.mts'
import { policyViolations, type SourceModule } from '../../../tools/migration/policy.mts'
import {
  MP005_LEGACY,
  MP005_PATHS,
  isEmptyActionBody,
  parseCapabilitiesQuery,
  parseDepthBody,
  parseInvocationBody,
  parseInvocationId,
  parseOcrBody,
  parseStreamingInvocationBody,
  platformTraceId,
} from '../src/mp-005-contract.ts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const modelSourceFiles = [
  'apps/api/src/model-config.client.ts',
  'apps/api/src/model-config.controller.ts',
  'apps/api/src/model-config.service.ts',
  'apps/api/src/model-gateway-http.ts',
  'apps/api/src/model-gateway.client.ts',
  'apps/api/src/model-gateway-stream.ts',
  'apps/api/src/model-gateway.controller.ts',
  'apps/api/src/model-gateway.service.ts',
  'apps/api/src/model-http.ts',
  'apps/api/src/model-route.ts',
  'apps/api/src/mp-005-admin-contract.ts',
  'apps/api/src/mp-005-admin-views.ts',
  'apps/api/src/mp-005-contract-base.ts',
  'apps/api/src/mp-005-contract.ts',
  'apps/api/src/mp-005-depth.ts',
  'apps/api/src/mp-005-generation.ts',
  'apps/api/src/mp-005-ocr.ts',
  'apps/api/src/mp-005-sample.ts',
  'apps/api/src/mp-005-stream.ts',
  'apps/api/src/mp-005-views.ts',
] as const
const forbiddenModelSdk =
  /^(?:openai|@anthropic-ai\/sdk|@alicloud\/dashscope[^/]*|dashscope|@volcengine\/ark[^/]*|@ai-sdk\/[^/]+)(?:\/|$)/u
const forbiddenProviderText = /(?:dashscope|volces\.com|bytedance|api\.openai\.com|api\.anthropic\.com)/iu
const forbiddenModelText = /\b(?:gpt-3|gpt-4|qwen|doubao|deepseek|claude|gemini)\b/iu
const kinds = /\.[cm]?[jt]sx?$/u

type Manifest = {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

function posix(path: string): string {
  return path.split(sep).join('/')
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return kinds.test(entry.name) ? [path] : []
  })
}

function importSpecifiers(source: string): string[] {
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gu,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
  ]
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1]!))
}

function manifestEntries(): [string, string][] {
  const manifests = [
    'package.json',
    'apps/api/package.json',
    'apps/web/package.json',
    'infrastructure/database/package.json',
    'packages/extensions/package.json',
    'packages/ui/package.json',
    'tools/contract-gen/package.json',
  ]
  return manifests.flatMap((path) => {
    const manifest = JSON.parse(readFileSync(join(root, path), 'utf8')) as Manifest
    return [
      ...Object.entries(manifest.dependencies ?? {}),
      ...Object.entries(manifest.devDependencies ?? {}),
      ...Object.entries(manifest.optionalDependencies ?? {}),
      ...Object.entries(manifest.peerDependencies ?? {}),
    ]
  })
}

test('MP-005 业务模块不引入供应商 SDK、中台源码或写死供应商地址与模型', () => {
  for (const [name, version] of manifestEntries()) {
    assert.ok(!forbiddenModelSdk.test(name), `依赖清单不得包含供应商 SDK: ${name}`)
    assert.ok(!name.includes('tc-agent-runtime'), `依赖清单不得引用中台包: ${name}`)
    assert.ok(!version.includes('tc-agent-runtime'), `${name}: ${version}`)
  }
  for (const file of modelSourceFiles) {
    assert.ok(existsSync(join(root, file)), `缺少模型网关源文件 ${file}`)
  }
  for (const directory of ['apps/api/src', 'apps/web']) {
    for (const file of sourceFiles(join(root, directory))) {
      const relativePath = posix(relative(root, file))
      const source = readFileSync(file, 'utf8')
      for (const specifier of importSpecifiers(source)) {
        assert.ok(!forbiddenModelSdk.test(specifier), `${relativePath} 不得导入供应商 SDK: ${specifier}`)
        assert.ok(
          !specifier.includes('tc-agent-runtime') && !specifier.startsWith('@tongchong/'),
          `${relativePath} 不得导入中台或共享仓源码: ${specifier}`,
        )
      }
      assert.deepEqual(patternViolations(relativePath, source), [], relativePath)
    }
  }
  for (const file of modelSourceFiles) {
    const source = readFileSync(join(root, file), 'utf8')
    assert.ok(!forbiddenProviderText.test(source), `${file} 不得写死供应商地址`)
    assert.ok(!forbiddenModelText.test(source), `${file} 不得写死供应商模型名`)
    assert.ok(
      !/text\.generate|image\.generate|chat-default|vendor-/u.test(source),
      `${file} 不得写死用途、配置键或模型标识`,
    )
  }
  const gatewayRoots = sourceFiles(join(root, 'apps/api/src'))
    .filter((file) => readFileSync(file, 'utf8').includes('/v1/models/'))
    .map((file) => posix(relative(root, file)))
  assert.deepEqual(gatewayRoots, ['apps/api/src/mp-005-contract.ts'])
})

test('MP-005 依赖边界规则阻断供应商 SDK，却允许业务内部网关调用', () => {
  const models = [
    'openai',
    '@anthropic-ai/sdk',
    '@alicloud/dashscope-sdk',
    'dashscope',
    '@volcengine/ark-runtime',
    '@ai-sdk/openai',
  ]
  for (const sdk of models) {
    const modules: SourceModule[] = [
      {
        source: 'apps/api/src/model-gateway.client.ts',
        dependencies: [{ module: sdk, resolved: `node_modules/${sdk}/index.js` }],
      },
    ]
    const violations = policyViolations(modules)
    assert.ok(
      violations.some((item) => item.rule.name === 'model-gateway'),
      sdk,
    )
  }
  const local: SourceModule[] = [
    {
      source: 'apps/api/src/models/service.ts',
      dependencies: [
        { module: './client.js', resolved: 'apps/api/src/models/client.ts' },
        { module: 'node:crypto', resolved: 'node:crypto' },
      ],
    },
  ]
  assert.deepEqual(policyViolations(local), [])
})

test('MP-005 契约版本和摘要固定，路由路径与契约文件一致', () => {
  const pin = JSON.parse(readFileSync(join(root, 'contracts/mp-005/pin.json'), 'utf8')) as {
    version: string
    sha256: string
  }
  const bytes = readFileSync(join(root, 'contracts/mp-005/openapi.json'))
  const digest = createHash('sha256').update(bytes).digest('hex')
  assert.equal(MP005_LEGACY.version, '0.8.0')
  assert.equal(pin.version, MP005_LEGACY.version)
  assert.equal(pin.sha256, digest)
  assert.equal(MP005_LEGACY.sha256, digest)
  const document = JSON.parse(bytes.toString('utf8')) as {
    info: { version: string }
    paths: Record<string, unknown>
  }
  assert.equal(document.info.version, pin.version)
  assertCurrentRoutes(root, document.paths)
  checkTemplates(document.paths)
  checkPaths()
})
function checkTemplates(paths: Record<string, unknown>) {
  for (const template of [
    '/v1/models/capabilities',
    '/v1/models/invocations',
    '/v1/models/invocations/stream',
    '/v1/models/invocations/lookup',
    '/v1/models/invocations/{invocationId}',
    '/v1/models/invocations/{invocationId}/cancel',
    '/v1/models/profiles',
    '/v1/models/profiles/{profileKey}',
    '/v1/models/profiles/{profileKey}/publish',
    '/v1/models/profiles/{profileKey}/rollback',
    '/v1/models/profiles/{profileKey}/enable',
    '/v1/models/profiles/{profileKey}/disable',
    '/v1/models/profiles/{profileKey}/authorization',
    '/v1/models/profiles/{profileKey}/versions',
    '/v1/models/credentials',
  ]) {
    assert.ok(Object.hasOwn(paths, template), template)
  }
}
function checkPaths() {
  assert.equal(MP005_PATHS.capabilities, '/v1/models/capabilities')
  assert.equal(MP005_PATHS.invocations, '/v1/models/invocations')
  assert.equal(MP005_PATHS.stream, '/v1/models/invocations/stream')
  assert.equal(MP005_PATHS.invocationLookup, '/v1/models/invocations/lookup')
  assert.equal(MP005_PATHS.invocation('inv-1'), '/v1/models/invocations/inv-1')
  assert.equal(MP005_PATHS.cancel('inv-1'), '/v1/models/invocations/inv-1/cancel')
  assert.equal(MP005_PATHS.profiles, '/v1/models/profiles')
  assert.equal(MP005_PATHS.profile('chat.default'), '/v1/models/profiles/chat.default')
  assert.equal(MP005_PATHS.profilePublish('chat.default'), '/v1/models/profiles/chat.default/publish')
  assert.equal(MP005_PATHS.profileRollback('chat.default'), '/v1/models/profiles/chat.default/rollback')
  assert.equal(MP005_PATHS.profileEnable('chat.default'), '/v1/models/profiles/chat.default/enable')
  assert.equal(MP005_PATHS.profileDisable('chat.default'), '/v1/models/profiles/chat.default/disable')
  assert.equal(
    MP005_PATHS.profileAuthorization('chat.default'),
    '/v1/models/profiles/chat.default/authorization',
  )
  assert.equal(MP005_PATHS.profileVersions('chat.default'), '/v1/models/profiles/chat.default/versions')
  assert.equal(MP005_PATHS.credentials, '/v1/models/credentials')
  assert.equal(MP005_PATHS.profile('bad key'), '/v1/models/profiles/bad%20key')
}

const validInvocationBody = {
  purpose: 'text.generate',
  profileKey: 'chat.default',
  idempotencyKey: 'task-1',
  parameters: { prompt: '合成' },
  input: { messages: [] },
}

const streamingInvocationBody = {
  ...validInvocationBody,
  input: { ...validInvocationBody.input, stream: true },
}

test('MP-005 非流式消息可锁定受理模型和版本，不接受残缺或多余的字段', () => {
  const expectedModel = { modelId: 'model-alpha', configVersion: 2 }
  const pinned = { ...validInvocationBody, expectedModel }
  assert.deepEqual(parseInvocationBody(pinned), pinned)
  for (const invalid of [
    undefined,
    null,
    { modelId: 'a' },
    { ...expectedModel, configVersion: 0 },
    { ...expectedModel, provider: 'other' },
    { ...expectedModel, modelId: ' ' },
  ]) {
    assert.equal(parseInvocationBody({ ...pinned, expectedModel: invalid }), undefined)
  }
  assert.equal(parseInvocationBody({ ...pinned, context: {} }), undefined)
  assert.equal(parseStreamingInvocationBody({ ...streamingInvocationBody, expectedModel }), undefined)
})

test('MP-005 本地输入解析拒绝身份、密钥与非法字段', () => {
  assert.deepEqual(parseCapabilitiesQuery({}), {})
  assert.deepEqual(parseCapabilitiesQuery({ purpose: 'text.generate' }), {
    purpose: 'text.generate',
  })
  for (const query of [
    null,
    [],
    { purpose: '' },
    { purpose: 'Text Generate' },
    { purpose: 1 },
    { foo: 'bar' },
    { purpose: 'text.generate', extra: 'x' },
  ]) {
    assert.equal(parseCapabilitiesQuery(query), undefined)
  }
  assert.deepEqual(parseInvocationBody(validInvocationBody), validInvocationBody)
  assert.deepEqual(
    parseInvocationBody({
      ...validInvocationBody,
      input: { ...validInvocationBody.input, stream: false },
    }),
    { ...validInvocationBody, input: { ...validInvocationBody.input, stream: false } },
  )
  for (const body of [
    null,
    [],
    {},
    { ...validInvocationBody, namespace: 'ns_injected' },
    { ...validInvocationBody, actorId: 'user_injected' },
    { ...validInvocationBody, context: {} },
    { ...validInvocationBody, credential: 'synthetic-secret' },
    { ...validInvocationBody, secret: 'synthetic-secret' },
    { ...validInvocationBody, provider: 'http' },
    { ...validInvocationBody, purpose: 'Text Generate' },
    { ...validInvocationBody, profileKey: 'bad key' },
    { ...validInvocationBody, idempotencyKey: 'bad key' },
    { ...validInvocationBody, parameters: [] },
    { ...validInvocationBody, input: null },
    {
      purpose: 'text.generate',
      profileKey: 'chat.default',
      idempotencyKey: 'task-1',
    },
    streamingInvocationBody,
    { ...validInvocationBody, input: { ...validInvocationBody.input, stream: 'true' } },
  ]) {
    assert.equal(parseInvocationBody(body), undefined)
  }
})

test('MP-005 流式与 OCR 输入解析校验流标记、样片标识、时间与置信度', () => {
  assert.deepEqual(parseStreamingInvocationBody(streamingInvocationBody), streamingInvocationBody)
  for (const body of [
    validInvocationBody,
    { ...validInvocationBody, input: { ...validInvocationBody.input, stream: false } },
    { ...validInvocationBody, input: { ...validInvocationBody.input, stream: 'true' } },
    { ...streamingInvocationBody, extra: 'tamper' },
  ]) {
    assert.equal(parseStreamingInvocationBody(body), undefined)
  }
  const ocr = {
    purpose: 'vision.ocr',
    profileKey: 'ocr.default',
    idempotencyKey: 'ocr-1',
    parameters: { language: 'zh' },
    assetId: 'asset_123',
    versionId: 'pv_123',
    frameTimeMs: 1200,
    minConfidence: 0.8,
  }
  assert.deepEqual(parseOcrBody(ocr), ocr)
  for (const body of [
    null,
    [],
    {},
    { ...ocr, assetId: 'bad id' },
    { ...ocr, versionId: '' },
    { ...ocr, frameTimeMs: -1 },
    { ...ocr, frameTimeMs: 86_400_001 },
    { ...ocr, frameTimeMs: 1.5 },
    { ...ocr, minConfidence: -0.1 },
    { ...ocr, minConfidence: 1.1 },
    { ...ocr, minConfidence: '0.8' },
    { ...ocr, parameters: [] },
    { ...ocr, extra: 'tamper' },
    { ...ocr, purpose: 'Text OCR' },
  ]) {
    assert.equal(parseOcrBody(body), undefined)
  }
})

test('MP-005 深度输入解析校验视频样片、帧数、间隔与额外字段', () => {
  const depth = {
    purpose: 'vision.depth',
    profileKey: 'depth.default',
    idempotencyKey: 'depth-1',
    parameters: {},
    assetId: 'asset_123',
    versionId: 'pv_123',
    frameCount: 3,
    frameIntervalMs: 100,
  }
  assert.deepEqual(parseDepthBody(depth), depth)
  for (const body of [
    null,
    [],
    {},
    { ...depth, assetId: 'bad id' },
    { ...depth, versionId: '' },
    { ...depth, frameCount: 0 },
    { ...depth, frameCount: 1001 },
    { ...depth, frameCount: 1.5 },
    { ...depth, frameCount: '3' },
    { ...depth, frameIntervalMs: 0 },
    { ...depth, frameIntervalMs: 60_001 },
    { ...depth, frameIntervalMs: 2.5 },
    { ...depth, parameters: [] },
    { ...depth, extra: 'tamper' },
    { ...depth, purpose: 'Text Depth' },
  ]) {
    assert.equal(parseDepthBody(body), undefined)
  }
})

test('MP-005 调用标识、动作体与追踪号规范化', () => {
  assert.equal(parseInvocationId('inv_1234567890'), 'inv_1234567890')
  assert.equal(parseInvocationId('bad id'), undefined)
  assert.equal(parseInvocationId('bad/id'), undefined)
  assert.equal(parseInvocationId('x'.repeat(129)), undefined)
  assert.equal(parseInvocationId(123), undefined)
  assert.equal(isEmptyActionBody(undefined), true)
  assert.equal(isEmptyActionBody({}), true)
  assert.equal(isEmptyActionBody({ reason: 'tamper' }), false)
  assert.equal(isEmptyActionBody([]), false)
  assert.equal(isEmptyActionBody(null), false)

  assert.equal(platformTraceId('trace-models-1234'), 'trace-models-1234')
  for (const candidate of [undefined, '', 'bad trace', `trace-${'a'.repeat(60)}`]) {
    const normalized = platformTraceId(candidate)
    assert.notEqual(normalized, candidate)
    assert.match(normalized, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u)
  }
})
