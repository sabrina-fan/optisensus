import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  fetchIcSystemPrompts,
  fetchSkillOptions,
  modelSettingsBase,
  resetModelSelection,
} from '../lib/model-settings-client.ts'
import {
  authorizationLabel,
  buildMemberParameters,
  configFromForm,
  formatConfigForm,
  initialMemberValues,
  parseAdminProfile,
  parseCapabilitiesEnvelope,
  parseInvocationSubmitEnvelope,
  parseModelConfig,
  parseModelInvocation,
  parseProfilesEnvelope,
  parseSelectionEnvelope,
  parseSelectionsEnvelope,
  parameterConstraintLabels,
  unavailableReasonLabel,
} from '../lib/model-settings-model.ts'
import {
  adminProfile,
  draftConfig,
  modelInvocationFixture,
  SECRET_MARKER,
} from './model-settings-fixtures.mts'

test('SH-004 重置必须收到同用途成功回执，不能将错误或错用途响应当作成功', async (t) => {
  const base = modelSettingsBase('ws', 'ic')
  const purpose = 'text.generate'
  const calls: string[] = []
  let reply: unknown
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(init.method + ' ' + url)
    assert.equal(init.body, '{}')
    return Response.json(reply)
  })
  const invalid = { code: 'MODEL_SETTINGS_RESPONSE_INVALID' }
  for (reply of [
    { status: 'error', reset: true, purpose },
    { status: 'ok', reset: false, purpose },
    { status: 'ok', reset: true, purpose: 'video.generate' },
  ]) {
    await assert.rejects(resetModelSelection(base, purpose), invalid)
  }
  reply = { status: 'ok', reset: true, purpose }
  await resetModelSelection(base, purpose)
  assert.deepEqual(calls, Array(4).fill('POST ' + base + '/selections/text.generate/reset'))
})

test('SH-004 普通提示词与可用技能只读同一入口，异常回执不等同于没有技能', async (t) => {
  const prompts = { image: '图', video: '', text: '', workflow: '', workflowAgent: '' }
  const options = [{ id: 'test', selection: 'fixture' }]
  const path = '/api/workbench/workspaces/ws/workbenches/ic/models/system-prompts'
  let reply: unknown = { status: 'ok', systemPrompts: prompts, skillOptions: options }
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, path)
    assert.equal(init.method, 'GET')
    return Response.json(reply)
  })
  assert.deepEqual(await fetchIcSystemPrompts(modelSettingsBase('ws', 'ic')), prompts)
  assert.deepEqual(await fetchSkillOptions('ws'), options)
  reply = { status: 'ok', systemPrompts: prompts }
  assert.deepEqual(await fetchSkillOptions('ws'), [])
  for (reply of [
    { status: 'error', skillOptions: options },
    { status: 'ok', skillOptions: 'invalid' },
  ]) {
    await assert.rejects(fetchSkillOptions('ws'), { code: 'MODEL_SETTINGS_RESPONSE_INVALID' })
  }
})

test('模型配置解析剥离响应中的额外字段、敏感键与密钥标记', () => {
  const profile = parseAdminProfile(adminProfile())
  assert.ok(profile)
  assert.equal(profile.profileKey, 'chat-default')
  assert.deepEqual(profile.draft.providerOptions, { region: 'local', nested: { keep: 1 } })
  assert.equal(profile.draft.rateLimit?.maxRequests, 10)
  assert.equal(profile.publishedVersion, 1)
  assert.ok(!JSON.stringify(profile).includes(SECRET_MARKER))
  assert.equal('apiKey' in profile, false)

  const profiles = parseProfilesEnvelope({
    status: 'ok',
    profiles: [adminProfile()],
    credentials: [{ secret: SECRET_MARKER }],
  })
  assert.ok(profiles)
  assert.equal(profiles.length, 1)
  assert.ok(!JSON.stringify(profiles).includes(SECRET_MARKER))

  const unpublished = parseAdminProfile(adminProfile({ publishedVersion: null }))
  assert.ok(unpublished)
  assert.equal(unpublished.publishedVersion, null)
})

