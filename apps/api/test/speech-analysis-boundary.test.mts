import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  MP006_PATHS,
  parseAnalysisId,
  parseAnalysisOptions,
  parseSpeechAnalysisBody,
  parseSpeechSubmitBody,
} from '../src/mp-006-contract.ts'
import { parseAnalysisResponse } from '../src/mp-006-analysis-views.ts'
import { reviewAnalysisEvidence } from './support/mp-006-analysis-fixtures.mts'
import { analysisResponseWith, sha, validAnalysis } from './support/mp-006-view-fixtures.mts'

function validAnalysisSubmit(): Record<string, unknown> {
  return {
    idempotencyKey: 'analysis-1',
    source: {
      readGrant: {
        url: 'https://storage.synthetic.test/source.wav',
        expiresAt: '2026-12-24T10:05:00.000Z',
        sha256: sha,
        byteSize: 32078,
        objectVersion: 'src-1',
      },
    },
    model: {
      purpose: 'speech.analyze',
      profileKey: 'analysis-default',
      parameters: { language_hints: ['zh'] },
    },
  }
}

test('MP-006-V 本地音频分析提交解析接受合法分析参数与边界值', () => {
  const base = validAnalysisSubmit()
  assert.deepEqual(parseSpeechAnalysisBody(base), base)
  const withOptions = {
    ...base,
    analysis: { silence: { noiseDb: -45, minDurationMs: 620 }, voice: { minVoiceMs: 250 } },
  }
  assert.deepEqual(parseSpeechAnalysisBody(withOptions), withOptions)
  const boundaries = [
    {},
    { silence: { noiseDb: -80, minDurationMs: 50 } },
    { silence: { noiseDb: -10, minDurationMs: 60000 } },
    { voice: { frameMs: 10, energyDb: -80, minVoiceMs: 20, minSilenceMs: 20, padMs: 0 } },
    { voice: { frameMs: 100, energyDb: -10, minVoiceMs: 5000, minSilenceMs: 5000, padMs: 1000 } },
  ]
  for (const analysis of boundaries) {
    assert.deepEqual(parseSpeechAnalysisBody({ ...base, analysis }), { ...base, analysis })
  }
  assert.deepEqual(parseSpeechAnalysisBody({ ...base, normalization: { sampleRate: 16000, channels: 1 } }), {
    ...base,
    normalization: { sampleRate: 16000, channels: 1 },
  })
  assert.equal(parseSpeechAnalysisBody({ ...base, contractVersion: '0.1.0' }), undefined)
})

test('MP-006-V 本地音频分析提交解析拒绝非法分析参数与未知字段', () => {
  const base = validAnalysisSubmit()
  const invalid = [
    null,
    [],
    {},
    { ...base, context: {} },
    { ...base, actorId: 'spoofed' },
    { ...base, analysis: null },
    { ...base, analysis: [] },
    { ...base, analysis: { extra: true } },
    { ...base, analysis: { silence: null } },
    { ...base, analysis: { silence: [] } },
    { ...base, analysis: { silence: { noiseDb: -81 } } },
    { ...base, analysis: { silence: { noiseDb: -9 } } },
    { ...base, analysis: { silence: { noiseDb: 'loud' } } },
    { ...base, analysis: { silence: { minDurationMs: 49 } } },
    { ...base, analysis: { silence: { minDurationMs: 60001 } } },
    { ...base, analysis: { silence: { minDurationMs: 620.5 } } },
    { ...base, analysis: { silence: { extra: true } } },
    { ...base, analysis: { voice: null } },
    { ...base, analysis: { voice: [] } },
    { ...base, analysis: { voice: { frameMs: 9 } } },
    { ...base, analysis: { voice: { frameMs: 101 } } },
    { ...base, analysis: { voice: { frameMs: 20.5 } } },
    { ...base, analysis: { voice: { energyDb: -81 } } },
    { ...base, analysis: { voice: { energyDb: -9 } } },
    { ...base, analysis: { voice: { minVoiceMs: 19 } } },
    { ...base, analysis: { voice: { minVoiceMs: 5001 } } },
    { ...base, analysis: { voice: { minSilenceMs: 19 } } },
    { ...base, analysis: { voice: { minSilenceMs: 5001 } } },
    { ...base, analysis: { voice: { padMs: -1 } } },
    { ...base, analysis: { voice: { padMs: 1001 } } },
    { ...base, analysis: { voice: { extra: true } } },
  ]
  for (const body of invalid) {
    assert.equal(parseSpeechAnalysisBody(body), undefined, JSON.stringify(body))
  }
  assert.equal(parseSpeechSubmitBody({ ...base, analysis: {} }), undefined)
  assert.equal(parseAnalysisOptions(null), undefined)
  assert.equal(parseAnalysisOptions({ silence: null }), undefined)
  assert.equal(parseAnalysisOptions({ voice: { extra: true } }), undefined)
})

