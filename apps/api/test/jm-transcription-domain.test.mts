import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PUNCTUATION_REASON_ADDED,
  PUNCTUATION_REASON_PERIOD,
  PUNCTUATION_PREVIEW_NOTE,
  PUNCTUATION_WARNING_GARBLED,
  PUNCTUATION_WARNING_UNRELIABLE,
  restorePunctuation,
  stripEditablePunctuation,
} from '../src/jm/punctuation.ts'
import { TRANSCRIPTION_BASE_NOTE, buildTranscriptionOutcome } from '../src/jm/transcription-outcome.ts'
import { JmError } from '../src/jm/errors.ts'
import {
  repeatedReviewTimeline,
  repeatedTenSecondTimeline,
} from './support/jm-004-transcription-fixtures.mts'

test('标点恢复仅调整标点、不改动词句并保留两遍重复台词', () => {
  const input = '今天天气很好,我们一起去公园散步。'
  const result = restorePunctuation(input)
  assert.equal(result.text, '今天天气很好，我们一起去公园散步。')
  assert.equal(result.changed, true)
  assert.equal(result.note, PUNCTUATION_PREVIEW_NOTE)
  assert.equal(result.warning, null)
  assert.equal(stripEditablePunctuation(result.text), stripEditablePunctuation(input))
  assert.deepEqual(result.changes, [
    { position: 6, from: ',', to: '，', startMs: null, endMs: null, reason: PUNCTUATION_REASON_ADDED },
  ])

  const repeated = `${input}\n${input}`
  const twice = restorePunctuation(repeated)
  assert.equal(twice.text, `今天天气很好，我们一起去公园散步。\n今天天气很好，我们一起去公园散步。`)
  assert.equal(stripEditablePunctuation(twice.text), stripEditablePunctuation(repeated))
  assert.equal(twice.text.split('今天天气很好').length - 1, 2)
  assert.deepEqual(
    twice.changes.map((change) => change.position),
    [6, 6 + input.length + 1],
  )
  const unchanged = restorePunctuation('今天天气很好，我们一起去公园散步。')
  assert.equal(unchanged.changed, false)
  assert.equal(unchanged.text, '今天天气很好，我们一起去公园散步。')
  assert.equal(unchanged.note, '')
})

test('短句补句号、句末逗号转句号，长逗号超容量转句号', () => {
  const short = restorePunctuation('你好世界')
  assert.equal(short.text, '你好世界。')
  assert.deepEqual(short.changes, [
    { position: 4, from: '', to: '。', startMs: null, endMs: null, reason: PUNCTUATION_REASON_ADDED },
  ])
  const trailing = restorePunctuation('今天天气很好，')
  assert.equal(trailing.text, '今天天气很好。')
  assert.deepEqual(trailing.changes, [
    { position: 6, from: '，', to: '。', startMs: null, endMs: null, reason: PUNCTUATION_REASON_PERIOD },
  ])

  const longClause = `${'甲'.repeat(31)}，乙`
  const cut = restorePunctuation(longClause, { speed: 1 })
  assert.equal(cut.text, `${'甲'.repeat(31)}。乙。`)
  assert.equal(stripEditablePunctuation(cut.text), stripEditablePunctuation(longClause))
  assert.equal(cut.changes[0]?.from, '，')
  assert.equal(cut.changes[0]?.to, '。')
  assert.equal(cut.changes[0]?.reason, PUNCTUATION_REASON_PERIOD)
  assert.equal(cut.changes[0]?.position, 31)
})

test('长段无标点无空白保留原文并提示复核，有空白按空白补标点', () => {
  const unsplit = '甲'.repeat(15)
  const warning = restorePunctuation(unsplit)
  assert.equal(warning.text, unsplit)
  assert.equal(warning.changed, false)
  assert.equal(warning.warning, PUNCTUATION_WARNING_UNRELIABLE)
  assert.equal(warning.note, PUNCTUATION_WARNING_UNRELIABLE)
  assert.deepEqual(warning.changes, [])

  const spaced = `${'甲'.repeat(8)} ${'乙'.repeat(8)}`
  const restored = restorePunctuation(spaced)
  assert.equal(restored.text, `${'甲'.repeat(8)}， ${'乙'.repeat(8)}。`)
  assert.equal(restored.warning, null)
  assert.equal(stripEditablePunctuation(restored.text), stripEditablePunctuation(spaced))
  assert.deepEqual(
    restored.changes.map((change) => [change.from, change.to]),
    [
      ['', '，'],
      ['', '。'],
    ],
  )
})

