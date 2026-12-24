import { FRAME_PROBE_FIXTURES } from '../frame-baseline/fixtures.mts'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  CFR_A_V1,
  CFR_A_V2_SAME_NAME,
  CFR_24_PRECISION,
  VFR_B_V1,
  assertFrameOracle,
  buildFrameOracleSample,
  evaluateIndependentIntervals,
  lookupFrameByExactTime,
} from '../frame-baseline/frame-oracle.mts'
import {
  parseObservationsCsv,
  resolveSeekEvidence,
  summarizeObservationGroups,
} from '../frame-baseline/observations.mts'
import { runFrameChecks } from '../frame-baseline/frame-checks.mts'

test('CFR-A v1：2 秒 25 fps 从 0 编号，左闭右开精确命中，越界拒绝，同名 v2 异画面', () => {
  expect(CFR_A_V1.durationMs).toBe(2000)
  expect(CFR_A_V1.fps).toBe(25)
  expect(CFR_A_V1.frames.length).toBe(50)
  expect(CFR_A_V1.frames[0]).toMatchObject({ index: 0, pts: 0, timeBase: { num: 1, den: 12000 } })
  for (const [ms, expected] of [
    [0, 0],
    [39, 0],
    [40, 1],
    [750, 18],
    [1999, 49],
  ] as const) {
    const hit = lookupFrameByExactTime(CFR_A_V1, `${ms}`)
    expect(hit.ok).toBe(true)
    if (hit.ok) {
      expect(hit.frameIndex).toBe(expected)
      expect(hit.neighborToleranceMs).toBe(0)
    }
  }
  const at750 = lookupFrameByExactTime(CFR_A_V1, '750')
  expect(at750.ok && at750.displayIntervalMs).toEqual(['720', '760'])
  expect(lookupFrameByExactTime(CFR_A_V1, '2000').ok).toBe(false)
  expect(lookupFrameByExactTime(CFR_A_V1, '-1').ok).toBe(false)
  // 同名异画面 v2：时间区间相同，但帧标记/版本/摘要不同，不能用旧图冒充新片
  expect(CFR_A_V2_SAME_NAME.name).toBe(CFR_A_V1.name)
  expect(CFR_A_V2_SAME_NAME.version).not.toBe(CFR_A_V1.version)
  expect(CFR_A_V2_SAME_NAME.sourceSha256).not.toBe(CFR_A_V1.sourceSha256)
  expect(CFR_A_V2_SAME_NAME.markerNamespace).not.toBe(CFR_A_V1.markerNamespace)
})

test('VFR-B v1：旋转 90°、time_base 1/1000，归零样例 119/120/209 命中 1/2/3，210 拒绝，禁平均帧率', () => {
  expect(VFR_B_V1.rotationDeg).toBe(90)
  expect(VFR_B_V1.timeBase).toEqual({ num: 1, den: 1000 })
  expect(VFR_B_V1.originalStartPts).toBe(500)
  expect(VFR_B_V1.endPts).toBe(710)
  expect(VFR_B_V1.frames.map((f) => f.pts)).toEqual([0, 40, 120, 150])
  expect(VFR_B_V1.originalPts).toEqual([500, 540, 620, 650])
  for (const [ms, expected] of [
    [119, 1],
    [120, 2],
    [209, 3],
  ] as const) {
    const hit = lookupFrameByExactTime(VFR_B_V1, `${ms}`)
    expect(hit.ok && hit.frameIndex).toBe(expected)
  }
  expect(lookupFrameByExactTime(VFR_B_V1, '210').ok).toBe(false)
  expect(lookupFrameByExactTime(VFR_B_V1, '-1').ok).toBe(false)
  // 平均帧率 (4 帧 / 0.21s ≈ 19.05 fps) 会把 150 ms 算错，本模型逐帧区间判定
  const at150 = lookupFrameByExactTime(VFR_B_V1, '150')
  expect(at150.ok && at150.frameIndex).toBe(3)
  expect(at150.ok && at150.displayIntervalMs).toEqual(['150', '210'])
})

