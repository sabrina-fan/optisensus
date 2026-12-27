import assert from 'node:assert/strict'
import test from 'node:test'
import { nextTilePoint, type Clock, type Spec, type Hit } from '../src/hypit/assistant-tiles.ts'

const base: Spec = {
  startSec: 0,
  everyFrame: false,
  frames: 12,
  columns: 4,
  rows: 3,
  cell: 240,
  labelTime: true,
}
const clock: Clock = {
  firstPts: 0,
  durationPts: 1000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
  endConfirmed: true,
}
const hit = (frameNumber: number, pts: number, endPts: number) => ({ frameNumber, pts, endPts })
function next(spec: Partial<Spec>, hits: Hit[] = [], timing = clock) {
  return nextTilePoint({ spec: { ...base, ...spec }, clock: timing, hits })
}
const request = (pts: number, timeBaseDenominator = 1000, timeBaseNumerator = 1) => ({
  kind: 'request',
  point: { pts, timeBaseNumerator, timeBaseDenominator },
})
const done = (indexes: number[], truncated = false) => ({ kind: 'done', indexes, truncated })

test('25fps 750ms 先证帧 18，再取 760ms 帧 19，含负首 PTS', () => {
  const spec = { startSec: 0.75 }
  for (const firstPts of [0, -900, 130]) {
    const timing = { ...clock, firstPts }
    const before = hit(18, firstPts + 720, firstPts + 760)
    assert.deepEqual(next(spec, [], timing), request(750))
    assert.deepEqual(next(spec, [before], timing), request(760))
    assert.deepEqual(next(spec, [before, hit(19, firstPts + 760, firstPts + 800)], timing), done([1]))
  }
})
test('24fps 的 42ms 不提前舍入，展示时钟精确到分数', () => {
  const timing = { ...clock, durationPts: 24, timeBaseDenominator: 24 }
  const spec = { startSec: 0.042 }
  assert.deepEqual(next(spec, [], timing), request(21, 500))
  assert.deepEqual(next(spec, [hit(1, 1, 2)], timing), request(2, 24))
  assert.deepEqual(next(spec, [hit(1, 1, 2), hit(2, 2, 3)], timing), done([1]))
})
test('VFR 近邻目标重用同一命中，下一次只取已知帧的右界', () => {
  const spec = { startSec: 0.01, everySec: 0.05, endSec: 0.3 }
  const hits = [hit(0, 0, 130), hit(1, 130, 280)]
  assert.deepEqual(next(spec, hits), request(280))
  assert.deepEqual(next(spec, [...hits, hit(2, 280, 310)]), done([1, 1, 1, 2, 2, 2]))
  assert.deepEqual(next({ ...spec, frames: 2 }, hits), done([1, 1], true))
})
test('半开末界、无可用后继、冗余与乱序证据', () => {
  const a = hit(0, 0, 120),
    b = hit(1, 120, 150)
  assert.deepEqual(next({ everyFrame: true, endSec: 0.15 }, [a, b]), done([0, 1]))
  assert.deepEqual(next({ everyFrame: true, startSec: 0.001, endSec: 0.12 }, [a]).kind, 'failed')
  for (const hits of [
    [b],
    [a, a],
    [a, hit(2, 120, 150)],
    [a, hit(1, 121, 150)],
    [a, hit(1, 119, 150)],
    [a, hit(1, 120, 1001)],
    [a, hit(1, 120, 120)],
  ])
    assert.equal(next({ everyFrame: true }, hits).kind, 'failed')
  assert.equal(next({}, [a, b]).kind, 'failed')
  assert.equal(next({ startSec: 0.5 }, [hit(5, 480, 500)]).kind, 'failed')
})
test('稀疏请求允许跳帧但帧号与时间缺口必须相符', () => {
  const spec = { everySec: 0.5 }
  const a = hit(0, 0, 100)
  assert.deepEqual(next(spec, [a]), request(500))
  assert.deepEqual(next(spec, [a, hit(5, 500, 600)]), done([0, 1]))
  assert.equal(next(spec, [a, hit(1, 500, 600)]).kind, 'failed')
  assert.equal(next(spec, [a, hit(2, 100, 600)]).kind, 'failed')
})
test('逐帧上限 200 格，含前驱最多 201 单，定时 200 格最多 400 单', () => {
  const timing = { ...clock, durationPts: 20100 }
  for (const everyFrame of [true, false]) {
    const spec = {
      ...base,
      startSec: 0.001,
      frames: 200,
      ...(everyFrame ? { everyFrame } : { everySec: 0.1 }),
    }
    const hits: Hit[] = []
    for (let i = 0; i < (everyFrame ? 201 : 400); i++) {
      const n = i
      assert.deepEqual(
        next(spec, hits, timing),
        request(n * 50 + (i === 0 || (!everyFrame && i % 2 === 0) ? 1 : 0)),
      )
      hits.push(hit(n, n * 50, n * 50 + 50))
    }
    assert.deepEqual(
      next(spec, hits, timing),
      done(
        Array.from({ length: 200 }, (_, i) => (everyFrame ? i + 1 : 2 * i + 1)),
        true,
      ),
    )
  }
})
test('时钟不确定、溢出、参数越界均拒绝', () => {
  for (const spec of [
    { frames: 201 },
    { frames: 0 },
    { startSec: 1 },
    { endSec: 1.1 },
    { endSec: 0 },
    { everySec: 0.049 },
    { everyFrame: true, everySec: 1 },
    { startSec: Infinity },
    { columns: 11 },
    { cell: 119 },
  ])
    assert.equal(next(spec).kind, 'failed')
  for (const patch of [
    { firstPts: Number.MAX_SAFE_INTEGER },
    { endConfirmed: false },
    { durationPts: 0 },
    { timeBaseDenominator: 0 },
    { timeBaseNumerator: NaN },
  ])
    assert.equal(next({}, [], { ...clock, ...patch }).kind, 'failed')
  assert.equal(next({}, [hit(Number.MAX_SAFE_INTEGER + 1, 0, 1)]).kind, 'failed')
})

