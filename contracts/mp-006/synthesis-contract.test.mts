import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

type Body = { content: { 'application/json': { examples: Record<string, { value: object }> } } }
type Operation = { requestBody?: Body; responses: Record<string, Body> }
const file = 'contracts/mp-006/openapi.json'
const doc = JSON.parse(readFileSync(file, 'utf8')) as {
  components: { schemas: Record<string, object> }
  paths: Record<string, Record<string, Operation>>
}
const contractId = 'https://contract.local/mp-006/openapi.json'
const ajv = new Ajv2020({ formats: fullFormats, allErrors: true, strict: false })
ajv.addSchema({ $id: contractId, components: doc.components })

function compileNamed(name: string) {
  return ajv.compile({ $ref: `${contractId}#/components/schemas/${name}` })
}

const synthesisRequest = compileNamed('SpeechSynthesisSubmitRequest')
const synthesisViewSchema = compileNamed('SpeechSynthesisView')
const synthesisView = (
  doc.paths['/v1/speech/syntheses/{synthesisId}']!.get!.responses['200']!.content['application/json'].examples
    .synthesis!.value as { synthesis: Record<string, unknown> }
).synthesis

test('语音合成请求限定契约版本、文本、授权音色、语速与模型字段', () => {
  expect(doc.components.schemas.SpeechSynthesisSubmitRequest).toMatchObject({
    properties: { contractVersion: { enum: ['0.5.1', '0.5.0', '0.4.0'] } },
  })
  const synthesisExample = doc.paths['/v1/speech/syntheses']!.post!.requestBody!.content['application/json']
    .examples.submit!.value as Record<string, unknown>
  expect(synthesisRequest(synthesisExample)).toBe(true)
  for (const missing of ['contractVersion', 'context', 'idempotencyKey', 'synthesis', 'model']) {
    const copy = { ...synthesisExample }
    delete copy[missing]
    expect(synthesisRequest(copy), missing).toBe(false)
  }
  expect(synthesisRequest({ ...synthesisExample, contractVersion: '0.2.0' })).toBe(false)
  expect(synthesisRequest({ ...synthesisExample, extra: true })).toBe(false)
  expect(synthesisRequest({ ...synthesisExample, credentialAlias: 'vendor-primary' })).toBe(false)
  const synthesis = synthesisExample.synthesis as Record<string, unknown>
  expect(synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, text: '' } })).toBe(false)
  expect(
    synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, text: '字'.repeat(2001) } }),
  ).toBe(false)
  expect(
    synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, text: '字'.repeat(2000) } }),
  ).toBe(true)
  expect(
    synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, text: '😀'.repeat(2000) } }),
  ).toBe(true)
  expect(
    synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, text: '😀'.repeat(2001) } }),
  ).toBe(false)
  expect(synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, voice: '' } })).toBe(false)
  expect(synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, voice: 'bad voice' } })).toBe(
    false,
  )
  expect(synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, rate: 0.49 } })).toBe(false)
  expect(synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, rate: 2.01 } })).toBe(false)
  expect(synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, rate: 0.5 } })).toBe(true)
  expect(synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, rate: 2 } })).toBe(true)
  expect(synthesisRequest({ ...synthesisExample, synthesis: { ...synthesis, extra: true } })).toBe(false)
  expect(
    synthesisRequest({
      ...synthesisExample,
      model: { ...(synthesisExample.model as Record<string, unknown>), secret: 'synthetic' },
    }),
  ).toBe(false)
})

test('合成单锁定模型要求 0.5.1，旧请求仅兼容未锁单，响应版本随实际锁定状态返回', () => {
  const plain = doc.paths['/v1/speech/syntheses']!.post!.requestBody!.content['application/json'].examples
    .submit!.value as Record<string, unknown>
  const expectedModel = { modelId: 'demo-voice', configVersion: 2 }
  const model = { ...(plain.model as object), expectedModel }
  const response = compileNamed('SpeechSynthesisResponse')
  for (const contractVersion of ['0.4.0', '0.5.0', '0.5.1', '0.5.2']) {
    const request = { ...plain, contractVersion }
    expect(synthesisRequest(request)).toBe(contractVersion !== '0.5.2')
    expect(synthesisRequest({ ...request, model })).toBe(contractVersion === '0.5.1')
    const result = { contractVersion, traceId: 'test', synthesis: synthesisView }
    expect(response(result)).toBe(contractVersion === '0.5.0')
    const locked = { ...synthesisView, expectedModel }
    expect(response({ ...result, synthesis: locked })).toBe(contractVersion === '0.5.1')
  }
  for (const invalid of [
    null,
    { modelId: 'demo' },
    { ...expectedModel, configVersion: 0 },
    { ...expectedModel, secret: 'x' },
  ]) {
    const broken = { ...model, expectedModel: invalid }
    expect(synthesisRequest({ ...plain, contractVersion: '0.5.1', model: broken })).toBe(false)
  }
})

test('语音合成视图包含音频归档与字符计量，拒绝未知字段和供应商地址泄漏', () => {
  expect(synthesisViewSchema(synthesisView)).toBe(true)
  const audio = synthesisView.audio as Record<string, unknown>
  for (const status of ['synthesizing', 'succeeded', 'failed']) {
    expect(synthesisViewSchema({ ...synthesisView, status })).toBe(true)
  }
  expect(synthesisViewSchema({ ...synthesisView, status: 'queued' })).toBe(false)
  expect(synthesisViewSchema({ ...synthesisView, sourceUrl: 'http://127.0.0.1:9/source' })).toBe(false)
  expect(synthesisViewSchema({ ...synthesisView, credentialSecret: 'synthetic-secret' })).toBe(false)
  expect(
    synthesisViewSchema({ ...synthesisView, audio: { ...audio, url: 'http://127.0.0.1:9/a.wav' } }),
  ).toBe(false)
  expect(synthesisViewSchema({ ...synthesisView, audio: { ...audio, format: 'ogg' } })).toBe(false)
  expect(synthesisViewSchema({ ...synthesisView, audio: { ...audio, contentType: 'audio/ogg' } })).toBe(false)
  expect(synthesisViewSchema({ ...synthesisView, audio: null, modelInvocationId: null })).toBe(true)
  expect(
    synthesisViewSchema({ ...synthesisView, metering: { characters: 0, providerCharacters: null } }),
  ).toBe(false)
  expect(synthesisViewSchema({ ...synthesisView, metering: { characters: 1, providerCharacters: -1 } })).toBe(
    false,
  )
  expect(
    synthesisViewSchema({ ...synthesisView, metering: { characters: 1, providerCharacters: null } }),
  ).toBe(true)
  expect(
    synthesisViewSchema({ ...synthesisView, error: { code: 'SPEECH_VOICE_UNAVAILABLE', retryable: false } }),
  ).toBe(true)
})