test('24 fps 精度：41、41.66 取 0，精确 125/3 与 41.67 取 1，截 41 误取 0，容差为零', () => {
  expect(CFR_24_PRECISION.firstBoundaryMsFraction).toBe('125/3')
  for (const [input, expected] of [
    ['41', 0],
    ['41.66', 0],
    ['125/3', 1],
    ['41.6666666666666666667', 1],
    ['41.67', 1],
  ] as const) {
    const hit = lookupFrameByExactTime(CFR_24_PRECISION, input)
    expect(hit.ok && hit.frameIndex).toBe(expected)
  }
  // 截断为整数 41 ms 会误取帧 0
  expect(lookupFrameByExactTime(CFR_24_PRECISION, '41').ok).toBe(true)
  expect(lookupFrameByExactTime(CFR_24_PRECISION, String(Math.trunc(125 / 3))).ok).toBe(true)
  const truncated = lookupFrameByExactTime(CFR_24_PRECISION, String(Math.trunc(125 / 3)))
  expect(truncated.ok && truncated.frameIndex).toBe(0)
  const exact = lookupFrameByExactTime(CFR_24_PRECISION, '125/3')
  expect(exact.ok && exact.frameIndex).toBe(1)
  // 0.1.0 timeMs 整数契约下 42 ms 才落第二帧；41 ms 传整毫秒不跨帧但丢精度
  expect(lookupFrameByExactTime(CFR_24_PRECISION, '42')).toMatchObject({ ok: true, frameIndex: 1 })
  // 秒数标签 0.04 反推会得到帧 0，不能代替实际帧
  expect(lookupFrameByExactTime(CFR_24_PRECISION, '40')).toMatchObject({ ok: true, frameIndex: 0 })
})

test('41 点原版观测：首组 21 点与补测 20 点分开，回读与保存不倒推缺项，三组命中率复现', () => {
  const rows = parseObservationsCsv(readFileSync('.scratch/cy-007-frame/frame-observations.csv', 'utf8'))
  expect(rows.length).toBe(41)
  const exactByFile: Record<string, string> = { ...FRAME_PROBE_FIXTURES.boundaryExactRequestSeconds }
  const summary = summarizeObservationGroups(rows, exactByFile)
  // CSV 字面精度差异单列：0.041666666666666664 按字面十进制是帧 0，精确请求 1/24 才是帧 1，禁止互相倒填
  expect(summary.csvLiteralPrecisionDifferences).toEqual([
    {
      observationFile: 'CY-07-edge-CFR24-0.041666666666666664.json',
      csvRequestSeconds: '0.041666666666666664',
      csvLiteralFrame: 0,
      recordedRequestFrame: 1,
      exactRequest: '1/24',
    },
  ])
  expect(summary.group1).toEqual({
    count: 21,
    byRequestHit: 21,
    playerReadbackPresent: 0,
    playerReadbackBackfilled: 0,
  })
  expect(summary.group2).toEqual({
    count: 20,
    byPlayerReadbackHit: 20,
    byRequestHit: 19,
    bySavedSecondsHit: 18,
  })
  // 首组保存秒对应帧未在来源给出，解析后保持 null，不倒推
  expect(
    rows.slice(0, 21).every((r) => r.frameBySavedSeconds === null && r.playerReadbackSeconds === null),
  ).toBe(true)
  expect(summary.allRowsMatchIndependentIntervals).toBe(true)
})

const offsetTable = buildFrameOracleSample({
  name: 'VFR-offset',
  version: 'v1',
  timeBase: { num: 1, den: 1000 },
  originalPts: [500, 540, 620, 650],
  endPts: 710,
  rotationDeg: 90,
  width: 1920,
  height: 1080,
})

