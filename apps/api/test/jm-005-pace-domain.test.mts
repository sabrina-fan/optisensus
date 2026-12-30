import { naturalPace } from '../src/jm/pace-words.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jmFailureStatus } from '../src/jm/errors.ts'
import { buildPaceProfile, buildPaceSnapshot, paceIdempotencyKey } from '../src/jm/pace-calibration.ts'
import type { SpeechAnalysisView } from '../src/mp-006-analysis-views.ts'

function errorOf(run: () => unknown): Error {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof Error)
    return error
  }
  throw new Error('预期抛出错误')
}

function baseEvidence(): NonNullable<SpeechAnalysisView['analysis']> {
  return {
    schemaVersion: '1.0',
    timeBase: 'milliseconds',
    audio: {
      original: { formatName: 'wav', sampleRate: 44_100, channels: 2, durationMs: 6000 },
      normalized: { sampleRate: 16_000, channels: 1, durationMs: 6000 },
    },
    silence: {
      noiseDb: -45,
      minDurationMs: 620,
      intervals: [{ beginMs: 1500, endMs: 4000 }],
      totalMs: 2500,
    },
    voice: {
      source: 'model',
      intervals: [
        { beginMs: 0, endMs: 1560 },
        { beginMs: 3940, endMs: 5500 },
      ],
      totalMs: 3120,
    },
    localVoice: {
      frameMs: 20,
      energyDb: -40,
      minVoiceMs: 160,
      minSilenceMs: 250,
      padMs: 60,
      intervals: [
        { beginMs: 0, endMs: 1560 },
        { beginMs: 3940, endMs: 5500 },
      ],
      totalMs: 3120,
    },
    voiceComparison: { overlapMs: 3120, cloudVoiceMs: 3120, localVoiceMs: 3120, consistent: true },
    speechRate: {
      value: 4.55,
      spokenCharacters: 15,
      effectiveMs: 3300,
      excludedPauseMs: 2200,
      wordCount: 5,
      timedWordCount: 5,
    },
    review: { required: false, reasons: [] },
  }
}

function speechView(overrides: Partial<SpeechAnalysisView> = {}): SpeechAnalysisView {
  return {
    analysisId: 'ana_sim_1',
    usageId: 'usage_jm_pace_001',
    status: 'succeeded',
    cancelRequested: false,
    purpose: 'speech.analyze',
    profileKey: 'analysis-default',
    parameters: { language_hints: ['zh'] },
    source: { objectVersion: 'av-1', sha256: 'a'.repeat(64), byteSize: 100 },
    normalization: { format: 'wav', sampleRate: 16_000, channels: 1 },
    analysisOptions: {
      silence: { noiseDb: -45, minDurationMs: 620 },
      voice: { frameMs: 20, energyDb: -40, minVoiceMs: 160, minSilenceMs: 250, padMs: 60 },
    },
    normalizedAudio: {
      versionId: 'nav-1',
      format: 'wav',
      contentType: 'audio/wav',
      sha256: 'b'.repeat(64),
      byteSize: 120,
      durationPts: 6000,
      timeBaseNumerator: 1,
      timeBaseDenominator: 1000,
    },
    normalizationExecutionId: 'run-1',
    modelInvocationId: 'inv-1',
    analysis: baseEvidence(),
    error: null,
    createdAt: '2026-12-24T00:00:00.000Z',
    updatedAt: '2026-12-24T00:00:01.000Z',
    completedAt: '2026-12-24T00:00:01.000Z',
    ...overrides,
  }
}

test('参考音频语速按 MP-006 证据生成校准档案并保留可核验快照', () => {
  const view = speechView()
  const profile = buildPaceProfile(view)
  assert.deepEqual(profile, {
    speed: 4.55,
    sample_seconds: 3.3,
    spoken_characters: 15,
    source: '参考音频自然语速',
    note: '已排除明显长停顿；参考音频内容不作为台词',
    analysis_id: 'ana_sim_1',
    profile_key: 'analysis-default',
  })
  const snapshot = buildPaceSnapshot(view)
  assert.equal(snapshot.analysis_id, 'ana_sim_1')
  assert.equal(snapshot.profile_key, 'analysis-default')
  assert.deepEqual(snapshot.evidence, view.analysis)
  assert.ok(!JSON.stringify(snapshot).includes('av-1'))
  assert.ok(!JSON.stringify(snapshot).includes('b'.repeat(64)))
})

