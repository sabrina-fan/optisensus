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

for (const [path, methods] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    test(`${method.toUpperCase()} ${path} 的所有请求与响应样例符合契约`, () => {
      const bodies = Object.values(op.responses)
      if (op.requestBody) bodies.push(op.requestBody)
      for (const body of bodies) {
        const media = body.content?.['application/json']
        if (media === undefined) continue
        const { schema, examples } = media
        const validate = compileBody(schema)
        expect(Object.keys(examples).length).toBeGreaterThan(0)
        for (const example of Object.values(examples)) {
          expect(validate(example.value), ajv.errorsText(validate.errors)).toBe(true)
          if ('contractVersion' in example.value) {
            expect(example.value.contractVersion).toBe('0.5.0')
            const accepts = (contractVersion: string) => validate({ ...example.value, contractVersion })
            expect(accepts('0.4.0')).toBe(body === op.requestBody)
            expect(accepts('0.3.0')).toBe(false)
            expect(accepts('99.0.0')).toBe(false)
          }
        }
      }
    })
  }
}

test('按原单查转写沿用完整提交请求和已有回执，不引入第二套格式', async () => {
  const resolved = await SwaggerParser.dereference(file, { resolve: { external: false } })
  if (!('openapi' in resolved)) throw new Error('转写契约需要 OpenAPI 3')
  const paths = resolved.paths
  const route = '/v1/speech/transcriptions'
  const lookup = paths?.[route + '/lookup']?.post
  expect(lookup?.operationId).toBe('lookupSpeechTranscription')
  expect(lookup?.requestBody).toEqual(paths?.[route]?.post?.requestBody)
  const read = paths?.[route + '/{transcriptionId}']?.get
  for (const status of ['200', '400', '401', '403', '404', '503']) {
    expect(lookup?.responses?.[status]).toEqual(read?.responses?.[status])
  }
  expect(lookup?.responses?.['409']).toEqual(paths?.[route]?.post?.responses?.['409'])
})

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

type AnalysisRequestExample = {
  analysis?: Record<string, unknown>
  source: Record<string, unknown>
  model: Record<string, unknown>
  [key: string]: unknown
}
const analysisRequest = compileNamed('SpeechAnalysisRequest')
const analysisSubmit = doc.paths['/v1/speech/analyses']!.post!
const analysisBody = analysisSubmit.requestBody!.content['application/json'].examples.submit!
  .value as AnalysisRequestExample

test('音频分析请求拒绝非法分析参数与未知字段', () => {
  expect(analysisRequest(analysisBody)).toBe(true)
  const withoutAnalysis = { ...analysisBody }
  delete withoutAnalysis.analysis
  expect(analysisRequest(withoutAnalysis)).toBe(true)
  expect(request(analysisBody)).toBe(false)
  for (const missing of ['contractVersion', 'context', 'idempotencyKey', 'source', 'model']) {
    const copy = { ...analysisBody }
    delete copy[missing]
    expect(analysisRequest(copy), missing).toBe(false)
  }
  expect(analysisRequest({ ...analysisBody, analysis: {} })).toBe(true)
  for (const analysis of [null, [], { extra: true }, { silence: null }, { voice: [] }]) {
    expect(analysisRequest({ ...analysisBody, analysis }), JSON.stringify(analysis)).toBe(false)
  }
  const options = [
    { silence: { noiseDb: -80, minDurationMs: 50 } },
    { silence: { noiseDb: -10, minDurationMs: 60000 } },
    { voice: { frameMs: 10, energyDb: -80, minVoiceMs: 20, minSilenceMs: 20, padMs: 0 } },
    { voice: { frameMs: 100, energyDb: -10, minVoiceMs: 5000, minSilenceMs: 5000, padMs: 1000 } },
  ]
  for (const analysis of options) {
    expect(analysisRequest({ ...analysisBody, analysis }), JSON.stringify(analysis)).toBe(true)
  }
  const invalid = [
    { silence: { noiseDb: -81 } },
    { silence: { noiseDb: -9 } },
    { silence: { minDurationMs: 49 } },
    { silence: { minDurationMs: 60001 } },
    { silence: { minDurationMs: 620.5 } },
    { silence: { extra: true } },
    { voice: { frameMs: 9 } },
    { voice: { frameMs: 101 } },
    { voice: { energyDb: -81 } },
    { voice: { energyDb: -9 } },
    { voice: { minVoiceMs: 19 } },
    { voice: { minSilenceMs: 5001 } },
    { voice: { padMs: -1 } },
    { voice: { padMs: 1001 } },
    { voice: { extra: true } },
  ]
  for (const analysis of invalid) {
    expect(analysisRequest({ ...analysisBody, analysis }), JSON.stringify(analysis)).toBe(false)
  }
})

