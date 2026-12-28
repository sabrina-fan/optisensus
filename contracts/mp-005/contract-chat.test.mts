import { expect, test } from 'vitest'
import { compileBody, compileNamed, doc } from './contract-fixture.mts'

const config = {
  provider: 'bailian',
  modelId: 'synthetic',
  capabilities: ['text.generate'],
  credentialAlias: 'chat',
  parameters: {},
}
const chatModes = {
  api: 'chat.completions',
  nativeTools: true,
  strictJsonSchema: true,
  jsonSchema: true,
  promptJson: false,
  evidence: '本机模拟',
  limitations: '封闭对象',
}
test('MP-SCHEMA 旧档案不推定支持，声明必须完整且与接口一致', () => {
  const valid = compileNamed('ProfileConfig')
  expect(valid(config)).toBe(true)
  expect(valid({ ...config, chatModes })).toBe(true)
  for (const patch of [
    { provider: 'http' },
    { capabilities: ['audio.transcribe'] },
    { generation: {} },
    { providerOptions: { imageResultOrigins: [] } },
  ])
    expect(valid({ ...config, chatModes, ...patch })).toBe(false)
  for (const patch of [
    { api: 'wrong' },
    { extra: true },
    { strictJsonSchema: 1 },
    { evidence: ' ' },
    { limitations: 'x'.repeat(501) },
    { nativeTools: undefined },
  ])
    expect(valid({ ...config, chatModes: { ...chatModes, ...patch } })).toBe(false)
})

test('MP-SCHEMA 严格请求拒绝错误模式及混用工具', () => {
  const valid = compileNamed('InvocationRequest')
  const order =
    doc.paths['/v1/models/invocations']!.post!.requestBody!.content['application/json'].examples.submit!.value
  const schema = {
    type: 'object',
    properties: { title: { type: 'string' } },
    required: ['title'],
    additionalProperties: false,
  }
  const format = { type: 'json_schema', schema, strict: true }
  const check = (responseFormat: unknown, extra: object = {}) =>
    valid({ ...order, input: { prompt: '原文', responseFormat, ...extra } })
  expect(check(format)).toBe(true)
  expect(check({ type: 'prompt_json' })).toBe(true)
  expect(check({ type: 'json_schema', schema: { type: 'array' } })).toBe(true)
  expect(check({ ...format, strict: 1 })).toBe(false)
  expect(check({ ...format, schema: { type: 'array' } })).toBe(false)
  expect(check({ type: 'prompt_json', strict: true })).toBe(false)
  expect(check(format, { tools: [] })).toBe(false)
  expect(check(format, { chatModes })).toBe(false)
})

test('目录媒体类型显式协商，旧响应不增加 chatModes', () => {
  const content = doc.paths['/v1/models/capabilities']!.get!.responses['200']!.content
  const media = content as Record<string, (typeof content)['application/json']>
  const extended = media['application/vnd.mp005.chat+json']!
  const legacy = media['application/json']!
  const withModes = extended.examples.chat!.value
  expect(compileBody(extended.schema)(withModes)).toBe(true)
  expect(compileBody(legacy.schema)(withModes)).toBe(false)
  expect(compileBody(extended.schema)(legacy.examples.capabilities!.value)).toBe(true)
})