test('MP-006-V 音频分析编号、路径与空动作体校验固定格式', () => {
  assert.equal(MP006_PATHS.analyses, '/v1/speech/analyses')
  assert.equal(MP006_PATHS.analysis('spa_1'), '/v1/speech/analyses/spa_1')
  assert.equal(MP006_PATHS.analysisCancel('spa_1'), '/v1/speech/analyses/spa_1/cancel')
  assert.equal(
    parseAnalysisId('spa_00000000-0000-4000-8000-000000000001'),
    'spa_00000000-0000-4000-8000-000000000001',
  )
  for (const value of ['', 'spa_', 'spc_1', 'spa_bad id', 'spa_bad/id', `spa_${'x'.repeat(125)}`, 9]) {
    assert.equal(parseAnalysisId(value), undefined, String(value))
  }
})

test('MP-006-V 音频分析响应解析保留证据并剥离额外字段', () => {
  const base = validAnalysis()
  const parsed = parseAnalysisResponse(analysisResponseWith(base))
  assert.ok(parsed)
  assert.equal(parsed.analysisId, 'spa_test_001')
  assert.equal(parsed.status, 'succeeded')
  assert.deepEqual(parsed.analysisOptions, base.analysisOptions)
  assert.ok(parsed.analysis)
  assert.equal(parsed.analysis.timeBase, 'milliseconds')
  assert.equal(parsed.analysis.silence.totalMs, 2500)
  assert.deepEqual(parsed.analysis.voice.intervals, [
    { beginMs: 0, endMs: 1560 },
    { beginMs: 3940, endMs: 5500 },
  ])
  assert.equal(parsed.analysis.voiceComparison.consistent, true)
  assert.equal(parsed.analysis.speechRate.value, 4.55)
  assert.deepEqual(parsed.analysis.review, { required: false, reasons: [] })
  const extra = parseAnalysisResponse(
    analysisResponseWith({
      ...base,
      secret: 'synthetic-secret-leak',
      sourceUrl: 'http://127.0.0.1:9/source.wav',
    }),
  )
  assert.ok(extra)
  assert.ok(!JSON.stringify(extra).includes('synthetic-secret'))
  assert.ok(!JSON.stringify(extra).includes('http://127.0.0.1:9'))
  const reviewBase = {
    ...base,
    analysis: reviewAnalysisEvidence(),
    normalizedAudio: null,
  }
  const review = parseAnalysisResponse(analysisResponseWith(reviewBase))
  assert.ok(review)
  assert.ok(review.analysis)
  assert.equal(review.analysis.speechRate.value, null)
  assert.equal(review.analysis.speechRate.effectiveMs, null)
  assert.deepEqual(review.analysis.review, { required: true, reasons: ['no_valid_voice'] })
})

type MutableEvidence = {
  schemaVersion: unknown
  timeBase: unknown
  audio: {
    original: { channels: unknown }
    normalized: { sampleRate: unknown }
  }
  silence: { intervals: unknown; totalMs: unknown }
  voice: { source: unknown; intervals: unknown; totalMs: unknown }
  localVoice: { intervals: unknown; totalMs: unknown }
  voiceComparison: {
    cloudVoiceMs: unknown
    localVoiceMs: unknown
    overlapMs: unknown
    consistent: unknown
  }
  speechRate: Record<string, unknown>
  review: unknown
}

function withEvidence(mutator: (evidence: MutableEvidence) => void): Record<string, unknown> {
  const base = validAnalysis()
  const copy = structuredClone(base)
  mutator(copy.analysis as unknown as MutableEvidence)
  return analysisResponseWith(copy)
}

