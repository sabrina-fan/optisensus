import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeReviewText } from '../src/jm/opencc.ts'
import {
  JM_REVIEW_POLICY,
  assessSpeech,
  jmSilenceSettingsOf,
  openingActivitySecondsOf,
  parseReviewOptions,
  pitchNotice,
  validateJmSilenceEcho,
  voicedPitch,
} from '../src/jm/speech-review.ts'

const LINE = '今天天气很好我们一起去公园散步'

function sine(frequency: number, seconds: number, rate = 16000): Float32Array {
  const size = Math.floor(seconds * rate)
  const samples = new Float32Array(size)
  for (let index = 0; index < size; index += 1) {
    samples[index] = 0.5 * Math.sin((2 * Math.PI * frequency * index) / rate)
  }
  return samples
}

test('OpenCC 在 Linux 同样统一繁简，并保留异体字映射且不等价任意同音字', () => {
  assert.equal(normalizeReviewText('今天天氣很好,我們一起去公園散步'), '今天天气很好我们一起去公园散步')
  assert.equal(normalizeReviewText('妳後壹贰叁肆伍陆柒捌玖拾佰仟'), '你后一二三四五六七八九十百千')
  assert.equal(normalizeReviewText('ＡＢＣ 123，測試！'), 'abc123测试')
  assert.notEqual(normalizeReviewText('在'), normalizeReviewText('再'))
  const assessment = assessSpeech(
    '今天天氣很好,我們一起去公園散步',
    '今天天气很好，我们一起去公园散步。',
    4.2,
    [],
  )
  assert.equal(assessment.status, 'passed')
  assert.equal(assessment.coverage, 1)
  assert.equal(assessment.tail_coverage, 1)
  assert.equal(assessment.normalized_text, '今天天气很好我们一起去公园散步')
  assert.deepEqual(assessment.missed_words, [])
})

test('OpenCC 复核归一化与中台 MP-006 使用同一 tw2s 语义', () => {
  assert.equal(
    normalizeReviewText('祢祇要覆查、覆議，別把影片的字幕覆蓋。'),
    '你只要复查复议别把影片的字幕覆盖',
  )
  assert.equal(normalizeReviewText('「ＡＢＣ １２３，妳為甚麼要覆核壹次？」🎙️'), 'abc123你为什么要复核一次')
  assert.equal(normalizeReviewText('覆寫、傾覆、回覆、答覆、反覆'), '覆写倾覆回复答复反复')
})

test('漏四字但无长停顿：覆盖率与结尾复核并标记漏词', () => {
  const result = assessSpeech(LINE, '今天天气很好我们一起去', 3.2, [])
  assert.equal(result.status, 'review')
  assert.ok(result.coverage < 0.85)
  assert.ok(result.tail_coverage < 0.7)
  assert.ok(result.reasons.includes('识别内容与台词差异较大，可能存在漏词或未完整说出'))
  assert.ok(result.reasons.includes('未可靠识别出结尾台词，需检查是否被截断'))
  assert.ok(!result.reasons.some((reason) => reason.includes('静音')))
  assert.deepEqual(result.missed_words, ['公园散步'])
  assert.equal(result.assessment_version, 3)
  assert.equal(result.note, '本地识别初筛；口型、音色及识别歧义仍需试听检查')
})

test('长静音但台词完整进入复核，1.49 秒通过、1.50 秒复核', () => {
  const long = assessSpeech(LINE, LINE, 8, [[4.68, 6.88]])
  assert.equal(long.coverage, 1)
  assert.equal(long.tail_coverage, 1)
  assert.equal(long.status, 'review')
  assert.deepEqual(long.reasons, ['发现超过1.5秒的静音，需检查是否停顿过长'])
  assert.deepEqual(long.silences, [[4.68, 6.88]])
  assert.equal(assessSpeech(LINE, LINE, 4, [[0, 1.49]]).status, 'passed')
  const edge = assessSpeech(LINE, LINE, 4, [[0, 1.5]])
  assert.equal(edge.status, 'review')
  assert.deepEqual(edge.silences, [[0, 1.5]])
})

