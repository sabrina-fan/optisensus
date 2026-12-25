import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSpeechSynthesisBody, parseSynthesisId } from '../src/mp-006-contract.ts'
import { parseSynthesisResponse } from '../src/mp-006-views.ts'
import { synthesisResponseWith, validSynthesis } from './support/mp-006-view-fixtures.mts'

function validSynthesisRequest(): Record<string, unknown> & {
  synthesis: Record<string, unknown>
  model: Record<string, unknown>
} {
  return {
    idempotencyKey: 'synthesis-1',
    synthesis: {
      text: '你好，世界',
      voice: 'authorized-voice-a',
      rate: 1.25,
    },
    model: {
      purpose: 'speech.synthesize',
      profileKey: 'synthesis-default',
      parameters: {},
    },
  }
}

test('MP-006 合成请求解析接受文本、授权音色、语速与模型字段', () => {
  const valid = validSynthesisRequest()
  assert.deepEqual(parseSpeechSynthesisBody(valid), valid)
  const omittedRate = validSynthesisRequest()
  delete omittedRate.synthesis.rate
  assert.deepEqual(parseSpeechSynthesisBody(omittedRate), omittedRate)
  assert.deepEqual(parseSpeechSynthesisBody({ ...valid, synthesis: { ...valid.synthesis, rate: 0.5 } }), {
    ...valid,
    synthesis: { ...valid.synthesis, rate: 0.5 },
  })
  assert.ok(
    parseSpeechSynthesisBody({ ...valid, synthesis: { ...valid.synthesis, text: '字'.repeat(2000) } }),
  )
  assert.ok(
    parseSpeechSynthesisBody({ ...valid, synthesis: { ...valid.synthesis, text: '😀'.repeat(2000) } }),
  )
  assert.ok(
    parseSpeechSynthesisBody({
      ...valid,
      synthesis: { ...valid.synthesis, text: `${'😀'.repeat(1999)}a` },
    }),
  )
})

test('MP-006 合成请求解析拒绝越界文本、非法字段与夹带', () => {
  const valid = validSynthesisRequest()
  const variants: unknown[] = [
    null,
    [],
    {},
    { ...valid, contractVersion: '0.2.0' },
    { ...valid, actorId: 'spoofed' },
    { ...valid, namespace: 'spoofed' },
    { ...valid, secret: 'synthetic-secret' },
    { ...valid, idempotencyKey: 'bad key' },
    { ...valid, idempotencyKey: 'x'.repeat(129) },
    { ...valid, synthesis: null },
    { ...valid, synthesis: { ...valid.synthesis, text: '' } },
    { ...valid, synthesis: { ...valid.synthesis, text: '字'.repeat(2001) } },
    { ...valid, synthesis: { ...valid.synthesis, text: '😀'.repeat(2001) } },
    { ...valid, synthesis: { ...valid.synthesis, voice: '' } },
    { ...valid, synthesis: { ...valid.synthesis, voice: 'bad voice' } },
    { ...valid, synthesis: { ...valid.synthesis, rate: 0.49 } },
    { ...valid, synthesis: { ...valid.synthesis, rate: 2.01 } },
    { ...valid, synthesis: { ...valid.synthesis, rate: '1' } },
    { ...valid, synthesis: { ...valid.synthesis, extra: true } },
    { ...valid, model: { ...valid.model, purpose: '1bad' } },
    { ...valid, model: { ...valid.model, profileKey: 'bad key' } },
    { ...valid, model: { ...valid.model, parameters: [] } },
    { ...valid, model: { ...valid.model, secret: 'synthetic-secret' } },
    { ...valid, model: { ...valid.model, extra: true } },
    { idempotencyKey: 'missing', model: valid.model },
  ]
  for (const body of variants) {
    assert.equal(parseSpeechSynthesisBody(body), undefined, JSON.stringify(body))
  }
})

test('MP-006 合成编号解析固定格式并拒绝非法标识', () => {
  assert.equal(
    parseSynthesisId('syn_00000000-0000-4000-8000-000000000001'),
    'syn_00000000-0000-4000-8000-000000000001',
  )
  for (const value of ['', 'syn_', 'spc_1', 'syn_bad id', 'syn_bad/id', `syn_${'x'.repeat(125)}`, 9]) {
    assert.equal(parseSynthesisId(value), undefined, String(value))
  }
})