test('VFR 全表独立对照，逐次只补一个实际命中，跨页不重复请求', () => {
  const source: Hit[] = []
  let pts = -91
  for (const width of [100, 10, 1, 200, 33, 31, 20, 90, 5, 410, 100]) {
    source.push(hit(source.length, pts, pts + width))
    pts += width
  }
  const timing = { ...clock, firstPts: -91 }
  for (const start of [0, 1, 43, 100, 112, 350]) {
    const spec = { startSec: start / 1000, everySec: 0.05, frames: 200 }
    const hits: Hit[] = []
    const expected: number[] = []
    for (let ms = start; ms < 1000; ms += 50) {
      const index = source.findIndex((frame) => frame.pts >= ms - 91)
      if (index !== -1) expected.push(index)
    }
    for (;;) {
      const result = next(spec, hits, timing)
      if (result.kind === 'done') {
        assert.deepEqual(
          result.indexes.map((i) => hits[i]!.frameNumber),
          expected,
        )
        break
      }
      assert.equal(result.kind, 'request')
      const actual = source.find((frame) => frame.endPts > result.point.pts - 91)
      assert.ok(actual)
      assert.ok(!hits.includes(actual))
      hits.push(actual)
    }
  }
})

test('小数指数形式、非单位时基及不可表示的精确点', () => {
  assert.deepEqual(next({ startSec: 1e-7 }), request(1, 10000000))
  assert.deepEqual(next({ startSec: 0.3 }, [], { ...clock, timeBaseNumerator: 3 }), request(100, 1000, 3))
  assert.equal(next({ startSec: 1e-18 }).kind, 'failed')
  assert.equal(next({ startSec: 1e-18 }, [hit(0, 0, 40), hit(1, 40, 80)]).kind, 'failed')
  assert.equal(next({ startSec: 0.75 }, [hit(18, 720, 760), hit(20, 760, 800)]).kind, 'failed')
})