test('非零起点与映射缺口：原始 619/620/709 对应归零 119/120/209，709 回读 650 仍为帧 3', () => {
  expect(offsetTable.originalStartMs).toBe('500')
  for (const [raw, normalized, frame] of [
    ['619', '119', 1],
    ['620', '120', 2],
    ['709', '209', 3],
  ] as const) {
    const r = lookupFrameByExactTime(offsetTable, raw, { rawSourceClock: true })
    expect(r.ok && r.frameIndex).toBe(frame)
    expect(r.ok && r.normalizedMs).toBe(normalized)
  }
  // 原始时钟 709 ms 请求：浏览器回读钳到 650 ms（相对零点 150 ms 后为帧 3）
  const seek = resolveSeekEvidence(offsetTable, {
    requestedMs: '709',
    playerReadbackMs: '650',
    savedSeconds: '0.65',
    clock: 'raw-source',
    expectedBurnedFrame: 3,
  })
  expect(seek.byRequest.ok && seek.byRequest.frameIndex).toBe(3)
  expect(seek.byPlayerReadback).toMatchObject({ frameIndex: 3, normalizedMs: '150' })
  expect(seek.bySavedSeconds).toMatchObject({ frameIndex: 3 })
  expect(seek.judgment).toBe('player-readback-confirmed')
  expect(seek.warning).toContain('请求与回读不一致')

  // 代理映射缺口或末点不明：不能猜帧，提示无法判定
  const gapTable = { ...VFR_B_V1, endPts: null, reliableEndKnown: false }
  const noEnd = assertFrameOracle(gapTable)
  expect(noEnd.ok).toBe(false)
  if (!noEnd.ok) expect(noEnd.reason).toContain('末点')
  const noMap = lookupFrameByExactTime({ ...VFR_B_V1, proxyMappingKnown: false }, '120')
  expect(noMap.ok).toBe(false)
  if (!noMap.ok) expect(noMap.userPrompt).toContain('无法判定')
})

test('seek 结论与烧录帧核对一致，数值相等不误报回读不一致', () => {
  const sameNumbers = resolveSeekEvidence(offsetTable, {
    requestedMs: '150.0',
    playerReadbackMs: '150',
    savedSeconds: null,
    clock: 'normalized',
    expectedBurnedFrame: 3,
  })
  expect(sameNumbers.warning).toBe('')
  expect(sameNumbers.judgment).toBe('player-readback-confirmed')

  const mismatched = resolveSeekEvidence(offsetTable, {
    requestedMs: '650',
    playerReadbackMs: '650',
    savedSeconds: '0.65',
    clock: 'raw-source',
    expectedBurnedFrame: 2,
  })
  expect(mismatched.byPlayerReadback).toMatchObject({ ok: true, burnedLabel: '3' })
  expect(mismatched.judgment).toBe('mismatch')
  expect(mismatched.independentMatch).toBe('cannot-determine')
})

test('帧表完整性：烧录编号、方向、编辑列表、代理映射、起点、PTS、时基、末点与双证据分列', () => {
  const check = assertFrameOracle(VFR_B_V1)
  expect(check.ok).toBe(true)
  for (const f of VFR_B_V1.frames) {
    expect(typeof f.burnedLabel).toBe('string')
    expect(f.orientation).toBe('90deg')
  }
  expect(VFR_B_V1.editList).toEqual({ mediaTime: 500, segmentDurationTicks: 210 })
  expect(VFR_B_V1.proxyMapping).toMatchObject({ source: 'proxy-v1', mappedToSameVersion: true })
  // 保留原版附件证据（JPEG 摘要、两位秒标签）与精确命中证据两套，不互相倒填
  const row = parseObservationsCsv(readFileSync('.scratch/cy-007-frame/frame-observations.csv', 'utf8')).find(
    (r) => r.sample === 'VFR-offset' && r.requestSeconds === '0.709',
  )!
  expect(row).toMatchObject({ savedSeconds: '0.65', playerReadbackSeconds: '0.65', actualBurnedFrame: 3 })
  expect(row.jpegSha256).toBe('de37cb46683ae2729043b0e86868e716aaabacf6375212476cb0c6290ae18020')
  const oracle = resolveSeekEvidence(offsetTable, {
    requestedMs: '709',
    playerReadbackMs: '650',
    savedSeconds: '0.65',
    clock: 'raw-source',
    expectedBurnedFrame: row.actualBurnedFrame,
  })
  expect(oracle.burnedLabel).toBe(String(row.actualBurnedFrame))
  expect(oracle.imageEvidence.sha256Recorded).toBe('unknown')
  expect(oracle.independentMatch).toBe('confirmed-by-player-readback')
  expect(evaluateIndependentIntervals(VFR_B_V1).every((x) => x.ok)).toBe(true)
})

