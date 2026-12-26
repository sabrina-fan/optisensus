import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sentences, splitScript } from '../src/jm/balanced-segments.ts'
import { planTaskSegments } from '../src/jm/segmentation.ops.ts'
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

function joined(segments: readonly { text?: string }[]): string {
  return segments.map((segment) => segment.text ?? '').join('')
}

test('中文编号句点留在所属句子，不把序号拆成独立分段', () => {
  const body = '字'.repeat(140)
  const text = `1. ${body}。2. ${body}。`
  const result = splitScript({ text, speed: 5 })
  assert.equal(joined(result), text)
  assert.equal(result.length, 2)
  assert.equal(result[0]?.text.startsWith('1. '), true)
  assert.equal(result[1]?.text.startsWith('2. '), true)
  assert.deepEqual(
    result.map((segment) => segment.duration),
    [28, 28],
  )

  const fullwidth = `１. ${body}。`
  const fullwidthResult = splitScript({ text: fullwidth, speed: 5 })
  assert.equal(joined(fullwidthResult), fullwidth)
  assert.equal(fullwidthResult[0]?.text.startsWith('１. '), true)

  const overlong = `1. ${'字'.repeat(150)}。`
  const overlongError = errorOf(() => splitScript({ text: overlong, speed: 5 }))
  assert.match(overlongError.message, /第1句按当前语速约需31秒，超过30秒上限/)
})

test('相同台词的手改保留在原段落，重算时不挪到第一处重复', () => {
  const line = `${'乙'.repeat(90)}。`
  const script = line + line + line
  const base = planTaskSegments({
    script,
    speed: 5,
    durationSource: 'auto',
    expectedSeconds: null,
    previous: [],
  })
  assert.equal(base.segments.length, 3)
  assert.ok(base.segments.every((segment) => segment.text === line))
  const previous = base.segments.map((segment, index) =>
    index === 1 ? { ...segment, manual: true, duration: 18 } : segment,
  )
  const replanned = planTaskSegments({
    script,
    speed: 5.5,
    durationSource: 'auto',
    expectedSeconds: null,
    previous,
  })
  assert.equal(joined(replanned.segments), script)
  assert.equal(replanned.segments[0]?.manual, undefined)
  assert.equal(replanned.segments[1]?.manual, true)
  assert.equal(replanned.segments[1]?.duration, 18)
  assert.equal(replanned.segments[1]?.text, line)
  assert.equal(replanned.segments[2]?.manual, undefined)
})

test('保留手改段后重算不丢失句间空白', () => {
  const script = `${'甲'.repeat(80)}。  ${'乙'.repeat(80)}。  ${'丙'.repeat(80)}。`
  const first = planTaskSegments({
    script,
    speed: 5,
    durationSource: 'auto',
    expectedSeconds: null,
    previous: [],
  })
  assert.equal(joined(first.segments), script)
  const previous: JmSegment[] = first.segments.map((segment, index) =>
    index === first.segments.length - 1 ? { ...segment, manual: true, duration: 22 } : segment,
  )
  const replanned = planTaskSegments({
    script,
    speed: 6,
    durationSource: 'auto',
    expectedSeconds: null,
    previous,
  })
  assert.equal(joined(replanned.segments), script)
  const manual = replanned.segments.find((segment) => segment.manual === true)
  assert.ok(manual)
  assert.equal(manual?.duration, 22)
  assert.equal(manual?.text, previous[previous.length - 1]?.text)
})

test('普通数字句尾仍然断句，编号、小数和年份不混同', () => {
  assert.deepEqual(sentences('Started in 2026. Next line.'), ['Started in 2026. ', 'Next line.'])
  assert.deepEqual(sentences('共 2. 下一段。'), ['共 2. ', '下一段。'])
  assert.deepEqual(sentences('1. 价格 3.25 元。2. 下一项。'), ['1. 价格 3.25 元。', '2. 下一项。'])
})

test('前段包含同一短句时，手改片段保留在实际原位置', () => {
  const phrase = '请看这里。'
  const before = '开头。' + phrase
  const script = before + phrase + '下一页。'
  const result = planTaskSegments({
    script,
    speed: 5,
    durationSource: 'auto',
    expectedSeconds: null,
    previous: [
      { index: 1, text: before, duration: 7 },
      { index: 2, text: phrase, duration: 12, manual: true },
      { index: 3, text: '下一页。', duration: 6 },
    ],
  })
  assert.equal(joined(result.segments), script)
  const manual = result.segments.findIndex((s) => s.manual === true)
  assert.ok(manual >= 0)
  assert.equal(joined(result.segments.slice(0, manual)), before)
  assert.equal(result.segments[manual]?.duration, 12)
})
