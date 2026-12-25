import assert from 'node:assert/strict'
import { test } from 'node:test'
import { roundHalfEven, sentences, splitScript, weightedCount } from '../src/jm/balanced-segments.ts'
import {
  applyManualSegments,
  normalizeManualSegments,
  preserveManualSegments,
} from '../src/jm/manual-segments.ts'
import { planScript } from '../src/jm/script-planning.ts'
import type { JmSegment } from '../src/jm/types.ts'

function errorOf(run: () => unknown): Error {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof Error)
    return error
  }
  throw new Error('预期抛出错误')
}

test('均衡分段复现原版样例：空文案、极短、超界、整句、混合文本与总时长越界', () => {
  assert.equal(errorOf(() => splitScript({ text: '' })).message, '请先输入或提取口播文案')
  assert.deepEqual(splitScript({ text: '你好！' }), [
    {
      index: 1,
      text: '你好！',
      duration: 5,
      speech_rate: 0.4,
      status: 'draft',
      cost: 0,
      file: null,
    },
  ])
  assert.equal(
    errorOf(() => splitScript({ text: '你好！', speed: 10 })).message,
    '每段最多5—30秒，语速2—9字/秒',
  )
  assert.deepEqual(
    splitScript({
      text: '一二三四五六七八九十。甲乙丙丁戊己庚辛壬癸！',
      seconds: 5,
      speed: 2,
    }),
    [
      {
        index: 1,
        text: '一二三四五六七八九十。',
        duration: 5,
        speech_rate: 2,
        status: 'draft',
        cost: 0,
        file: null,
      },
      {
        index: 2,
        text: '甲乙丙丁戊己庚辛壬癸！',
        duration: 5,
        speech_rate: 2,
        status: 'draft',
        cost: 0,
        file: null,
      },
    ],
  )
  assert.deepEqual(splitScript({ text: '  今天是 Level 3.5。\n下一句是中文。  ' }), [
    {
      index: 1,
      text: '今天是 Level 3.5。\n下一句是中文。',
      duration: 5,
      speech_rate: 2.4,
      status: 'draft',
      cost: 0,
      file: null,
    },
  ])
  assert.equal(
    errorOf(() => splitScript({ text: '第一段。', totalSeconds: 6001 })).message,
    '预计总时长须大于0且不超过6000秒',
  )
})

test('权字数、整句边界与四舍六入五成双的数值处理符合原版口径', () => {
  assert.equal(weightedCount('今天是 Level 3.5。\n下一句是中文。'), 12)
  assert.equal(weightedCount('，。！？'), 0)
  assert.deepEqual(sentences('……你好！他说：“好。”\n结束'), ['……你好！', '他说：“好。”\n', '结束'])
  assert.deepEqual(sentences('小数 3.5 不拆。第二句？'), ['小数 3.5 不拆。', '第二句？'])
  assert.equal(roundHalfEven(0.125, 2), 0.12)
  assert.equal(roundHalfEven(0.375, 2), 0.38)
  assert.equal(roundHalfEven(0.625, 2), 0.62)
  assert.equal(roundHalfEven(5.166_666_666_666_667, 2), 5.17)
})

test('末句可并入前段时只合并末句并标注语速优化', () => {
  const text = `${'甲'.repeat(145)}。${'乙'.repeat(10)}。`
  const result = splitScript({ text, speed: 5 })
  assert.equal(result.length, 1)
  assert.equal(result[0]?.text, text)
  assert.equal(result[0]?.duration, 30)
  assert.equal(result[0]?.speech_rate, 5.17)
  assert.deepEqual(result[0]?.ending_compaction, {
    original_segments: 2,
    base_rate: 5,
    max_rate: 5.4,
  })
})

test('中间过短段落优先合并到较小邻段，不截断整句', () => {
  const sentencesText = [
    '甲'.repeat(145),
    '乙'.repeat(10),
    '丙'.repeat(145),
    '丁'.repeat(3),
    '戊'.repeat(3),
    '己'.repeat(3),
  ].map((part) => `${part}。`)
  const text = sentencesText.join('')
  const result = splitScript({ text, speed: 5 })
  assert.equal(result.length, 3)
  assert.equal(result[0]?.text, `${sentencesText[0]}${sentencesText[1]}`)
  assert.equal(result[1]?.text, `${sentencesText[2]}${sentencesText[3]}`)
  assert.equal(result[2]?.text, `${sentencesText[4]}${sentencesText[5]}`)
  assert.deepEqual(
    result.map((segment) => segment.duration),
    [30, 30, 5],
  )
  assert.equal(result.map((segment) => segment.text).join(''), text)
})