test('乱码、异常标点和控制字符不继续叠加标点，保留原稿', () => {
  for (const broken of ['你好\uFFFD世界', '你好,,,世界', '你好，，，世界', '你\u0007好', '你好〃世界']) {
    const result = restorePunctuation(broken)
    assert.equal(result.text, broken, broken)
    assert.equal(result.changed, false, broken)
    assert.equal(result.warning, PUNCTUATION_WARNING_GARBLED, broken)
    assert.deepEqual(result.changes, [], broken)
  }
})

test('分段标点变更继承分段回听时间并保留跨段空白', () => {
  const script = '第一段,继续\n第二段'
  const result = restorePunctuation(script, {
    speed: 4,
    segments: [{ text: script, startMs: 1000, endMs: 3500 }],
  })
  assert.equal(result.text, '第一段，继续\n第二段。')
  assert.equal(stripEditablePunctuation(result.text), stripEditablePunctuation(script))
  assert.deepEqual(result.changes, [
    { position: 3, from: ',', to: '，', startMs: 1000, endMs: 3500, reason: PUNCTUATION_REASON_ADDED },
    { position: 10, from: '', to: '。', startMs: 1000, endMs: 3500, reason: PUNCTUATION_REASON_ADDED },
  ])

  const twoSegments = '第一段,继续第二段'
  const split = restorePunctuation(twoSegments, {
    segments: [
      { text: '第一段,继续', startMs: 100, endMs: 900 },
      { text: '第二段', startMs: 2000, endMs: 2800 },
    ],
  })
  assert.equal(split.text, '第一段，继续。第二段。')
  assert.deepEqual(
    split.changes.map((change) => [change.position, change.startMs, change.endMs]),
    [
      [3, 100, 900],
      [6, 100, 900],
      [10, 2000, 2800],
    ],
  )
})

test('10 秒重复口播保留两遍台词、原文、简繁、时间与异常复习提示', () => {
  const now = new Date('2026-12-24T08:00:00.000Z')
  const outcome = buildTranscriptionOutcome({
    timeline: repeatedTenSecondTimeline(),
    speed: 1,
    existingScript: '旧校订稿',
    existingBackups: [],
    now,
    backupHex: 'abcdef',
  })
  const line = '今天天气很好，我们一起去公园散步。'
  assert.equal(outcome.originalText, `${line}${line}`)
  assert.equal(outcome.originalText.split('今天天气很好').length - 1, 2)
  assert.equal(outcome.beforePunctuation.split(',').length - 1, 2)
  assert.ok(!outcome.beforePunctuation.includes('，'))
  assert.ok(outcome.rawText.includes('今天天氣很好,我們一起去公園散步。'))
  assert.equal(outcome.scriptToSave, outcome.originalText)
  assert.equal(outcome.segments.length, 2)
  assert.deepEqual(
    outcome.segments.map((segment) => [segment.beginMs, segment.endMs]),
    [
      [0, 4280],
      [5760, 9720],
    ],
  )
  assert.equal(outcome.reviewCount, 2)
  const first = outcome.segments[0]
  assert.ok(first)
  assert.equal(first.needsReview, true)
  assert.ok(first.reasons.includes('部分词语把握较低'))
  assert.ok(first.reasons.includes(PUNCTUATION_REASON_ADDED))
  assert.deepEqual(first.uncertainWords, ['公园'])
  const second = outcome.segments[1]
  assert.ok(second)
  assert.equal(second.needsReview, true)
  assert.deepEqual(second.reasons, [PUNCTUATION_REASON_ADDED])
  assert.deepEqual(second.uncertainWords, [])
  assert.deepEqual(
    outcome.punctuationChanges.map((change) => [change.position, change.from, change.to, change.startMs]),
    [
      [6, ',', '，', 0],
      [23, ',', '，', 5760],
    ],
  )
  assert.equal(outcome.note, TRANSCRIPTION_BASE_NOTE)
  assert.deepEqual(outcome.timelineSummary, {
    schemaVersion: '1.0',
    sentenceCount: 2,
    wordCount: 16,
    gapCount: 0,
    repeatedLinesPreserved: true,
  })
  assert.deepEqual(outcome.backups, [
    { fileName: '重新识别前文案_20261224-080000_abcdef.txt', text: '旧校订稿', createdAt: now.toISOString() },
  ])
})