test('无有效人声、口播过短、语速异常与分析失败均给出明确中文提示', () => {
  const evidence = baseEvidence()
  const noVoiceEvidence = {
    ...evidence,
    voice: { source: 'model' as const, intervals: [], totalMs: 0 },
    localVoice: { ...evidence.localVoice, intervals: [], totalMs: 0 },
    voiceComparison: { overlapMs: 0, cloudVoiceMs: 0, localVoiceMs: 0, consistent: true },
    speechRate: {
      value: null,
      spokenCharacters: 0,
      effectiveMs: null,
      excludedPauseMs: 0,
      wordCount: 0,
      timedWordCount: 0,
    },
    review: { required: true, reasons: ['no_valid_voice' as const] },
  }
  const noVoice = errorOf(() => buildPaceProfile(speechView({ analysis: noVoiceEvidence })))
  assert.match(noVoice.message, /未检测到有效人声/u)

  const shortEvidence = {
    ...evidence,
    speechRate: { ...evidence.speechRate, value: null, spokenCharacters: 5, effectiveMs: null },
    review: { required: true, reasons: ['insufficient_spoken_characters' as const] },
  }
  assert.match(
    errorOf(() => buildPaceProfile(speechView({ analysis: shortEvidence }))).message,
    /清晰口播太短/u,
  )

  const fastEvidence = {
    ...evidence,
    speechRate: { ...evidence.speechRate, value: 8.2 },
  }
  assert.match(
    errorOf(() => buildPaceProfile(speechView({ analysis: fastEvidence }))).message,
    /无法可靠估算参考语速/u,
  )
  assert.match(
    errorOf(() => buildPaceProfile(speechView({ status: 'failed', analysis: null }))).message,
    /语音分析/u,
  )
  assert.equal(jmFailureStatus('JM_NO_VALID_VOICE'), 422)
  assert.ok(jmFailureStatus('JM_PLAN_FAILED') >= 400)
  assert.ok(jmFailureStatus('JM_SEGMENTS_INVALID') >= 400)
  assert.ok(jmFailureStatus('JM_PACE_MEASURE_FAILED') >= 500)
})

test('语速分析幂等键在未知提交结果时保持稳定，确定失败、版本或音色变化时更新', () => {
  const digest = 'a'.repeat(64)
  const initial = paceIdempotencyKey('jmt_same', 1, digest, [])
  assert.match(initial, /^jm_pace_/u)
  assert.ok(initial.length <= 128)
  assert.equal(paceIdempotencyKey('jmt_same', 1, digest, [{ id: 'jmpm_unknown', analysisId: null }]), initial)
  const rejectedKey = paceIdempotencyKey('jmt_same', 1, digest, [
    { id: 'jmpm_unknown', analysisId: null },
    { id: 'jmpm_rejected', analysisId: 'spa_sim_1' },
  ])
  assert.notEqual(rejectedKey, initial)
  assert.notEqual(paceIdempotencyKey('jmt_same', 2, digest, []), initial)
  assert.notEqual(paceIdempotencyKey('jmt_same', 1, 'b'.repeat(64), []), initial)
})

test('百炼校速按有效词计字，长停顿仅保留 300 毫秒，区间边界先判断再舍入', () => {
  const word = (text: string, beginMs: number, endMs: number) => ({ text, beginMs, endMs, timingGap: false })
  const first = word('甲乙丙丁戊己庚辛', 500, 2000)
  const second = '壹贰叁ＡＢ１２！'
  assert.deepEqual(naturalPace([first, word('，', 2150, 2500), word(second, 4000, 5500)]), {
    spokenCharacters: 15,
    wordCount: 3,
    timedWordCount: 2,
    effectiveMs: 3300,
    excludedPauseMs: 1700,
    value: 4.55,
  })
  assert.equal(naturalPace([first, word(second, 3500, 5000)]).effectiveMs, 4500)
  assert.equal(naturalPace([first, word(second, 3501, 5001)]).effectiveMs, 3300)
  assert.equal(naturalPace([first, word(second, 1500, 3000)]).value, 6)
  const timed = (n: number, ms: number) => [word('字'.repeat(n), 0, ms)]
  assert.equal(naturalPace(timed(15, 6000)).value, 2.5)
  assert.equal(naturalPace(timed(21, 3000)).value, 7)
  for (const words of [[], timed(14, 3000)])
    assert.throws(() => naturalPace(words), { code: 'JM_NO_VALID_VOICE' })
  for (const words of [
    timed(15, 6001),
    timed(21, 2999),
    timed(15, 80),
    [first, word(second, 400, 4200)],
    [first, { ...word(second, 2100, 4000), beginMs: null, timingGap: true }],
  ])
    assert.throws(() => naturalPace(words), { code: 'JM_PACE_UNRELIABLE' })
})
