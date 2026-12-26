import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PALETTES,
  alignScript,
  buildScenes,
  buildSrt,
  localIdeas,
  normalizedText,
  validateAiIdeas,
  zipProject,
  type StudioLock,
} from '../src/books/studio.ts'

const timeline = {
  schemaVersion: '1.0',
  text: '今天天氣很好，\n今天天氣很好，',
  simplifiedText: '今天天气很好，\n今天天气很好，',
  normalizedText: '今天天气很好今天天气很好',
  sentences: [
    {
      index: 0,
      text: '今天天氣很好，',
      simplifiedText: '今天天气很好，',
      normalizedText: '今天天气很好',
      beginMs: 0,
      endMs: 2400,
      timingGap: false,
      timingReason: null,
      words: [
        {
          index: 0,
          text: '今天',
          punctuation: '',
          simplifiedText: '今天',
          simplifiedPunctuation: '',
          normalizedText: '今天',
          beginMs: 0,
          endMs: 700,
          timingGap: false,
          timingReason: null,
          confidence: 0.99,
        },
        {
          index: 1,
          text: '天氣',
          punctuation: '',
          simplifiedText: '天气',
          simplifiedPunctuation: '',
          normalizedText: '天气',
          beginMs: 700,
          endMs: 1400,
          timingGap: false,
          timingReason: null,
          confidence: 0.98,
        },
        {
          index: 2,
          text: '很好',
          punctuation: '，',
          simplifiedText: '很好',
          simplifiedPunctuation: '，',
          normalizedText: '很好',
          beginMs: 1400,
          endMs: 2400,
          timingGap: false,
          timingReason: null,
          confidence: 0.97,
        },
      ],
    },
    {
      index: 1,
      text: '今天天氣很好，',
      simplifiedText: '今天天气很好，',
      normalizedText: '今天天气很好',
      beginMs: 6000,
      endMs: 8400,
      timingGap: false,
      timingReason: null,
      words: [
        {
          index: 0,
          text: '今天',
          punctuation: '',
          simplifiedText: '今天',
          simplifiedPunctuation: '',
          normalizedText: '今天',
          beginMs: 6000,
          endMs: 6700,
          timingGap: false,
          timingReason: null,
          confidence: 0.97,
        },
        {
          index: 1,
          text: '天氣',
          punctuation: '',
          simplifiedText: '天气',
          simplifiedPunctuation: '',
          normalizedText: '天气',
          beginMs: null,
          endMs: null,
          timingGap: true,
          timingReason: 'missing_word_timing',
          confidence: null,
        },
        {
          index: 2,
          text: '很好',
          punctuation: '，',
          simplifiedText: '很好',
          simplifiedPunctuation: '，',
          normalizedText: '很好',
          beginMs: 7400,
          endMs: 8400,
          timingGap: false,
          timingReason: null,
          confidence: 0.95,
        },
      ],
    },
  ],
  timingGaps: [{ sentenceIndex: 1, wordIndex: 1, reason: 'missing_word_timing', text: '天氣' }],
  sentenceCount: 2,
  wordCount: 6,
  gapCount: 1,
  repeatedLinesPreserved: true,
}

function candidateText(): string {
  return '实操步骤要先把目录拆开，再逐页选择需要讲解的内容。'.repeat(12)
}

function studioLockOf(captions: StudioLock['captions'], overrides: Partial<StudioLock> = {}): StudioLock {
  return {
    scriptHash: 'a'.repeat(64),
    audioHash: 'b'.repeat(64),
    audio: 'av-test',
    duration: 8.4,
    frames: 252,
    fps: 30,
    captions,
    match: 1,
    revision: 0,
    created: '2026-12-24T00:00:00.000Z',
    ...overrides,
  }
}

test('CY-011 领域：规范化、局部选稿按书页生成并提示无正文', () => {
  assert.equal(normalizedText('今天 天氣，A1！'), '今天天氣a1')
  const pages = [
    { page: 1, text: '目录' },
    { page: 2, text: '前言' },
    { page: 3, text: '版权' },
    { page: 4, text: `第一节 实操步骤与目录承接\n${candidateText()}` },
    { page: 5, text: `第二节 实操步骤与目录承接\n${candidateText()}补充` },
  ]
  const ideas = localIdeas('合成图书', pages, new Date('2026-12-24T00:00:00Z'))
  assert.equal(ideas.length, 2)
  assert.deepEqual(
    ideas.map((idea) => idea.pageRefs),
    [[4], [5]],
  )
  assert.deepEqual(
    ideas.map((idea) => idea.category),
    ['code', 'mixed'],
  )
  assert.equal(ideas[0]?.generator, '根据书页生成的基础稿')
  assert.equal(ideas[0]?.salesVerified, false)
  assert.deepEqual(ideas[0]?.referenceIds, [])
  assert.match(ideas[0]?.script ?? '', /准备做这方面的内容/u)
  assert.match(ideas[0]?.script ?? '', /合成图书/u)
  assert.equal(localIdeas('合成图书', pages.slice(0, 3)).length, 0)
})