test('单句超过上限与总时长过短给出明确中文错误，不在逗号处硬切', () => {
  const longSentence = `${'字'.repeat(200)}。`
  const longError = errorOf(() => splitScript({ text: longSentence, speed: 5 }))
  assert.equal(
    longError.message,
    '第1句按当前语速约需40秒，超过30秒上限。为避免切断整句话，请在完整意思结束处补句号或换行，或缩短这句话；不会在逗号或句中强行切开。句子开头：' +
      '字'.repeat(32),
  )
  assert.equal(
    errorOf(() => splitScript({ text: '你好！', totalSeconds: 600 })).message,
    '文案太短，无法按指定总时长自然分段，请缩短总时长',
  )
  const commaText = '第一句很长，仍在逗号继续，整句结束。第二句。'
  const result = splitScript({ text: commaText, speed: 5 })
  assert.equal(result.length, 1)
  assert.equal(result[0]?.text, commaText)
})

test('规划语速与目标时长：自动估算、指定时长钳制、微调整十秒与预算标签', () => {
  const auto = planScript({
    script: '一二三四五六七八九十。',
    speed: 5,
    durationSource: 'auto',
    expectedSeconds: null,
  })
  assert.equal(auto.timing.source, '按文案与正常语速估算，完整句子优先')
  assert.equal(auto.timing.total_seconds, 5)
  assert.equal(auto.timing.segments, 1)
  assert.equal(auto.timing.speech_rate, 2)

  const adjusted = planScript({
    script: '一二三四五六七八九十。',
    speed: 5,
    durationSource: 'text',
    expectedSeconds: 10,
  })
  assert.equal(adjusted.timing.source, '按指定总时长，已按自然语速调整，完整句子优先')
  assert.equal(adjusted.timing.total_seconds, 5)

  const micro = planScript({
    script: '一二三四五。'.repeat(61),
    speed: 5,
    durationSource: 'auto',
    expectedSeconds: null,
  })
  assert.equal(
    micro.timing.source,
    '按文案与正常语速估算，已按自然语速微调，末句已合并，语速小幅优化，完整句子优先',
  )
  assert.deepEqual(
    micro.segments.map((segment) => segment.duration),
    [30, 30],
  )
  assert.equal(micro.timing.total_seconds, 60)
  assert.equal(micro.timing.speech_rate, 5.08)
})

test('规划拒绝非法时长来源、对标缺失、越界语速与预计总时长', () => {
  const base = { script: '第一句。', speed: 5, expectedSeconds: null }
  assert.equal(
    errorOf(() => planScript({ ...base, durationSource: 'video' as 'auto' })).message,
    '时长来源无效',
  )
  assert.equal(
    errorOf(() => planScript({ ...base, durationSource: 'benchmark' })).message,
    '请先上传对标视频，或选择按文案语速估算',
  )
  assert.equal(
    errorOf(() => planScript({ ...base, durationSource: 'auto', speed: 10 })).message,
    '语速须为2—9字/秒',
  )
  assert.equal(
    errorOf(() => planScript({ ...base, durationSource: 'auto', expectedSeconds: 6001 })).message,
    '预计总时长须大于0且不超过6000秒',
  )
})

test('手动分段校验数量与每段整秒范围', () => {
  assert.equal(errorOf(() => normalizeManualSegments([])).message, '分段数量须为1—200段')
  assert.equal(
    errorOf(() => normalizeManualSegments(Array.from({ length: 201 }, () => ({ text: '句。', duration: 5 }))))
      .message,
    '分段数量须为1—200段',
  )
  for (const row of [
    { text: '', duration: 5 },
    { text: '句。', duration: 4 },
    { text: '句。', duration: 31 },
    { text: '句。', duration: 5.5 },
    { text: '句。', duration: Number.NaN },
  ]) {
    assert.equal(errorOf(() => normalizeManualSegments([row])).message, '第1段须有台词，时长为5—30整秒')
  }
})