test('模型配置解析拒绝非法结构、敏感参数名与非法限流', () => {
  const missingRequired = draftConfig({
    parameters: { prompt: { type: 'string', minLength: 1 } },
  })
  assert.equal(parseModelConfig(missingRequired), undefined)

  const sensitiveParam = draftConfig({
    parameters: {
      prompt: { type: 'string', required: true },
      apiKey: { type: 'string', required: false },
    },
  })
  assert.equal(parseModelConfig(sensitiveParam), undefined)

  const badRate = draftConfig({ rateLimit: { maxRequests: 0, windowMs: 60000 } })
  assert.equal(parseModelConfig(badRate), undefined)

  assert.equal(parseAdminProfile(adminProfile({ draft: badRate })), undefined)
  assert.equal(parseProfilesEnvelope({ status: 'failed', profiles: [] }), undefined)

  const tokenCount = parseModelConfig(
    draftConfig({
      parameters: {
        prompt: { type: 'string', required: true, minLength: 1, maxLength: 100 },
        maxTokens: { type: 'integer', required: false, min: 1, max: 500, default: 64 },
      },
    }),
  )
  assert.ok(tokenCount)
  assert.equal(tokenCount.parameters.maxTokens?.default, 64)
})

test('能力列表解析保留授权与不可用原因，且不信任额外密钥字段', () => {
  const capabilities = parseCapabilitiesEnvelope({
    status: 'ok',
    profiles: [
      {
        profileKey: 'chat-default',
        purpose: 'text.generate',
        displayName: '默认文本模型',
        provider: 'vendor-a',
        modelId: 'text-basic',
        capabilities: ['text.generate'],
        configVersion: 2,
        parameters: { prompt: { type: 'string', required: true, minLength: 1 } },
        rateLimit: null,
        available: false,
        unavailableReason: 'MODEL_AUTHORIZATION_REVOKED',
        authorization: { state: 'revoked', authorized: true, expiresAt: null },
        secretKey: SECRET_MARKER,
      },
    ],
  })
  assert.ok(capabilities)
  assert.equal(capabilities.length, 1)
  const capability = capabilities[0]
  assert.ok(capability)
  assert.equal(capability.available, false)
  assert.equal(capability.unavailableReason, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal(unavailableReasonLabel(capability.unavailableReason), '模型授权已撤销')
  assert.equal(unavailableReasonLabel('MODEL_PROFILE_DISABLED'), '模型已停用')
  assert.equal(unavailableReasonLabel(null), '可用')
  assert.ok(!JSON.stringify(capabilities).includes(SECRET_MARKER))
  assert.equal(authorizationLabel({ state: 'revoked', authorized: true, expiresAt: null }), '已撤销')
  assert.equal(authorizationLabel({ state: 'active', authorized: false, expiresAt: null }), '已过期')
})

test('模型配置表单校验必填、能力去重、限流成对与 JSON 对象', () => {
  const valid = configFromForm({
    provider: 'vendor-a',
    modelId: 'text-basic',
    credentialAlias: 'vendor-a-primary',
    capabilities: 'text.generate, text.summarize',
    rateLimitMax: '5',
    rateLimitWindow: '60000',
    providerOptions: '{"region":"local"}',
    parameters: '{"prompt":{"type":"string","required":true}}',
  })
  assert.equal(valid.ok, true)
  if (valid.ok) {
    assert.deepEqual(valid.value.capabilities, ['text.generate', 'text.summarize'])
    assert.deepEqual(valid.value.rateLimit, { maxRequests: 5, windowMs: 60000 })
    assert.deepEqual(valid.value.parameters, { prompt: { type: 'string', required: true } })
  }

  const base = {
    provider: 'vendor-a',
    modelId: 'text-basic',
    credentialAlias: 'vendor-a-primary',
    capabilities: 'text.generate',
    rateLimitMax: '',
    rateLimitWindow: '',
    providerOptions: '{}',
    parameters: '{}',
  }
  assert.equal(configFromForm({ ...base, provider: '  ' }).ok, false)
  assert.equal(configFromForm({ ...base, capabilities: 'text.generate,text.generate' }).ok, false)
  assert.equal(configFromForm({ ...base, rateLimitMax: '5' }).ok, false)
  assert.equal(configFromForm({ ...base, rateLimitMax: '5', rateLimitWindow: '100' }).ok, false)
  assert.equal(configFromForm({ ...base, providerOptions: '[]' }).ok, false)
  assert.equal(configFromForm({ ...base, parameters: '{bad' }).ok, false)

  const formatted = formatConfigForm({
    provider: 'vendor-a',
    modelId: 'text-basic',
    credentialAlias: 'vendor-a-primary',
    capabilities: ['text.generate'],
    parameters: { prompt: { type: 'string', required: true } },
    rateLimit: null,
    providerOptions: {},
  })
  assert.equal(formatted.rateLimitMax, '')
  assert.equal(formatted.capabilities, 'text.generate')
})

test('成员参数按类型、边界、必填与枚举转换并省略可选空值', () => {
  const fields = {
    prompt: { type: 'string' as const, required: true, minLength: 2, maxLength: 10 },
    temperature: { type: 'number' as const, required: false, min: 0, max: 2, default: 0.7 },
    steps: { type: 'integer' as const, required: false, min: 1, max: 4 },
    stream: { type: 'boolean' as const, required: false, default: true },
    tone: { type: 'enum' as const, required: false, enum: ['concise', 'warm'] },
    note: { type: 'string' as const, required: false },
  }
  const defaults = initialMemberValues(fields)
  assert.equal(defaults.stream, true)
  const values: Record<string, string | boolean> = {
    ...defaults,
    prompt: '你好',
    temperature: '0.3',
    steps: '2',
    tone: 'concise',
  }
  const built = buildMemberParameters(fields, values)
  assert.equal(built.ok, true)
  if (built.ok) {
    assert.deepEqual(built.value, {
      prompt: '你好',
      temperature: 0.3,
      steps: 2,
      stream: true,
      tone: 'concise',
    })
  }

  assert.equal(buildMemberParameters(fields, { ...values, prompt: 'x' }).ok, false)
  assert.equal(buildMemberParameters(fields, { ...values, prompt: 'x'.repeat(11) }).ok, false)
  assert.equal(buildMemberParameters(fields, { ...values, temperature: '3' }).ok, false)
  assert.equal(buildMemberParameters(fields, { ...values, steps: '1.5' }).ok, false)
  assert.equal(buildMemberParameters(fields, { ...values, tone: 'unknown' }).ok, false)
  assert.equal(buildMemberParameters(fields, { ...values, prompt: '   ' }).ok, false)

  const labels = parameterConstraintLabels(fields.tone)
  assert.deepEqual(labels, ['可选', '选项 concise / warm'])
})

test('调用记录解析固定版本、状态与脱敏输出，且提交信封需含重放标记', () => {
  const invocation = modelInvocationFixture({
    invocationId: 'inv-1',
    profileKey: 'chat-default',
    configVersion: 2,
    provider: 'vendor-a',
    modelId: 'text-basic',
    credentialAlias: 'vendor-a-primary',
    parameters: { prompt: '你好', accessToken: SECRET_MARKER },
    inputDigest: 'sha256:abc',
    providerRequestId: 'req-1',
    output: { text: '结果', apiKey: SECRET_MARKER, nested: { password: SECRET_MARKER, kept: 'ok' } },
    usage: { inputTokens: 3, outputTokens: 4, totalTokens: 7, providerFeeMicros: 10 },
  })
  const parsed = parseInvocationSubmitEnvelope({ status: 'ok', replayed: false, invocation })
  assert.ok(parsed)
  assert.equal(parsed.replayed, false)
  assert.equal(parsed.invocation.configVersion, 2)
  assert.deepEqual(parsed.invocation.parameters, { prompt: '你好' })
  assert.deepEqual(parsed.invocation.output, { text: '结果', nested: { kept: 'ok' } })
  assert.ok(!JSON.stringify(parsed).includes(SECRET_MARKER))
  assert.equal(parseInvocationSubmitEnvelope({ status: 'ok', invocation }), undefined)
  assert.equal(parseModelInvocation({ ...invocation, configVersion: 0 }), undefined)
})

test('模型设置代理基址编码工作空间与工作台标识', () => {
  assert.equal(modelSettingsBase('ws a', 'ic'), '/api/workbench/workspaces/ws%20a/workbenches/ic/models')
})

test('MP-005-C 工作台模型选择信封解析并剥离敏感默认参数', () => {
  const selection = {
    purpose: 'text.generate',
    profileKey: 'shared-chat',
    defaultParameters: { temperature: 0.6, apiKey: SECRET_MARKER },
    updatedByUserId: 'user-owner',
    updatedAt: '2026-12-25T00:00:00.000Z',
    secret: SECRET_MARKER,
  }
  const single = parseSelectionEnvelope({ status: 'ok', selection })
  assert.ok(single)
  assert.equal(single.profileKey, 'shared-chat')
  assert.deepEqual(single.defaultParameters, { temperature: 0.6 })
  assert.ok(!JSON.stringify(single).includes(SECRET_MARKER))

  const list = parseSelectionsEnvelope({ status: 'ok', selections: [selection] })
  assert.ok(list)
  assert.equal(list.length, 1)
  assert.equal(parseSelectionEnvelope({ status: 'failed', selection }), undefined)
  assert.equal(parseSelectionsEnvelope({ status: 'ok', selections: 'bad' }), undefined)
})

test('调用记录用量允许缺省 providerFeeMicros，且拒绝未知字段与非法值', () => {
  const base = modelInvocationFixture()
  const threeFields = parseModelInvocation({
    ...base,
    usage: { inputTokens: 19, outputTokens: 7, totalTokens: 26 },
  })
  assert.ok(threeFields)
  assert.deepEqual(threeFields.usage, { inputTokens: 19, outputTokens: 7, totalTokens: 26 })
  assert.equal(threeFields.usage !== null && 'providerFeeMicros' in threeFields.usage, false)

  const timed = parseModelInvocation({ ...base, usage: { audioMs: 3000 } })
  assert.deepEqual(timed?.usage, { audioMs: 3000 })

  const fourFields = parseModelInvocation({
    ...base,
    usage: { inputTokens: 19, outputTokens: 7, totalTokens: 26, providerFeeMicros: 0 },
  })
  assert.deepEqual(fourFields?.usage, {
    inputTokens: 19,
    outputTokens: 7,
    totalTokens: 26,
    providerFeeMicros: 0,
  })

  for (const usage of [
    { audioMs: -1 },
    { audioMs: 30.5 },
    { audioMs: '3000' },
    { inputTokens: 19, outputTokens: 7, totalTokens: 26, currency: 'CNY' },
    { inputTokens: -1, outputTokens: 7, totalTokens: 26 },
    { inputTokens: 19, outputTokens: 7.5, totalTokens: 26 },
    { inputTokens: 19, outputTokens: 7, totalTokens: '26' },
    { inputTokens: 19, outputTokens: 7, totalTokens: 26, providerFeeMicros: null },
  ]) {
    assert.equal(parseModelInvocation({ ...base, usage }), undefined)
  }
})

test('SH-004 工作台回读仅保留顶层精确命名的正整数 max_tokens', () => {
  const parse = (value: unknown) =>
    parseSelectionEnvelope({
      status: 'ok',
      selection: {
        purpose: 'text.generate',
        profileKey: 'shared-chat',
        updatedAt: '2026-12-25T00:00:00.000Z',
        updatedByUserId: 'owner',
        defaultParameters: {
          max_tokens: value,
          token: SECRET_MARKER,
          MAX_TOKENS: 1,
          max_tokens_key: 1,
          access_token: 1,
          options: { max_tokens: 42, apiKey: SECRET_MARKER },
        },
      },
    })?.defaultParameters
  assert.deepEqual(parse(768), { max_tokens: 768, options: {} })
  for (const bad of [
    0,
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    SECRET_MARKER,
    null,
    true,
    [1],
    { token: SECRET_MARKER },
  ])
    assert.deepEqual(parse(bad), { options: {} })
})

test('MP-SCHEMA 编辑档案不丢失能力声明，能力列表拒绝伪布尔值', () => {
  const chatModes = {
    api: 'chat.completions',
    nativeTools: true,
    strictJsonSchema: true,
    jsonSchema: false,
    promptJson: true,
    evidence: '模拟接口',
    limitations: '封闭对象',
  }
  const raw = draftConfig({ provider: 'bailian', chatModes })
  const config = parseModelConfig(raw)
  assert.ok(config)
  const edited = configFromForm(formatConfigForm(config))
  assert.ok(edited.ok)
  assert.deepEqual(edited.value.chatModes, chatModes)
  const profile = {
    ...raw,
    profileKey: 'chat',
    purpose: 'text.chat',
    displayName: '测试',
    configVersion: 2,
    available: true,
    unavailableReason: null,
    authorization: { state: 'active', authorized: true, expiresAt: null },
  }
  const read = (modes: unknown) =>
    parseCapabilitiesEnvelope({ status: 'ok', profiles: [{ ...profile, chatModes: modes }] })
  assert.deepEqual(read(chatModes)?.[0]?.chatModes, chatModes)
  assert.equal(read({ ...chatModes, nativeTools: 'false' }), undefined)
})