test('CY-011 领域：配音逐词对齐、缺失词时间插值、字幕帧与完整音频帧', () => {
  const aligned = alignScript('今天天气很好。今天天气很好。', timeline as never, 8.4)
  assert.equal(aligned.ok, true)
  if (!aligned.ok) return
  assert.equal(aligned.value.match, 1)
  assert.equal(aligned.value.frames, 252)
  assert.equal(aligned.value.anchors, 12)
  assert.equal(aligned.value.captions.length, 2)
  assert.deepEqual(aligned.value.captions[0], { from: 0, to: 180, text: '今天天气很好。' })
  assert.equal(aligned.value.captions[1]?.from, 180)
  assert.equal(aligned.value.captions[1]?.to, 252)
  assert.equal(aligned.value.captions[1]?.text, '今天天气很好。')

  const mismatch = alignScript('完全不同的一段口播文案内容', timeline as never, 8.4)
  assert.equal(mismatch.ok, false)
  if (!mismatch.ok) assert.equal(mismatch.code, 'BOOK_ALIGNMENT_FAILED')

  // 10 个匹配字，20/31 > 0.64，但 19 × 55% = 10.45。
  const sparse = alignScript('今天天气很好今天天气甲乙丙丁戊己庚辛壬', timeline, 8.4)
  assert.equal(sparse.ok, false)
  if (!sparse.ok) assert.equal(sparse.code, 'BOOK_ALIGNMENT_ANCHORS')
})

test('CY-011 两段各五个锚点可以绑定，末句覆盖完整配音', () => {
  const script = '今天天气很X今天天气很X'
  const result = alignScript(script, timeline, 8.4)
  assert.ok(result.ok)
  assert.equal(result.value.anchors, 10)
  assert.equal(result.value.match, 0.833)
  assert.equal(result.value.frames, 252)
  assert.deepEqual(result.value.captions, [{ from: 0, to: 252, text: script }])
})

function timedWord(text: string) {
  return { sentences: [{ words: [{ text, beginMs: 0, endMs: 7000 }] }] }
}

test('CY-011 六锚点下限，缺失句首在相邻锚点间插值，尾音向上取整', () => {
  // 丙、戊分别起于 1、5 秒，未匹配的丁应插值到 3 秒，不能沿用错字的 1.5 秒。
  const words = [
    { text: '甲乙丙', beginMs: 0, endMs: 1500 },
    { text: '错', beginMs: 1500, endMs: 2000 },
    { text: '戊己庚', beginMs: 5000, endMs: 6900 },
  ]
  const result = alignScript('甲乙丙。丁戊己庚。', { sentences: [{ words }] }, 7.01)
  assert.ok(result.ok)
  assert.equal(result.value.anchors, 6)
  assert.equal(result.value.frames, 211)
  assert.deepEqual(result.value.captions, [
    { from: 0, to: 90, text: '甲乙丙。' },
    { from: 90, to: 211, text: '丁戊己庚。' },
  ])
  const five = alignScript('甲乙丙丁戊', timedWord('甲乙丙丁戊'), 7)
  assert.equal(five.ok, false)
  if (!five.ok) assert.equal(five.code, 'BOOK_ALIGNMENT_ANCHORS')
})

test('CY-011 先判相似度，达到 0.64 和 55% 的边界均允许绑定', () => {
  const exact = alignScript('今天天气很好今天甲乙丙丁戊', timeline, 8.4)
  assert.ok(exact.ok)
  assert.equal(exact.value.match, 0.64)
  assert.equal(exact.value.anchors, 8)
  const below = alignScript('今天天气很好今天甲乙丙丁戊己', timeline, 8.4)
  assert.equal(below.ok, false)
  if (!below.ok) assert.equal(below.code, 'BOOK_ALIGNMENT_FAILED')
  const threshold = alignScript('今天天气很好今天天气很甲乙丙丁戊己庚辛壬', timeline, 8.4)
  assert.ok(threshold.ok)
  assert.equal(threshold.value.anchors, 11)
})

