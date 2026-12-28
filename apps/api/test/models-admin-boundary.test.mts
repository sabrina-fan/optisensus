import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseAuthorizationBody,
  parseProfileConfigInput,
  parseProfileCreateBody,
  parseProfileKeyParam,
  parseProfileUpdateBody,
  parsePublishBody,
  parseRollbackBody,
} from '../src/mp-005-contract.ts'

const ADMIN_PARSE_CONFIG = {
  provider: 'http',
  modelId: 'synthetic-model-1',
  credentialAlias: 'synthetic-credential',
  capabilities: ['text.generate'],
  parameters: {
    prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
    temperature: { type: 'number', required: false, min: 0, max: 2, default: 0.2 },
  },
  rateLimit: { maxRequests: 10, windowMs: 60_000 },
  providerOptions: { async: true },
}

test('SH-004 管理输入合法配置与动作解析规范化字段', () => {
  const config = ADMIN_PARSE_CONFIG
  assert.deepEqual(parseProfileConfigInput(config), config)
  assert.deepEqual(
    parseProfileConfigInput({
      provider: config.provider,
      modelId: config.modelId,
      credentialAlias: config.credentialAlias,
      capabilities: config.capabilities,
      parameters: config.parameters,
    }),
    { ...config, rateLimit: null, providerOptions: {} },
  )
  assert.deepEqual(
    parseProfileCreateBody({
      profileKey: 'web-default',
      purpose: 'text.generate',
      displayName: ' 模型 ',
      config,
    }),
    { profileKey: 'web-default', purpose: 'text.generate', displayName: '模型', config },
  )
  assert.deepEqual(parseProfileUpdateBody({ config }), { config })
  assert.deepEqual(parsePublishBody(undefined), { changeSummary: null })
  assert.deepEqual(parsePublishBody({ changeSummary: '  初始版本  ' }), { changeSummary: '初始版本' })
  assert.deepEqual(parsePublishBody({ changeSummary: '   ' }), { changeSummary: null })
  assert.deepEqual(parseRollbackBody({ targetVersion: 2, changeSummary: '回退' }), {
    targetVersion: 2,
    changeSummary: '回退',
  })
  assert.deepEqual(parseAuthorizationBody({ state: 'active', expiresAt: '2030-01-01T00:00:00Z' }), {
    state: 'active',
    expiresAt: '2030-01-01T00:00:00Z',
  })
  assert.deepEqual(parseAuthorizationBody({ state: 'revoked' }), {
    state: 'revoked',
    expiresAt: null,
  })
  assert.equal(parseProfileKeyParam('good-key:1.2'), 'good-key:1.2')
  for (const bad of ['bad key', 'bad/key', 'x'.repeat(129), 123, undefined]) {
    assert.equal(parseProfileKeyParam(bad), undefined)
  }
})

test('SH-004 管理输入拒绝密钥、身份与非法配置字段', () => {
  const config = ADMIN_PARSE_CONFIG
  for (const badConfig of [
    null,
    [],
    { ...config, secret: 'synthetic-secret' },
    { ...config, identity: 'actor' },
    { ...config, providerOptions: { apiKey: 'synthetic-secret' } },
    { ...config, providerOptions: { nested: { token: 'synthetic-secret' } } },
    { ...config, rateLimit: { maxRequests: 0, windowMs: 60_000 } },
    { ...config, rateLimit: { maxRequests: 1, windowMs: 999 } },
    { ...config, capabilities: [] },
    { ...config, capabilities: ['text.generate', 'text.generate'] },
    { ...config, parameters: { prompt: { type: 'string', min: 1 } } },
    { ...config, parameters: { prompt: { type: 'integer', min: 1.5 } } },
    { ...config, parameters: { prompt: { type: 'number', default: 'x' } } },
    { ...config, parameters: { prompt: { type: 'enum', enum: [] } } },
    {
      ...config,
      parameters: Object.fromEntries(
        Array.from({ length: 33 }, (_, index) => [`p${index}`, { type: 'boolean' }]),
      ),
    },
  ]) {
    assert.equal(parseProfileConfigInput(badConfig), undefined)
  }
})

test('SH-004 管理输入拒绝非法创建、改稿、发布、回退与授权请求体', () => {
  const config = ADMIN_PARSE_CONFIG
  for (const badBody of [
    null,
    [],
    {},
    { profileKey: 'web-default', purpose: 'text.generate', config, secret: 'x' },
    { profileKey: 'web-default', purpose: 'text.generate', config, displayName: 'x'.repeat(101) },
    { profileKey: 'web-default', purpose: 'text.generate', config, displayName: 'a\nb' },
    { profileKey: 'bad key', purpose: 'text.generate', config },
  ]) {
    assert.equal(parseProfileCreateBody(badBody), undefined)
  }
  for (const badBody of [null, [], {}, { config, extra: true }, { config: null }]) {
    assert.equal(parseProfileUpdateBody(badBody), undefined)
  }
  for (const badBody of [
    null,
    [],
    'x',
    { changeSummary: 1 },
    { changeSummary: 'x'.repeat(501) },
    { changeSummary: 'a\nb' },
    { extra: true },
  ]) {
    assert.equal(parsePublishBody(badBody), undefined)
  }
  for (const badBody of [
    null,
    [],
    {},
    { targetVersion: 0 },
    { targetVersion: 1.5 },
    { targetVersion: '1' },
    { targetVersion: 1, extra: true },
  ]) {
    assert.equal(parseRollbackBody(badBody), undefined)
  }
  for (const badBody of [
    null,
    [],
    {},
    { state: 'ACTIVE' },
    { state: 'active', extra: true },
    { state: 'revoked', expiresAt: '2030-01-01T00:00:00Z' },
    { state: 'active', expiresAt: '2030-01-01' },
    { state: 'active', expiresAt: '2026-13-01T00:00:00Z' },
  ]) {
    assert.equal(parseAuthorizationBody(badBody), undefined)
  }
})

test('MP-SCHEMA 管理端创建和修改保留完整声明，拒绝无法发布的声明', () => {
  const chatModes = {
    api: 'chat.completions',
    nativeTools: true,
    strictJsonSchema: true,
    jsonSchema: false,
    promptJson: true,
    evidence: '模拟接口',
    limitations: '封闭对象',
  }
  const config = { ...ADMIN_PARSE_CONFIG, provider: 'bailian', providerOptions: {}, chatModes }
  assert.deepEqual(parseProfileUpdateBody({ config }), { config })
  assert.deepEqual(
    parseProfileCreateBody({ profileKey: 'test', purpose: 'text.chat', config })?.config,
    config,
  )
  for (const patch of [
    { provider: 'http' },
    { capabilities: [] },
    { providerOptions: { imageResultOrigins: [] } },
    ...[
      { extra: true },
      { strictJsonSchema: 1 },
      { promptJson: undefined },
      { nativeTools: 'true' },
      { jsonSchema: null },
      { api: 'responses' },
      { evidence: ' ' },
      { limitations: 'x'.repeat(501) },
    ].map((fields) => ({ chatModes: { ...chatModes, ...fields } })),
  ])
    assert.equal(parseProfileConfigInput({ ...config, ...patch }), undefined)
})
