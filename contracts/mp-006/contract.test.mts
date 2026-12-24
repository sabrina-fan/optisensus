import SwaggerParser from '@apidevtools/swagger-parser'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

type Body = {
  content: { 'application/json': { schema: object; examples: Record<string, { value: object }> } }
}
type Operation = { operationId: string; requestBody?: Body; responses: Record<string, Body> }
const file = 'contracts/mp-006/openapi.json'
const raw = readFileSync(file, 'utf8')
const doc = JSON.parse(raw) as {
  info: { version: string }
  components: { schemas: Record<string, object> }
  paths: Record<string, Record<string, Operation>>
}
const contractId = 'https://contract.local/mp-006/openapi.json'
const ajv = new Ajv2020({ formats: fullFormats, allErrors: true, strict: false })
ajv.addSchema({ $id: contractId, components: doc.components })
let inlineCount = 0

function compileNamed(name: string) {
  return ajv.compile({ $ref: `${contractId}#/components/schemas/${name}` })
}

function compileBody(schema: object) {
  inlineCount += 1
  const id = `https://contract.local/mp-006/inline-${inlineCount}.json`
  ajv.addSchema({ $id: id, components: doc.components, ...schema })
  return ajv.compile({ $ref: id })
}

test('OpenAPI 文档结构合法', async () => {
  await SwaggerParser.validate(file, { resolve: { external: false } })
})

test('消费端契约与固定的版本和文件摘要一致', () => {
  expect(JSON.parse(readFileSync('contracts/mp-006/pin.json', 'utf8'))).toEqual({
    version: doc.info.version,
    sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  })
})

test('提交转写请求固定当前契约版本', () => {
  expect(doc.components.schemas.SpeechSubmitRequest).toMatchObject({
    properties: { contractVersion: { const: '0.1.0' } },
  })
})

for (const [path, methods] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    test(`${method.toUpperCase()} ${path} 的所有请求与响应样例符合契约`, () => {
      const bodies = Object.values(op.responses)
      if (op.requestBody) bodies.push(op.requestBody)
      for (const body of bodies) {
        const { schema, examples } = body.content['application/json']
        const validate = compileBody(schema)
        expect(Object.keys(examples).length).toBeGreaterThan(0)
        for (const example of Object.values(examples)) {
          expect(validate(example.value), ajv.errorsText(validate.errors)).toBe(true)
        }
      }
    })
  }
}

const request = compileNamed('SpeechSubmitRequest')
const submit = doc.paths['/v1/speech/transcriptions']!.post!
type SubmitExample = {
  source: { readGrant: Record<string, unknown>; [key: string]: unknown }
  model: Record<string, unknown>
  [key: string]: unknown
}
const body = submit.requestBody!.content['application/json'].examples.submit!.value as SubmitExample
const context = body.context as Record<string, unknown>