test('CY-011 扩展汉字按一个字位对齐，不能多计锚点或错移句界', () => {
  const result = alignScript('𠮷乙丙。丁戊己庚。', timedWord('𠮷乙丙丁戊己庚'), 7)
  assert.ok(result.ok)
  assert.equal(result.value.anchors, 7)
  assert.equal(result.value.captions[1]?.from, 90)
  const five = alignScript('𠮷乙丙丁戊', timedWord('𠮷乙丙丁戊'), 7)
  assert.equal(five.ok, false)
  if (!five.ok) assert.equal(five.code, 'BOOK_ALIGNMENT_ANCHORS')
})

test('CY-011 领域：锁定快照生成三套排版与语义动效去重', () => {
  const aligned = alignScript('今天天气很好。今天天气很好。', timeline as never, 8.4)
  assert.equal(aligned.ok, true)
  if (!aligned.ok) return
  const scenes = buildScenes(studioLockOf(aligned.value.captions), [4, 5])
  assert.equal(scenes.ok, true)
  if (!scenes.ok) return
  assert.equal(scenes.value.length, 2)
  assert.deepEqual(
    scenes.value.map((scene) => scene.motion),
    ['type-reveal', 'book-close'],
  )
  assert.deepEqual(
    scenes.value.map((scene) => scene.page),
    [4, 5],
  )
  assert.deepEqual(
    scenes.value.map((scene) => [scene.from, scene.to]),
    [
      [0, 180],
      [180, 252],
    ],
  )
  assert.equal(scenes.value[0]?.title, '今天天气很好')
  assert.deepEqual(
    PALETTES.map((palette) => palette.label),
    ['纸感编辑排版', '深色知识排版', '清爽图解排版'],
  )
  assert.deepEqual(
    PALETTES.map((palette) => palette.option),
    [0, 1, 2],
  )
})

test('CY-011 领域：超过 12 场拒绝出片', () => {
  const tooMany = Array.from({ length: 13 }, (_, index) => ({
    from: index * 150,
    to: index * 150 + 140,
    text: `第${index + 1}段内容结束。`,
  }))
  const limited = buildScenes(studioLockOf(tooMany, { duration: 70, frames: 2100 }), [4])
  assert.equal(limited.ok, false)
  if (!limited.ok) assert.equal(limited.code, 'BOOK_SCENE_LIMIT')
})

test('CY-011 领域：AI 稿件严格校验、SRT 与工程 ZIP', () => {
  const script =
    '这是足够长的合成文案内容，用来验证书页选稿输出可以进入后续制作流程，并且字幕对齐会读取这段完整文字。'.repeat(
      2,
    )
  const parsed = validateAiIdeas(
    `\`\`\`json\n${JSON.stringify({ ideas: [{ title: '合成选题', category: 'code', script, pageRefs: [4], referenceIds: [] }] })}\n\`\`\``,
    new Set([4, 5]),
    new Set(),
  )
  assert.equal(parsed.ok, true)
  if (parsed.ok) assert.equal(parsed.value[0]?.pageRefs[0], 4)
  assert.equal(validateAiIdeas('not json', new Set([4]), new Set()).ok, false)
  assert.equal(
    validateAiIdeas(
      JSON.stringify({ ideas: [{ title: '错页', category: 'code', script, pageRefs: [9] }] }),
      new Set([4]),
      new Set(),
    ).ok,
    false,
  )
  assert.equal(
    validateAiIdeas(
      JSON.stringify({ ideas: [{ title: '太短', category: 'code', script: '短', pageRefs: [4] }] }),
      new Set([4]),
      new Set(),
    ).ok,
    false,
  )
  const srt = buildSrt(
    [
      { from: 0, to: 180, text: '今天天气很好。' },
      { from: 180, to: 252, text: '今天天气很好。' },
    ],
    30,
  )
  assert.equal(
    srt,
    '1\n00:00:00,000 --> 00:00:06,000\n今天天气很好。\n\n2\n00:00:06,000 --> 00:00:08,400\n今天天气很好。\n',
  )
  const zip = zipProject([{ name: 'data.json', data: Buffer.from('{"ok":true}') }])
  assert.equal(zip.subarray(0, 4).toString('hex'), '504b0304')
  assert.ok(zip.includes(Buffer.from('data.json')))
})
