import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planTaskSegments } from '../src/jm/segmentation.ops.ts'

test('短稿保底五秒、长稿中段就近合并、超长整句阻断，均不提前计费', () => {
  const plan = (script: string) =>
    planTaskSegments({ script, speed: 5, durationSource: 'auto', expectedSeconds: null, previous: [] })
  assert.deepEqual(plan('你好！').segments, [
    { index: 1, text: '你好！', duration: 5, speech_rate: 0.4, status: 'draft', cost: 0, file: null },
  ])
  const a = '甲'.repeat(145) + '。'
  const b = '乙'.repeat(10) + '。'
  const c = '丙'.repeat(148) + '。'
  const rows = plan(a + b + c + '收尾。').segments
  assert.deepEqual(
    rows.map((row) => [row.text, row.duration, row.cost, row.file]),
    [
      [a + b, 30, 0, null],
      [c + '收尾。', 30, 0, null],
    ],
  )
  // 30.8 秒仍可按 3% 规则微调到 30 秒，31 秒已超出。
  assert.equal(plan('甲'.repeat(154) + '。').segments[0]?.duration, 30)
  assert.throws(() => plan('甲'.repeat(155) + '。'), { code: 'JM_PLAN_FAILED' })
})

test('重复小数、换行和空白原样回读，重算保留中间手改段', () => {
  const line = '甲3.14，乙。 '.repeat(20) + '\n'
  const script = line + line + line.trimEnd()
  const plan = planTaskSegments({
    script,
    speed: 3,
    durationSource: 'auto',
    expectedSeconds: null,
    previous: [
      { index: 1, text: line, duration: 16 },
      { index: 2, text: line, duration: 30, manual: true },
      { index: 3, text: line.trimEnd(), duration: 16 },
    ],
  })
  assert.deepEqual(
    plan.segments.map((s) => [s.text, s.duration, s.manual]),
    [
      [line, 27, undefined],
      [line, 30, true],
      [line.trimEnd(), 27, undefined],
    ],
  )
  assert.equal(plan.timing.total_seconds, 84)
})
