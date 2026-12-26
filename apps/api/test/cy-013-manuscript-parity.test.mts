import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sequenceRatio, sequenceOpcodes } from '../src/manuscript/sequence.ts'
import { analyzeManuscript, buildSnapshot } from '../src/manuscript/snapshot.ts'

import { validateSource, validateTimeline } from '../src/manuscript/source.ts'

const timeline = { fps: 30, frameCount: 300 }

function analyze(text: string, ...heard: string[]) {
  return analyzeManuscript({
    text,
    timeline,
    recognizedCues: heard.map((line, index) => ({
      id: 'line-' + index,
      text: line,
      fromFrame: index * 60,
      toFrame: index * 60 + 45,
    })),
  })
}

// CY-Studio 1.3.0 book_alignment.py:36–44. A conflicting number rejects the entire match.
test('CY-013 页码或金额冲突时整稿保留识别字幕，其他同音字也不覆盖', () => {
  for (const [heard, expected] of [
    ['第12页', '第13页'],
    ['三十元', '五十元'],
    ['第１２页', '第13页'],
  ]) {
    const result = analyze('今天去公园，查看手册' + expected + '。', '今天去公圆', '查看手册' + heard)
    assert.equal(result.mode, 'mismatch')
    assert.deepEqual(result.corrections, [])
    assert.deepEqual(
      result.cues.map((cue) => cue.autoText),
      ['今天去公圆', '查看手册' + heard],
    )
  }
})

// docs/Optisensus.md §16, §18 offline ASR and book_alignment.key (NFKC).
test('CY-013 繁简与全角数字等价，保留识别原文和原稿字形', () => {
  const result = analyze(
    '今天天气很好，我们一起去公园散步。第12页！',
    '今天天氣很好',
    '我們一起去公園散步',
    '第１２頁',
  )
  assert.equal(result.similarity, 1)
  assert.equal(result.mode, 'aligned')
  assert.deepEqual(
    result.cues.map((cue) => [cue.heardText, cue.autoText]),
    [
      ['今天天氣很好', '今天天气很好，'],
      ['我們一起去公園散步', '我们一起去公园散步。'],
      ['第１２頁', '第12页！'],
    ],
  )
  assert.equal(analyze('我們去公園！', '我们去公园').cues[0]?.autoText, '我們去公園！')
})

// book_animation.proofread indexes Unicode characters. This rare Han character occupies two UTF-16 units.
test('CY-013 扩展汉字后的重复句各保留标点和末字', () => {
  const result = analyze('看𠮷野公园，看𠮷野公园！', '看𠮷野公园', '看𠮷野公圆')
  assert.deepEqual(
    result.cues.map((cue) => [cue.fromFrame, cue.toFrame, cue.autoText]),
    [
      [0, 45, '看𠮷野公园，'],
      [60, 105, '看𠮷野公园！'],
    ],
  )
})

// book_animation:127–150. Frequent characters still extend a match to the last substitution.
function repeated(last: string) {
  const line = '今天去公园'
  return analyzeManuscript({
    text: (line + '。').repeat(701),
    timeline: { fps: 30, frameCount: 21030 },
    recognizedCues: Array.from({ length: 701 }, (_, index) => ({
      fromFrame: index * 30,
      toFrame: index * 30 + 30,
      text: index === 700 ? last : line,
    })),
  })
}

test('CY-013 超过 3500 字的重复台词保持逐条位置', () => {
  const result = repeated('今天去公园')
  assert.equal(result.similarity, 1)
  assert.equal(result.corrections.length, 701)
  assert.equal(result.cues.at(-1)?.autoText, '今天去公园。')
  assert.equal(result.cues.at(-1)?.toFrame, 21030)
})

test('CY-013 高频重复句末字同音时仍能纠正，末帧不丢', () => {
  const result = repeated('今天去公圆')
  assert.equal(result.mode, 'aligned')
  assert.equal(result.cues.at(-1)?.autoText, '今天去公园。')
  assert.equal(result.cues.at(-1)?.toFrame, 21030)
})

// docs/baseline/usage-issues.md CY-011/013. Synthetic extra tail at 3.700–3.933 s.
// Retain doubtful speech for review. No invented cues when the transcript is empty.
test('CY-013 对齐失败保留尾句与原时间，人工定稿单独存储', () => {
  const text = '今天我们游览公园。'
  const source = validateSource({
    format: 'paste',
    parsedBy: 'paste',
    fileName: '粘贴文案',
    byteSize: Buffer.byteLength(text),
    text,
  })
  const { snapshot } = buildSnapshot({
    source,
    timeline: validateTimeline({ fps: 30, frameCount: 119 }),
    cueInputs: [
      { id: 'opening', fromFrame: 0, toFrame: 110, text: '今天我们游览公圆' },
      { id: 'tail', fromFrame: 111, toFrame: 118, text: '这是另一段没有说过的话' },
    ],
    finalCues: [{ id: 'opening', text: '今天我们游览公园！' }],
    assets: new Map(),
    insertionInputs: [],
  })
  assert.equal(snapshot.alignment.mode, 'mismatch')
  assert.deepEqual(snapshot.alignment.corrections, [])
  assert.deepEqual(
    snapshot.cues.map((cue) => [cue.fromFrame, cue.toFrame, cue.autoText, cue.text, cue.edited]),
    [
      [0, 110, '今天我们游览公圆', '今天我们游览公园！', true],
      [111, 118, '这是另一段没有说过的话', '这是另一段没有说过的话', false],
    ],
  )
  const empty = analyze(text)
  assert.equal(empty.mode, 'mismatch')
  assert.deepEqual(empty.cues, [])
})

// CPython difflib.SequenceMatcher(None, a, b, autojunk=True) on synthetic strings.
// Even an excluded high-frequency anchor can extend the match at the start.
test('CY-013 高频前缀延伸时，相似度与逐字区间一致，高频后缀没有锚点则不匹配', () => {
  const repeated = Array.from('同'.repeat(400))
  const appended = [...repeated, '甲']
  assert.deepEqual(sequenceOpcodes(repeated, appended, true), [
    ['equal', 0, 400, 0, 400],
    ['insert', 400, 400, 400, 401],
  ])
  assert.equal(sequenceRatio(repeated, appended, true), 800 / 801)
  assert.equal(sequenceRatio(repeated, appended, false), 800 / 801)
  assert.equal(sequenceRatio(['乙', ...repeated], repeated, true), 0)
  assert.equal(sequenceRatio(['乙', ...repeated], repeated, false), 800 / 801)
})
