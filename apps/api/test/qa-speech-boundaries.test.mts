import assert from 'node:assert/strict'
import { test } from 'node:test'
import { studioEditorSubtitles } from '../src/book-creation-enroll-subtitles.ts'
import { alignScript, buildSrt } from '../src/books/studio.ts'
import { restorePunctuation } from '../src/jm/punctuation.ts'
import { assessSpeech, jmSilenceSettingsOf, openingActivitySecondsOf } from '../src/jm/speech-review.ts'
import { repeatedTenSecondTimeline } from './support/jm-004-transcription-fixtures.mts'

test('JM-004 / JM-013 重复短句第二遍少一个末字，补标点和繁简归一后仍需复核', () => {
  const preview = restorePunctuation('开门吗开门', {
    segments: [
      { text: '开门吗', startMs: 100, endMs: 900 },
      { text: '开门', startMs: 1800, endMs: 2350 },
    ],
  })
  assert.equal(preview.text, '开门吗。开门。')
  assert.deepEqual(
    preview.changes.map(({ position, startMs, endMs }) => [position, startMs, endMs]),
    [
      [3, 100, 900],
      [6, 1800, 2350],
    ],
  )
  const review = assessSpeech('開門嗎？開門嗎？', preview.text, 2.4, [])
  assert.equal(review.status, 'review')
  assert.equal(review.normalized_text, '开门吗开门')
  assert.equal(review.coverage, 0.833)
  assert.equal(review.tail_coverage, 0.833)
  assert.deepEqual(review.missed_words, ['吗'])
  assert.deepEqual(review.reasons, ['识别内容与台词差异较大，可能存在漏词或未完整说出'])
})

test('JM-013 跨片头的静音扣除动作后只剩 1499ms，后续独立的 1500ms 仍需复核', () => {
  const opening = openingActivitySecondsOf('【先动作后讲话】开头0—3秒，人物走入')
  const review = assessSpeech(
    '請進。',
    '请进',
    8,
    [
      [0.75, 4.499],
      [5.25, 6.75],
    ],
    opening,
  )
  assert.equal(review.status, 'review')
  assert.deepEqual(review.silences, [[5.25, 6.75]])
  assert.deepEqual(review.reasons, ['发现超过1.5秒的静音，需检查是否停顿过长'])
})

test('JM-013 静音回执混入起止倒置的区间时拒绝整组证据', () => {
  const silence = {
    noiseDb: -40,
    minDurationMs: 1500,
    intervals: [
      { beginMs: 750, endMs: 4499 },
      { beginMs: 6750, endMs: 5250 },
    ],
  }
  assert.equal(jmSilenceSettingsOf({ silence }), null)
})

test('CY-011 / CY-015 重复旁白末词后仍有尾音，SRT 和入工程字幕均覆盖最后一帧', () => {
  const timeline = repeatedTenSecondTimeline()
  // 末词止于 9.720 秒，旁白止于 9.741 秒，30 fps 下需保留第 293 帧。
  const aligned = alignScript(timeline.simplifiedText, timeline, 9.741)
  assert.ok(aligned.ok)
  const { captions, frames } = aligned.value
  assert.equal(frames, 293)
  assert.equal(
    buildSrt(captions),
    '1\n00:00:00,000 --> 00:00:02,400\n今天天气很好,\n\n' +
      '2\n00:00:02,400 --> 00:00:05,767\n我们一起去公园散步。\n\n' +
      '3\n00:00:05,767 --> 00:00:07,400\n今天天气很好,\n\n' +
      '4\n00:00:07,400 --> 00:00:09,767\n我们一起去公园散步。\n',
  )
  assert.deepEqual(studioEditorSubtitles({ captions, sourceFps: 30, targetFps: 25, frameCount: 244 }), [
    { fromFrame: 0, toFrame: 60, text: '今天天气很好,' },
    { fromFrame: 60, toFrame: 144, text: '我们一起去公园散步。' },
    { fromFrame: 144, toFrame: 185, text: '今天天气很好,' },
    { fromFrame: 185, toFrame: 244, text: '我们一起去公园散步。' },
  ])
})