type AnalysisViewExample = {
  analysis: {
    analysisOptions: Record<string, unknown>
    normalizedAudio: Record<string, unknown> | null
    source: Record<string, unknown>
    [key: string]: unknown
  }
  [key: string]: unknown
}
const analysisViewSchema = compileNamed('SpeechAnalysisView')
const evidenceSchema = compileNamed('SpeechAnalysisEvidence')
const analysisGet = doc.paths['/v1/speech/analyses/{analysisId}']!.get!
const analysisExamples = analysisGet.responses['200']!.content['application/json'].examples
const analysisVisible = analysisExamples.analysis!.value as AnalysisViewExample
const analysisReview = analysisExamples.review!.value as AnalysisViewExample
const evidence = analysisVisible.analysis.analysis as Record<string, unknown>
const reviewEvidence = analysisReview.analysis.analysis as Record<string, unknown>

test('音频分析响应保留静音、云端/本地人声、语速与人工复核证据，拒绝未知字段', () => {
  expect(analysisViewSchema(analysisVisible.analysis)).toBe(true)
  expect(analysisViewSchema(analysisReview.analysis)).toBe(true)
  expect(evidenceSchema(evidence)).toBe(true)
  expect(evidenceSchema(reviewEvidence)).toBe(true)
  const view = analysisVisible.analysis
  for (const status of ['normalizing', 'analyzing', 'succeeded', 'failed', 'cancelled']) {
    expect(analysisViewSchema({ ...view, status })).toBe(true)
  }
  expect(analysisViewSchema({ ...view, status: 'queued' })).toBe(false)
  expect(analysisViewSchema({ ...view, sourceUrl: 'http://127.0.0.1:9/src' })).toBe(false)
  expect(analysisViewSchema({ ...view, credentialSecret: 'synthetic-secret' })).toBe(false)
  expect(analysisViewSchema({ ...view, analysis: null, normalizedAudio: null })).toBe(true)
  expect(analysisViewSchema({ ...view, analysisId: 'spc_wrong_prefix' })).toBe(false)
  expect(analysisViewSchema({ ...view, analysisOptions: { silence: {} } })).toBe(false)
  expect(analysisViewSchema({ ...view, source: { ...view.source, url: 'http://127.0.0.1:9' } })).toBe(false)
  expect(
    analysisViewSchema({
      ...view,
      normalizedAudio: { ...(view.normalizedAudio as Record<string, unknown>), url: 'http://127.0.0.1:9' },
    }),
  ).toBe(false)
})

test('音频分析证据限定人声来源、区间与复核原因枚举，无有效人声时语速为空', () => {
  const local = evidence.localVoice as Record<string, unknown>
  const rate = evidence.speechRate as Record<string, unknown>
  const voice = evidence.voice as Record<string, unknown>
  const audio = evidence.audio as { normalized: Record<string, unknown>; original: Record<string, unknown> }
  expect(evidenceSchema({ ...evidence, voice: { ...voice, source: 'local' } })).toBe(false)
  expect(evidenceSchema({ ...evidence, extra: true })).toBe(false)
  expect(evidenceSchema({ ...evidence, timeBase: 'seconds' })).toBe(false)
  expect(evidenceSchema({ ...evidence, schemaVersion: '2.0' })).toBe(false)
  expect(
    evidenceSchema({
      ...evidence,
      audio: { ...audio, normalized: { ...audio.normalized, sampleRate: 7999 } },
    }),
  ).toBe(false)
  expect(
    evidenceSchema({ ...evidence, audio: { ...audio, original: { ...audio.original, channels: 9 } } }),
  ).toBe(false)
  expect(evidenceSchema({ ...evidence, localVoice: { ...local, frameMs: 9 } })).toBe(false)
  expect(evidenceSchema({ ...evidence, speechRate: { ...rate, value: 'fast' } })).toBe(false)
  expect(evidenceSchema({ ...evidence, speechRate: { ...rate, spokenCharacters: -1 } })).toBe(false)
  expect(evidenceSchema({ ...evidence, speechRate: { ...rate, effectiveMs: 1.5 } })).toBe(false)
  expect(
    evidenceSchema({
      ...evidence,
      voice: { ...voice, intervals: [{ beginMs: 0, endMs: 100, extra: true }] },
    }),
  ).toBe(false)
  const review = reviewEvidence.review as Record<string, unknown>
  expect(review.required).toBe(true)
  expect(review.reasons).toEqual(['no_valid_voice'])
  expect((reviewEvidence.speechRate as Record<string, unknown>).value).toBeNull()
  for (const reason of [
    'no_valid_voice',
    'voice_evidence_mismatch',
    'insufficient_spoken_characters',
    'word_timing_incomplete',
    'speech_rate_out_of_range',
  ]) {
    expect(evidenceSchema({ ...evidence, review: { required: true, reasons: [reason] } }), reason).toBe(true)
  }
  expect(evidenceSchema({ ...evidence, review: { required: true, reasons: ['guessed'] } })).toBe(false)
  expect(
    evidenceSchema({
      ...evidence,
      review: { required: true, reasons: ['no_valid_voice', 'no_valid_voice'] },
    }),
  ).toBe(false)
  expect(evidenceSchema({ ...evidence, review: { required: true, reasons: [], extra: true } })).toBe(false)
})