test('开头动作豁免仅覆盖计划动作窗口，后续或越界静音仍需复核', () => {
  assert.equal(assessSpeech(LINE, LINE, 8, [[0, 2.9]], 3).status, 'passed')
  const beyond = assessSpeech(LINE, LINE, 8, [[0.5, 4.5]], 3)
  assert.equal(beyond.status, 'review')
  assert.deepEqual(beyond.silences, [[3, 4.5]])
  assert.equal(beyond.opening_activity_seconds, 3)
  assert.equal(openingActivitySecondsOf('【先动作后讲话】开头0—4秒，人物走入'), 4)
  assert.equal(openingActivitySecondsOf('【先动作后讲话】开头0—3秒'), 3)
  assert.equal(openingActivitySecondsOf('【先动作后讲话】开头0—5秒'), 0)
  assert.equal(openingActivitySecondsOf('普通提示'), 0)
  const clamped = assessSpeech(LINE, LINE, 2, [[0.5, 3.8]], 10)
  assert.equal(clamped.opening_activity_seconds, 2)
  assert.equal(clamped.status, 'review')
  assert.deepEqual(clamped.silences, [[2, 3.8]])
})

test('JM 静音检测固定 -40dB/1500ms，拒绝 CY 阈值与非法参数', () => {
  assert.deepEqual(JM_REVIEW_POLICY.silence, { noiseDb: -40, minDurationMs: 1500 })
  assert.equal(JM_REVIEW_POLICY.gapThresholdMs, 1500)
  assert.equal(JM_REVIEW_POLICY.assessmentVersion, 3)
  assert.equal(validateJmSilenceEcho({ noiseDb: -40, minDurationMs: 1500 }), true)
  assert.equal(validateJmSilenceEcho({ noiseDb: -45, minDurationMs: 620 }), false)
  assert.equal(validateJmSilenceEcho({ noiseDb: -40, minDurationMs: 620 }), false)
  assert.equal(validateJmSilenceEcho({ noiseDb: -45, minDurationMs: 1500 }), false)
  assert.equal(validateJmSilenceEcho({ noiseDb: Number.NaN, minDurationMs: 1500 }), false)
  assert.equal(jmSilenceSettingsOf({ analysis: { silence: { noiseDb: -40, minDurationMs: 1500 } } }), null)
  assert.deepEqual(
    jmSilenceSettingsOf({
      silence: {
        noiseDb: -40,
        minDurationMs: 1500,
        intervals: [{ beginMs: 1500, endMs: 4000 }],
        totalMs: 2500,
      },
    }),
    { noiseDb: -40, minDurationMs: 1500, intervals: [{ beginMs: 1500, endMs: 4000 }] },
  )
  assert.equal(
    jmSilenceSettingsOf({
      silence: { noiseDb: -45, minDurationMs: 620, intervals: [], totalMs: 0 },
    }),
    null,
  )
  assert.deepEqual(parseReviewOptions({ modelProfileKey: 'speech-primary' }), {
    ok: true,
    value: { modelProfileKey: 'speech-primary', modelParameters: {}, analysisProfileKey: null },
  })
  for (const invalid of [
    {},
    { modelProfileKey: 'bad/key' },
    { modelProfileKey: 'speech-primary', noiseDb: -45 },
    { modelProfileKey: 'speech-primary', minDurationMs: 620 },
    { modelProfileKey: 'speech-primary', analysisProfileKey: '../x' },
    { modelProfileKey: 'speech-primary', modelParameters: [] },
    { modelProfileKey: 'speech-primary', threshold: 1500 },
  ]) {
    assert.equal(parseReviewOptions(invalid).ok, false, JSON.stringify(invalid))
  }
  const forged = parseReviewOptions({ modelProfileKey: 'speech-primary', workspaceId: 'ws-forged' })
  assert.equal(!forged.ok && forged.tampered, true)
})

test('音高估计仅按 16k 单声道处理并保持原版偏差提示阈值', () => {
  assert.ok(Math.abs((voicedPitch(sine(180, 2.4), 16000) ?? 0) - 180) <= 8)
  assert.ok(Math.abs((voicedPitch(sine(125, 2.4), 16000) ?? 0) - 125) <= 8)
  assert.equal(voicedPitch(new Float32Array(100), 16000), null)
  assert.equal(voicedPitch(sine(180, 2.4, 48000), 48000), null)
  assert.equal(voicedPitch(new Float32Array(16000), 16000), null)
  const reference = voicedPitch(sine(180, 2.4), 16000)
  assert.ok(reference !== null)
  assert.equal(pitchNotice(125, reference), '本段常用音区较参考音频明显偏低，建议对比试听音色。')
  assert.equal(pitchNotice(240, reference), '本段常用音区较参考音频明显偏高，建议对比试听音色。')
  assert.equal(pitchNotice(160, reference), '')
  assert.equal(pitchNotice(180, reference), '')
  assert.equal(pitchNotice(210, reference), '')
  assert.equal(pitchNotice(null, reference), '')
  assert.equal(pitchNotice(125, null), '')
  assert.equal(pitchNotice(125, reference, 240), '本段常用音区较参考音频明显偏低，建议对比试听音色。')
})
