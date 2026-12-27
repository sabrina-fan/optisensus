import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseSpeechSynthesisBody,
  parseSpeechSubmitBody,
  parseSpeechAnalysisBody,
} from '../src/mp-006-contract.ts'
import { parseSynthesisResponse, parseTranscriptionResponse } from '../src/mp-006-views.ts'
import { parseAnalysisResponse } from '../src/mp-006-analysis-views.ts'
import {
  validAnalysis,
  validSynthesis,
  validTranscription,
  responseWith,
  analysisResponseWith,
  synthesisResponseWith,
} from './support/mp-006-view-fixtures.mts'

const expectedModel = { modelId: 'tts-v1', configVersion: 7 }
const model = { profileKey: 'synthesis-default', purpose: 'speech.synthesize', parameters: {} }
const synthesis = { text: '你好，世界', voice: 'authorized-voice-a', rate: 1.25 }
const plain = { idempotencyKey: 'speech-pin-1', synthesis, model }
const locked = { ...plain, model: { ...model, expectedModel } }
const latest = { contractVersion: '0.5.1' }
const proof = { ...validSynthesis(), expectedModel }
const receipt = { ...synthesisResponseWith(proof), ...latest }

test('MP-006 只有合成的 model 可锁定 MP-005 型号和版本，未锁请求保留原形', () => {
  assert.deepEqual(parseSpeechSynthesisBody(locked), locked)
  assert.deepEqual(parseSpeechSynthesisBody(plain), plain)
  assert.equal(parseSpeechSynthesisBody({ ...plain, expectedModel }), undefined)
  const readGrant = {
    url: 'https://example.invalid/audio',
    expiresAt: '2030-01-01T00:00:00Z',
    byteSize: 1,
    objectVersion: 'av_test',
    sha256: 'a'.repeat(64),
  }
  const submit = {
    idempotencyKey: 'audio',
    source: { readGrant },
    model: { ...model, purpose: 'speech.transcribe' },
  }
  for (const parse of [parseSpeechSubmitBody, parseSpeechAnalysisBody]) {
    assert.deepEqual(parse(submit), submit)
    assert.equal(parse({ ...submit, model: { ...submit.model, expectedModel } }), undefined)
  }
})

test('MP-006 缺失、越界或夹带的版本对象不能通过请求和响应解析', () => {
  for (const bad of [
    undefined,
    null,
    [],
    {},
    { modelId: 'tts' },
    { configVersion: 1 },
    { ...expectedModel, extra: 1 },
    { ...expectedModel, modelId: 'bad id' },
    { ...expectedModel, modelId: '' },
    ...[0, -1, 1.5, '7', Number.MAX_SAFE_INTEGER + 1].map((configVersion) => ({
      ...expectedModel,
      configVersion,
    })),
  ]) {
    assert.equal(parseSpeechSynthesisBody({ ...plain, model: { ...model, expectedModel: bad } }), undefined)
    assert.equal(
      parseSynthesisResponse({ ...receipt, synthesis: { ...proof, expectedModel: bad } }),
      undefined,
    )
  }
})

test('MP-006 0.5.1 证明只表示执行约束，锁版不接受旧回执，转写和分析兼容滚动部署', () => {
  const pending = {
    ...proof,
    status: 'synthesizing',
    modelInvocationId: null,
    usageId: null,
    audio: null,
    completedAt: null,
  }
  assert.deepEqual(parseSynthesisResponse({ ...receipt, synthesis: pending }), pending)
  assert.equal(
    parseSynthesisResponse({ ...synthesisResponseWith(proof), contractVersion: '0.5.0' }),
    undefined,
  )
  const syn = synthesisResponseWith(validSynthesis())
  assert.deepEqual(parseSynthesisResponse(syn), validSynthesis())
  assert.equal(parseSynthesisResponse({ ...syn, ...latest }), undefined)
  const tr = responseWith(validTranscription())
  const an = analysisResponseWith(validAnalysis())
  assert.ok(parseTranscriptionResponse(tr))
  assert.ok(parseAnalysisResponse(an))
  assert.equal(parseTranscriptionResponse({ ...tr, ...latest }), undefined)
  assert.equal(parseAnalysisResponse({ ...an, ...latest }), undefined)
})