test('MP-006 合成响应解析校验音色、音频归档与字符计量并剥离额外字段', () => {
  const base = validSynthesis()
  const parsed = parseSynthesisResponse(synthesisResponseWith(base))
  assert.ok(parsed)
  assert.equal(parsed.synthesisId, 'syn_test_001')
  assert.equal(parsed.status, 'succeeded')
  assert.equal(parsed.voice, 'authorized-voice-a')
  assert.equal(parsed.rate, 1.25)
  assert.deepEqual(parsed.metering, { characters: 5, providerCharacters: 5 })
  assert.equal(parsed.audio?.versionId, 'av_tts_1')
  assert.equal(parsed.audio?.format, 'wav')
  assert.equal(parsed.audio?.contentType, 'audio/wav')
  const extra = parseSynthesisResponse(
    synthesisResponseWith({
      ...base,
      secret: 'synthetic-secret-leak',
      sourceUrl: 'http://127.0.0.1:9/source.wav',
      audio: { ...(base.audio as object), url: 'http://127.0.0.1:9/audio.wav' },
    }),
  )
  assert.ok(extra)
  assert.ok(!JSON.stringify(extra).includes('synthetic-secret'))
  assert.ok(!JSON.stringify(extra).includes('http://127.0.0.1:9'))
  const pending = parseSynthesisResponse(
    synthesisResponseWith({
      ...base,
      status: 'synthesizing',
      modelInvocationId: null,
      audio: null,
      metering: { characters: 5, providerCharacters: null },
      completedAt: null,
    }),
  )
  assert.ok(pending)
  assert.equal(pending.audio, null)
  assert.equal(pending.metering.providerCharacters, null)
  const failed = parseSynthesisResponse(
    synthesisResponseWith({
      ...base,
      status: 'failed',
      audio: null,
      error: { code: 'SPEECH_VOICE_UNAVAILABLE', retryable: false },
    }),
  )
  assert.ok(failed)
  assert.deepEqual(failed.error, { code: 'SPEECH_VOICE_UNAVAILABLE', retryable: false })
})

test('MP-006 合成响应解析拒绝越界字段、非法音频配对、计量与契约版本', () => {
  const base = validSynthesis()
  const audio = base.audio as Record<string, unknown>
  const invalidVariants: unknown[] = [
    { ...synthesisResponseWith(base), contractVersion: '0.1.0' },
    { ...synthesisResponseWith(base), traceId: 'bad trace' },
    synthesisResponseWith({ ...base, status: 'queued' }),
    synthesisResponseWith({ ...base, synthesisId: 'spc_1' }),
    synthesisResponseWith({ ...base, voice: 'bad voice' }),
    synthesisResponseWith({ ...base, rate: 0.49 }),
    synthesisResponseWith({ ...base, rate: 2.01 }),
    synthesisResponseWith({ ...base, text: '' }),
    synthesisResponseWith({ ...base, audio: { ...audio, format: 'ogg' } }),
    synthesisResponseWith({ ...base, audio: { ...audio, format: 'mp3' } }),
    synthesisResponseWith({ ...base, audio: { ...audio, contentType: 'audio/ogg' } }),
    synthesisResponseWith({ ...base, audio: { ...audio, sha256: 'A'.repeat(64) } }),
    synthesisResponseWith({ ...base, audio: { ...audio, byteSize: 0 } }),
    synthesisResponseWith({ ...base, audio: { ...audio, durationPts: 0 } }),
    synthesisResponseWith({ ...base, audio: { ...audio, codec: '' } }),
    synthesisResponseWith({ ...base, metering: { characters: 0, providerCharacters: null } }),
    synthesisResponseWith({ ...base, metering: { characters: 5, providerCharacters: -1 } }),
    synthesisResponseWith({ ...base, metering: { characters: 5 } }),
    synthesisResponseWith({ ...base, parameters: [] }),
    synthesisResponseWith({ ...base, error: { code: 'X', retryable: 'no' } }),
  ]
  for (const payload of invalidVariants) {
    assert.equal(parseSynthesisResponse(payload), undefined, JSON.stringify(payload))
  }
})