test('按来源表区分批次，缺失的读数不从相邻列补齐', () => {
  const [header, ...lines] = readFileSync('.scratch/cy-007-frame/frame-observations.csv', 'utf8')
    .trim()
    .split('\n')
  const rows = parseObservationsCsv([header, ...lines.reverse()].join('\n'))
  const first = rows.filter((row) => row.sourceTable === 'frame-comparison.json')
  expect(first).toHaveLength(21)
  expect(
    first.every(
      (row) =>
        row.group === '首组21点' &&
        row.playerReadbackSeconds === null &&
        row.frameByPlayerReadback === null &&
        row.frameBySavedSeconds === null,
    ),
  ).toBe(true)
  expect(() => parseObservationsCsv([header?.replace('回读秒', '请求秒'), lines[0]].join('\n'))).toThrow(
    '观测表列名不符',
  )
})

test('帧表时基、编辑列表、帧号与时间轴不完整时拒绝猜帧', () => {
  for (const bad of [
    { timeBase: { num: 0.5, den: 1000 } },
    { editList: null },
    { frames: VFR_B_V1.frames.slice(1) },
    { originalStartPts: 0 },
    { originalPts: [500, 540, 620, 650.5] },
  ]) {
    expect(lookupFrameByExactTime({ ...VFR_B_V1, ...bad }, 120)).toMatchObject({ ok: false })
  }
})

test('帧表完整性拒绝帧号、帧时基、方向或烧录标签不一致', () => {
  const base = VFR_B_V1.frames[0]!
  for (const frames of [
    VFR_B_V1.frames.map((f, i) => (i === 0 ? { ...f, index: 99 } : f)),
    VFR_B_V1.frames.map((f, i) => (i === 0 ? { ...f, timeBase: { num: 1, den: 90000 } } : f)),
    VFR_B_V1.frames.map((f, i) => (i === 0 ? { ...f, orientation: '0deg' } : f)),
    VFR_B_V1.frames.map((f, i) => (i === 0 ? { ...f, burnedLabel: '' } : f)),
  ]) {
    expect(assertFrameOracle({ ...VFR_B_V1, frames })).toMatchObject({ ok: false })
  }
  expect(assertFrameOracle({ ...VFR_B_V1, frames: [base, ...VFR_B_V1.frames.slice(1)] }).ok).toBe(true)
})

test('来源摘要覆盖影响帧解释的元数据，大整数时长按精确整数相减', () => {
  const baseInput = {
    name: 'META',
    version: 'v1',
    timeBase: { num: 1, den: 1000 },
    originalPts: [500, 540, 620, 650],
    endPts: 710,
    rotationDeg: 0,
    width: 1920,
    height: 1080,
  }
  const base = buildFrameOracleSample(baseInput)
  for (const patch of [
    { endPts: 720 },
    { timeBase: { num: 1, den: 2000 } },
    { rotationDeg: 90 },
    { width: 1280 },
    { height: 720 },
  ]) {
    expect(buildFrameOracleSample({ ...baseInput, ...patch }).sourceSha256).not.toBe(base.sourceSha256)
  }
  const big = buildFrameOracleSample({
    name: 'BIG',
    version: 'v1',
    timeBase: { num: 1, den: 1 },
    originalPts: [Number.MIN_SAFE_INTEGER],
    endPts: Number.MAX_SAFE_INTEGER,
    rotationDeg: 0,
    width: 1,
    height: 1,
  })
  expect(big.durationMsExact).toBe('18014398509481982000')
})