test('手动分段保留未修改段的已有字段并忽略未变化保存', () => {
  const old: JmSegment[] = [
    { index: 1, text: '第一句。', duration: 5, speech_rate: 0.8, status: 'draft', cost: 0, file: null },
    {
      index: 2,
      text: '第二句。',
      duration: 8,
      speech_rate: 1,
      status: 'draft',
      cost: 0,
      file: null,
      prompt_override: '保留提示',
    },
  ]
  const applied = applyManualSegments({
    oldSegments: old,
    oldScript: '第一句。第二句。',
    nextScript: '第一句。第二句。',
    changedScript: false,
    provided: [
      { text: '第一句改。', duration: 12 },
      { text: '第二句。', duration: 8 },
    ],
  })
  assert.equal(applied.changed, true)
  assert.equal(applied.script, '第一句改。第二句。')
  assert.deepEqual(applied.segments[0], {
    index: 1,
    text: '第一句改。',
    duration: 12,
    speech_rate: 0.33,
    status: 'draft',
    cost: 0,
    file: null,
    manual: true,
  })
  assert.equal(applied.segments[1]?.prompt_override, '保留提示')
  assert.equal(applied.segments[1]?.manual, undefined)
  assert.equal(applied.timing.source, '手动分段，分镜保持')
  assert.equal(applied.timing.total_seconds, 20)
  assert.equal(applied.timing.segments, 2)
  assert.equal(applied.timing.speech_rate, 0.35)
  const unchanged = applyManualSegments({
    oldSegments: old,
    oldScript: '第一句。第二句。',
    nextScript: '第一句。第二句。',
    changedScript: false,
    provided: [
      { text: '第一句。', duration: 5 },
      { text: '第二句。', duration: 8 },
    ],
  })
  assert.equal(unchanged.changed, false)
})

test('整篇文案与分段同时改动却不一致时拒绝保存并保留原编辑', () => {
  const old: JmSegment[] = [{ index: 1, text: '旧文案。', duration: 5 }]
  const error = errorOf(() =>
    applyManualSegments({
      oldSegments: old,
      oldScript: '旧文案。',
      nextScript: '另一版文案。',
      changedScript: true,
      provided: [{ text: '分段文案。', duration: 6 }],
    }),
  )
  assert.equal(
    error.message,
    '整篇文案和分段台词同时修改且内容不同，请先将两处文案核对一致；本次未保存，所有编辑仍保留',
  )
})

test('重新规划时保留已有手改段落及其时长，其余段落重新计算并重编号', () => {
  const manual: JmSegment = {
    index: 1,
    text: '第一句内容。',
    duration: 12,
    speech_rate: 0.42,
    status: 'draft',
    cost: 0,
    file: null,
    manual: true,
  }
  const script = '第一句内容。第二句内容。第三句内容。'
  const base = planScript({ script, speed: 5, durationSource: 'auto', expectedSeconds: null })
  const preserved = preserveManualSegments({
    script,
    previous: [manual],
    base,
    speed: 5,
  })
  assert.equal(preserved.segments.length, 2)
  assert.deepEqual(preserved.segments[0], {
    ...manual,
    index: 1,
    speech_rate: 0.42,
  })
  assert.equal(preserved.segments[1]?.text, '第二句内容。第三句内容。')
  assert.equal(preserved.segments[1]?.duration, 5)
  assert.equal('manual' in (preserved.segments[1] ?? {}), false)
  assert.equal(preserved.timing.source, '按文案与正常语速估算，已保留手动分段，完整句子优先')
  assert.equal(preserved.timing.total_seconds, 17)
  assert.equal(preserved.timing.segments, 2)
  assert.equal(preserved.timing.speech_rate, 0.88)

  const withoutManual = preserveManualSegments({
    script,
    previous: [],
    base,
    speed: 5,
  })
  assert.deepEqual(withoutManual, base)
})

test('手改文本已不在整篇文案中时按新文案重算，不保留过期段落', () => {
  const stale: JmSegment = {
    index: 1,
    text: '旧的第一句。',
    duration: 9,
    status: 'draft',
    manual: true,
  }
  const script = '全新的第一句。全新的第二句。'
  const base = planScript({ script, speed: 5, durationSource: 'auto', expectedSeconds: null })
  const result = preserveManualSegments({ script, previous: [stale], base, speed: 5 })
  assert.deepEqual(result, base)
})