test('空识别结果拒绝保存，缺时间点与无标点长段提示复核并保留备份', () => {
  const base = repeatedTenSecondTimeline()
  assert.throws(
    () =>
      buildTranscriptionOutcome({
        timeline: { ...base, sentences: [], sentenceCount: 0 },
        speed: 1,
        existingScript: '',
        existingBackups: [],
        now: new Date('2026-12-24T08:00:00.000Z'),
      }),
    (error: unknown) =>
      error instanceof JmError &&
      error.code === 'JM_TRANSCRIPTION_EMPTY' &&
      error.message === '没有识别到语音，请确认视频含有清晰人声',
  )
  const now = new Date('2026-12-24T08:00:00.000Z')
  const existing = [{ fileName: '旧备份.txt', text: '旧稿', createdAt: now.toISOString() }]
  const longText = '甲'.repeat(15)
  const outcome = buildTranscriptionOutcome({
    timeline: {
      schemaVersion: '1.0',
      text: longText,
      simplifiedText: longText,
      sentences: [
        {
          text: longText,
          simplifiedText: longText,
          beginMs: null,
          endMs: null,
          timingGap: true,
          timingReason: 'missing_sentence_timing',
          words: [],
        },
      ],
      sentenceCount: 1,
      wordCount: 0,
      gapCount: 1,
      repeatedLinesPreserved: true,
    },
    speed: 1,
    existingScript: '   ',
    existingBackups: existing,
    now,
  })
  const segment = outcome.segments[0]
  assert.ok(segment)
  assert.equal(segment.text, longText)
  assert.equal(segment.timingGap, true)
  assert.ok(segment.reasons.includes('部分词语或句子缺少时间点，请回听确认'))
  assert.ok(segment.reasons.includes('原稿缺少标点，需回听确认完整句子'))
  assert.ok(outcome.note.startsWith(TRANSCRIPTION_BASE_NOTE))
  assert.ok(outcome.note.includes(PUNCTUATION_WARNING_UNRELIABLE))
  assert.deepEqual(outcome.backups, existing)
})

test('同句低把握词按出现次序逐次记录，缺值与 0.55 不入列，原因只计一次', () => {
  const outcome = buildTranscriptionOutcome({
    timeline: repeatedReviewTimeline(),
    speed: 1,
    now: new Date('2026-12-24T08:00:00.000Z'),
  })
  const [first, second] = outcome.segments
  assert.ok(first && second)
  assert.deepEqual(first.uncertainWords, ['公园', '我们', '公园'])
  assert.deepEqual(first.reasons, ['部分词语把握较低'])
  assert.equal(first.rawText, '公園今天開放，我們去公園吧。')
  assert.deepEqual(second.uncertainWords, [])
  assert.deepEqual([first.beginMs, first.endMs, second.beginMs, second.endMs], [0, 4280, 5760, 9720])
  assert.equal(outcome.reviewCount, 2)
})

test('纯标点、缺置信度及无词列表不产生低把握提示，缺时间仍独立提示回听', () => {
  const base = repeatedReviewTimeline()
  const [first, second] = base.sentences
  assert.ok(first && second)
  const [word] = first.words
  assert.ok(word)
  const segment = {
    ...first,
    text: '今天！',
    simplifiedText: '今天！',
    words: [
      { ...word, text: '今天', simplifiedText: '今天', confidence: null },
      { ...word, text: '！', simplifiedText: '！', confidence: 0, beginMs: 700, endMs: 850 },
    ],
  }
  const outcome = buildTranscriptionOutcome({
    timeline: {
      ...base,
      text: '今天！\n你好。',
      simplifiedText: '今天！\n你好。',
      wordCount: 2,
      gapCount: 1,
      sentences: [
        segment,
        { ...second, text: '你好。', simplifiedText: '你好。', beginMs: null, timingGap: true, words: [] },
      ],
    },
    speed: 1,
    now: new Date('2026-12-24T08:00:00.000Z'),
  })
  assert.deepEqual(
    outcome.segments.map((s) => s.uncertainWords),
    [[], []],
  )
  assert.deepEqual(
    outcome.segments.map((s) => s.reasons),
    [[], ['部分词语或句子缺少时间点，请回听确认']],
  )
  assert.equal(outcome.segments[1]?.beginMs, null)
  assert.equal(outcome.reviewCount, 1)
})