test('MP-006-V 音频分析响应解析拒绝非法状态、区间与汇总证据', () => {
  const base = validAnalysis()
  const invalid: unknown[] = [
    { ...analysisResponseWith(base), contractVersion: '0.1.0' },
    { ...analysisResponseWith(base), traceId: 'bad trace' },
    analysisResponseWith({ ...base, status: 'queued' }),
    analysisResponseWith({ ...base, analysisId: 'spc_wrong_prefix' }),
    analysisResponseWith({ ...base, analysisOptions: { silence: { noiseDb: -45 } } }),
    analysisResponseWith({ ...base, source: { ...(base.source as object), sha256: 'A'.repeat(64) } }),
    withEvidence((evidence) => {
      evidence.schemaVersion = '2.0'
    }),
    withEvidence((evidence) => {
      evidence.timeBase = 'seconds'
    }),
    withEvidence((evidence) => {
      evidence.audio.normalized.sampleRate = 7999
    }),
    withEvidence((evidence) => {
      evidence.audio.original.channels = 9
    }),
    withEvidence((evidence) => {
      evidence.silence.intervals = [{ beginMs: 1500, endMs: 1500 }]
      evidence.silence.totalMs = 0
    }),
    withEvidence((evidence) => {
      evidence.voice.intervals = [
        { beginMs: 1000, endMs: 2000 },
        { beginMs: 1500, endMs: 2500 },
      ]
      evidence.voice.totalMs = 2000
    }),
    withEvidence((evidence) => {
      evidence.localVoice.totalMs = 3000
    }),
    withEvidence((evidence) => {
      evidence.voice.source = 'local'
    }),
    withEvidence((evidence) => {
      evidence.voiceComparison.cloudVoiceMs = 3000
    }),
    withEvidence((evidence) => {
      evidence.speechRate.timedWordCount = 6
    }),
    withEvidence((evidence) => {
      evidence.review = { required: true, reasons: ['guessed'] }
    }),
    withEvidence((evidence) => {
      evidence.review = { required: true, reasons: ['no_valid_voice', 'no_valid_voice'] }
    }),
  ]
  for (const payload of invalid) {
    assert.equal(parseAnalysisResponse(payload), undefined, JSON.stringify(payload))
  }
})

test('MP-006-V 音频分析响应解析拒绝虚假语速与不完整复核证据', () => {
  const fakeRate: Record<string, unknown>[] = [
    withEvidence((evidence) => {
      evidence.review = { required: true, reasons: ['no_valid_voice'] }
    }),
    withEvidence((evidence) => {
      evidence.voiceComparison.consistent = false
    }),
    withEvidence((evidence) => {
      evidence.voice.intervals = []
      evidence.voice.totalMs = 0
      evidence.voiceComparison.cloudVoiceMs = 0
      evidence.voiceComparison.overlapMs = 0
    }),
    withEvidence((evidence) => {
      evidence.speechRate.spokenCharacters = 14
    }),
    withEvidence((evidence) => {
      evidence.speechRate.timedWordCount = 4
    }),
    withEvidence((evidence) => {
      evidence.speechRate.effectiveMs = null
    }),
    withEvidence((evidence) => {
      evidence.review = { required: false, reasons: ['no_valid_voice'] }
    }),
    withEvidence((evidence) => {
      evidence.review = { required: true, reasons: [] }
    }),
    withEvidence((evidence) => {
      evidence.voice.intervals = []
      evidence.voice.totalMs = 0
      evidence.voiceComparison.cloudVoiceMs = 0
      evidence.voiceComparison.overlapMs = 0
      evidence.localVoice.intervals = []
      evidence.localVoice.totalMs = 0
      evidence.voiceComparison.localVoiceMs = 0
      evidence.speechRate = {
        value: null,
        spokenCharacters: 0,
        effectiveMs: null,
        excludedPauseMs: 0,
        wordCount: 0,
        timedWordCount: 0,
      }
      evidence.review = { required: false, reasons: [] }
    }),
  ]
  for (const payload of fakeRate) {
    assert.equal(parseAnalysisResponse(payload), undefined, JSON.stringify(payload))
  }
})