test('观测读数越界不能以未记录帧号掩盖', () => {
  const [base] = parseObservationsCsv(readFileSync('.scratch/cy-007-frame/frame-observations.csv', 'utf8'))
  if (!base) throw new Error('缺少首条取帧观测')
  expect(base.sample).toBe('CFR24')
  expect(summarizeObservationGroups([base]).allRowsMatchIndependentIntervals).toBe(true)
  for (const row of [
    { ...base, playerReadbackSeconds: '5', frameByPlayerReadback: null },
    { ...base, requestSeconds: '5', frameByRequest: null },
    { ...base, savedSeconds: '5', frameBySavedSeconds: null },
  ]) {
    expect(summarizeObservationGroups([row]).allRowsMatchIndependentIntervals).toBe(false)
  }
  const csv = readFileSync('.scratch/cy-007-frame/frame-observations.csv', 'utf8')
  const modified = csv.replace(
    ',CY-07-CFR24-0.001.json,CFR24,0.001,,0.001,0,,,0,',
    ',CY-07-CFR24-0.001.json,CFR24,0.001,5,0.001,0,,,0,',
  )
  expect(modified).not.toBe(csv)
  const result = runFrameChecks(modified)
  expect(
    result.observations41.rows.find((r) => r.observationFile === 'CY-07-CFR24-0.001.json')
      ?.consistentWithRecordedReadings,
  ).toBe(false)
  expect(result.observations41.allRowsMatchIndependentIntervals).toBe(false)
})

test('非法时间点输入返回无法判定而非抛异常', () => {
  for (const bad of ['abc', '1/0', '', '1/2/3']) {
    expect(lookupFrameByExactTime(VFR_B_V1, bad)).toMatchObject({
      ok: false,
      userPrompt: expect.stringContaining('无法判定'),
    })
  }
})

test('边界报告从观测与帧表动态取值，方向和烧录帧不靠硬编码', () => {
  const csv = readFileSync('.scratch/cy-007-frame/frame-observations.csv', 'utf8')
  const modified = csv.replace(
    'CY-07-edge-VFR-offset-0.709.json,VFR-offset,0.709,0.65,0.65,3,3,3,3',
    'CY-07-edge-VFR-offset-0.709.json,VFR-offset,0.6,0.54,0.54,1,1,1,1',
  )
  expect(modified).not.toBe(csv)
  const shifted = runFrameChecks(modified)
  expect(shifted.seek709Evidence.rawNormalizedRequestMs).toBe('100')
  expect(shifted.seek709Evidence.browserReadbackNormalizedMs).toBe('40')
  expect(shifted.seek709Evidence.playerReadbackHitNormalized).toBe(1)
  expect(shifted.seek709Evidence.burnInEvidence.independentBurnedNumber).toContain('1')
  expect(shifted.seek709Evidence.burnInEvidence.independentInterval).toBe('[40,120) ms（归零后），命中帧 1')

  const probe = FRAME_PROBE_FIXTURES.sourceProbe['VFR-turn'] as unknown as {
    displayRotationDeg: number
  }
  const original = probe.displayRotationDeg
  probe.displayRotationDeg = 0
  try {
    const turned = runFrameChecks(csv)
    expect(turned.observations41.rows.find((r) => r.sample === 'VFR-turn')?.orientation).toBe('0deg')
  } finally {
    probe.displayRotationDeg = original
  }
})