test('转写请求拒绝缺失输入、篡改身份、非法标识和作弊归一化字段', () => {
  expect(request(body)).toBe(true)
  for (const missing of ['contractVersion', 'context', 'idempotencyKey', 'source', 'model']) {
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
  for (const value of ['', 'bad key', 'a'.repeat(129), 9]) {
    expect(request({ ...body, idempotencyKey: value }), String(value)).toBe(false)
  }
  for (const field of ['source', 'model', 'normalization']) {
    expect(request({ ...body, [field]: null }), field).toBe(false)
    expect(request({ ...body, [field]: [] }), field).toBe(false)
  }
  const normalization = { sampleRate: 16000, channels: 1 }
  expect(request({ ...body, normalization })).toBe(true)
  for (const bad of [
    { sampleRate: 7999 },
    { sampleRate: 96001 },
    { sampleRate: 16000.5 },
    { channels: 3 },
    { format: 'mp3' },
  ]) {
    expect(request({ ...body, normalization: { ...normalization, ...bad } })).toBe(false)
  }
  expect(request({ ...body, normalization: { sampleRate: 16000, extra: true } })).toBe(false)
})

test('转写请求限定来源授权与模型选择字段', () => {
  const grant = body.source.readGrant as Record<string, unknown>
  for (const bad of [
    { sha256: 'A'.repeat(64) },
    { sha256: 'a'.repeat(63) },
    { byteSize: 0 },
    { byteSize: 1.5 },
    { objectVersion: '' },
    { url: '' },
    { expiresAt: 'not-a-date' },
  ]) {
    expect(request({ ...body, source: { readGrant: { ...grant, ...bad } } }), JSON.stringify(bad)).toBe(false)
  }
  expect(request({ ...body, source: { ...body.source, path: 'other' } })).toBe(false)
  for (const purpose of ['', '1speech', 'speech transcript', 'a'.repeat(65), 7]) {
    expect(request({ ...body, model: { ...body.model, purpose } }), String(purpose)).toBe(false)
  }
  for (const value of ['', 'bad key', 'a'.repeat(129), 9]) {
    expect(request({ ...body, model: { ...body.model, profileKey: value } })).toBe(false)
  }
  expect(request({ ...body, model: { ...body.model, parameters: [] } })).toBe(false)
  expect(request({ ...body, model: { ...body.model, parameters: null } })).toBe(false)
  expect(
    request({ ...body, model: { ...body.model, parameters: { nested: { values: [1, true, null, 'x'] } } } }),
  ).toBe(true)
  expect(request({ ...body, model: { ...body.model, secret: 'synthetic' } })).toBe(false)
})

test('转写上下文必须完整且拒绝未知字段', () => {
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

test('取消请求只允许空对象', () => {
  const cancel = compileNamed('SpeechCancelRequest')
  expect(cancel({})).toBe(true)
  expect(cancel({ reason: 'user' })).toBe(false)
  expect(cancel({ force: true })).toBe(false)
})

type TimelineExample = {
  sentences: { text: string; words: Record<string, unknown>[] }[]
  timingGaps: Record<string, unknown>[]
  [key: string]: unknown
}
type TranscriptionExample = {
  timeline: TimelineExample | null
  source: Record<string, unknown>
  normalizedAudio: Record<string, unknown> | null
  [key: string]: unknown
}
const viewSchema = compileNamed('SpeechTranscriptionView')
const visible = doc.paths['/v1/speech/transcriptions/{transcriptionId}']!.get!.responses['200']!.content[
  'application/json'
].examples.transcription!.value as { transcription: TranscriptionExample }
const timeline = visible.transcription.timeline as TimelineExample

test('时间轴保留重复台词、逐词位置和缺口，拒绝未知字段', () => {
  const transcription = visible.transcription
  expect(viewSchema(transcription)).toBe(true)
  expect(timeline.sentences).toHaveLength(2)
  expect(timeline.sentences.map((s) => s.text)).toEqual(['今天天氣很好，', '今天天氣很好，'])
  expect(timeline.repeatedLinesPreserved).toBe(true)
  expect(timeline.timingGaps[0]).toEqual({
    sentenceIndex: 1,
    wordIndex: 1,
    reason: 'missing_word_timing',
    text: '天氣',
  })
  const missingWord = timeline.sentences[1]!.words[1]!
  expect(missingWord.beginMs).toBeNull()
  expect(missingWord.endMs).toBeNull()
  expect(missingWord.timingReason).toBe('missing_word_timing')
  expect(timeline.gapCount).toBe(1)
  for (const status of ['normalizing', 'transcribing', 'succeeded', 'failed', 'cancelled']) {
    expect(viewSchema({ ...transcription, status })).toBe(true)
  }
  expect(viewSchema({ ...transcription, status: 'queued' })).toBe(false)
  expect(viewSchema({ ...transcription, timeline: null, normalizedAudio: null })).toBe(true)
  expect(viewSchema({ ...transcription, error: { code: 'MODEL_PROVIDER_ERROR', retryable: true } })).toBe(
    true,
  )
  expect(viewSchema({ ...transcription, error: { code: 'X', retryable: false, message: 'x' } })).toBe(false)
  expect(viewSchema({ ...transcription, sourceUrl: 'http://127.0.0.1:9/src' })).toBe(false)
  expect(viewSchema({ ...transcription, credentialSecret: 'synthetic-secret' })).toBe(false)
  expect(
    viewSchema({ ...transcription, source: { ...transcription.source, url: 'http://127.0.0.1:9' } }),
  ).toBe(false)
  expect(
    viewSchema({
      ...transcription,
      normalizedAudio: {
        ...(transcription.normalizedAudio as Record<string, unknown>),
        url: 'http://127.0.0.1:9',
      },
    }),
  ).toBe(false)
})

test('时间轴缺口原因限定固定枚举，缺失时间不得以数字填充', () => {
  const timelineSchema = compileNamed('Timeline')
  const sentenceSchema = compileNamed('TimelineSentence')
  const wordSchema = compileNamed('TimelineWord')
  const gapSchema = compileNamed('TimelineGap')
  expect(timelineSchema(timeline)).toBe(true)
  const sentence = timeline.sentences[1]!
  const word = sentence.words[1]!
  expect(sentenceSchema(sentence)).toBe(true)
  expect(wordSchema(word)).toBe(true)
  for (const reason of [
    'word_timestamps_missing',
    'missing_word_timing',
    'partial_word_timing',
    'invalid_word_timing',
    'missing_sentence_timing',
    'partial_sentence_timing',
    'invalid_sentence_timing',
  ]) {
    expect(wordSchema({ ...word, timingReason: reason }), reason).toBe(true)
    expect(gapSchema({ ...timeline.timingGaps[0], reason }), reason).toBe(true)
  }
  expect(wordSchema({ ...word, timingReason: 'guessed_timing' })).toBe(false)
  expect(gapSchema({ ...timeline.timingGaps[0], reason: 'guessed_timing' })).toBe(false)
  expect(wordSchema({ ...word, beginMs: 0, endMs: 10, timingGap: false, timingReason: null })).toBe(true)
  expect(wordSchema({ ...word, beginMs: '0' })).toBe(false)
  expect(gapSchema({ ...timeline.timingGaps[0], wordIndex: null })).toBe(true)
  expect(gapSchema({ ...timeline.timingGaps[0], sentenceIndex: -1 })).toBe(false)
  expect(timelineSchema({ ...timeline, repeatedLinesPreserved: false })).toBe(false)
  expect(timelineSchema({ ...timeline, schemaVersion: '2.0' })).toBe(false)
  expect(
    timelineSchema({ ...timeline, sentences: [{ ...sentence, words: [{ ...word, confidence: 1.01 }] }] }),
  ).toBe(false)
  expect(timelineSchema({ ...timeline, timingGaps: [{ ...timeline.timingGaps[0], extra: true }] })).toBe(
    false,
  )
  expect(wordSchema({ ...word, extra: true })).toBe(false)
  expect(sentenceSchema({ ...sentence, extra: true })).toBe(false)
  expect(timelineSchema({ ...timeline, extra: true })).toBe(false)
})
