import { createHash } from 'node:crypto'

export interface TimeBase {
  num: number
  den: number
}
interface Rational {
  n: bigint
  d: bigint
}
interface FrameRow {
  index: number
  pts: number
  originalPts: number
  timeBase: TimeBase
  burnedLabel: string
  orientation: string
}
export interface FrameOracleTable {
  name: string
  version: string
  markerNamespace: string
  sourceSha256: string
  fps: number | null
  timeBase: TimeBase
  durationMs: number
  durationMsExact: string
  originalStartMs: string
  originalStartPts: number
  endPts: number | null
  reliableEndKnown: boolean
  rotationDeg: number
  width: number
  height: number
  editList: { mediaTime: number; segmentDurationTicks: number } | null
  proxyMapping: { source: string; mappedToSameVersion: boolean } | null
  proxyMappingKnown: boolean
  originalPts: number[]
  frames: FrameRow[]
  firstBoundaryMsFraction?: string
}
export type RationalInput = string | number

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) {
    const t = x % y
    x = y
    y = t
  }
  return x === 0n ? 1n : x
}

function normalize(n: bigint, d: bigint): Rational {
  if (d === 0n) throw new Error('分母不能为 0')
  const sign = d < 0n ? -1n : 1n
  const g = gcd(n, d)
  return { n: (n * sign) / g, d: (d * sign) / g }
}

function parseRational(input: RationalInput): Rational {
  const text = String(input).trim()
  if (/^-?\d+\/\d+$/.test(text)) {
    const [a, b] = text.split('/')
    return normalize(BigInt(a!), BigInt(b!))
  }
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!m) throw new Error(`非精确十进制或有理数字符串: ${text}`)
  const frac = m[3] ?? ''
  return normalize(BigInt(m[2]! + frac) * (m[1] === '-' ? -1n : 1n), 10n ** BigInt(frac.length))
}

export function secondsToMsText(secText: string): string {
  const sec = parseRational(secText)
  const ms = normalize(sec.n * 1000n, sec.d)
  return formatRational(ms)
}

export function equalExactMs(a: RationalInput, b: RationalInput): boolean {
  const left = String(a)
  const right = String(b)
  try {
    return cmp(parseRational(left), parseRational(right)) === 0
  } catch {
    return left === right
  }
}

function neg(r: Rational): Rational {
  return { n: -r.n, d: r.d }
}

function add(a: Rational, b: Rational): Rational {
  return normalize(a.n * b.d + b.n * a.d, a.d * b.d)
}

function cmp(a: Rational, b: Rational): number {
  const l = a.n * b.d
  const r = b.n * a.d
  return l < r ? -1 : l > r ? 1 : 0
}

function ticksToMs(ticks: number | bigint, tb: TimeBase): Rational {
  return normalize(BigInt(ticks) * BigInt(tb.num) * 1000n, BigInt(tb.den))
}

function formatRational(r: Rational): string {
  return r.d === 1n ? String(r.n) : `${r.n}/${r.d}`
}

export function buildFrameOracleSample(input: {
  name: string
  version: string
  timeBase: TimeBase
  originalPts: number[]
  endPts: number | null
  rotationDeg: number
  width: number
  height: number
  fps?: number | null
  markerNamespace?: string
  proxyMappingKnown?: boolean
}): FrameOracleTable {
  const startPts = input.originalPts[0] ?? 0
  const durationTicks = BigInt(input.endPts ?? startPts) - BigInt(startPts)
  const durationMsRat = ticksToMs(durationTicks, input.timeBase)
  const frames = buildFrameRows(input, startPts)
  const markerNamespace = input.markerNamespace ?? `${input.name}:${input.version}`
  const sourceSha256 = frameSourceSha256(input, markerNamespace)
  return {
    name: input.name,
    version: input.version,
    markerNamespace,
    sourceSha256,
    fps: input.fps ?? null,
    timeBase: { ...input.timeBase },
    durationMs: Number(durationMsRat.n) / Number(durationMsRat.d),
    durationMsExact: formatRational(durationMsRat),
    originalStartMs: formatRational(ticksToMs(startPts, input.timeBase)),
    originalStartPts: startPts,
    endPts: input.endPts,
    reliableEndKnown: input.endPts !== null,
    rotationDeg: input.rotationDeg,
    width: input.width,
    height: input.height,
    editList: { mediaTime: startPts, segmentDurationTicks: Number(durationTicks) },
    proxyMapping: { source: `${input.name}-proxy`, mappedToSameVersion: true },
    proxyMappingKnown: input.proxyMappingKnown ?? true,
    originalPts: [...input.originalPts],
    frames,
  }
}

type FrameSampleInput = Parameters<typeof buildFrameOracleSample>[0]

function buildFrameRows(input: FrameSampleInput, startPts: number): FrameRow[] {
  const orientation = `${input.rotationDeg}deg`
  return input.originalPts.map((p, index) => ({
    index,
    pts: p - startPts,
    originalPts: p,
    timeBase: { ...input.timeBase },
    burnedLabel: String(index),
    orientation,
  }))
}

function frameSourceSha256(input: FrameSampleInput, markerNamespace: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        name: input.name,
        version: input.version,
        markerNamespace,
        pts: input.originalPts,
        endPts: input.endPts,
        timeBase: input.timeBase,
        rotationDeg: input.rotationDeg,
        width: input.width,
        height: input.height,
      }),
    )
    .digest('hex')
}

function hasReliableEnd(table: FrameOracleTable): boolean {
  return table.reliableEndKnown && table.endPts !== null && table.frames.length > 0
}
function hasUsableMapping(table: FrameOracleTable): boolean {
  return table.proxyMappingKnown && (table.proxyMapping === null || table.proxyMapping.mappedToSameVersion)
}
function sameTimeBase(value: unknown, expected: TimeBase): boolean {
  if (!value || typeof value !== 'object') return false
  const actual = value as Partial<TimeBase>
  return actual.num === expected.num && actual.den === expected.den
}

function frameTimelineMatches(frame: FrameRow, pts: number, index: number, table: FrameOracleTable): boolean {
  return (
    frame.index === index &&
    frame.originalPts === pts &&
    frame.pts === pts - table.originalStartPts &&
    sameTimeBase(frame.timeBase, table.timeBase)
  )
}

function frameContentMatches(frame: FrameRow, rotationDeg: number): boolean {
  return (
    frame.orientation === `${rotationDeg}deg` &&
    typeof frame.burnedLabel === 'string' &&
    frame.burnedLabel.trim() !== ''
  )
}

function validFrameAt(table: FrameOracleTable, index: number, pts: number): boolean {
  const frame = table.frames[index]
  if (frame === undefined || !Number.isSafeInteger(pts)) return false
  return frameTimelineMatches(frame, pts, index, table) && frameContentMatches(frame, table.rotationDeg)
}

function validTimeline(table: FrameOracleTable) {
  const { originalPts, originalStartPts, endPts, frames, editList } = table
  if (originalPts[0] !== originalStartPts || frames.length !== originalPts.length) return false
  if (!Number.isSafeInteger(endPts) || editList?.mediaTime !== originalStartPts) return false
  if (editList.segmentDurationTicks !== endPts! - originalStartPts) return false
  return originalPts.every((pts, i) => validFrameAt(table, i, pts))
}
function ptsStrictlyIncreasing(pts: number[]): boolean {
  return pts.every((p, i) => i === 0 || p > pts[i - 1]!)
}
export function assertFrameOracle(table: FrameOracleTable): { ok: true } | { ok: false; reason: string } {
  if (!hasReliableEnd(table))
    return { ok: false, reason: '末点不明：缺少可靠展示结束时间，无法判定末帧展示区间' }
  if (!hasUsableMapping(table))
    return { ok: false, reason: '代理映射缺口：代理时间无法映射回同一所看版本，无法判定' }
  if (![table.timeBase.num, table.timeBase.den].every((v) => Number.isSafeInteger(v) && v > 0))
    return { ok: false, reason: '时间基准无效' }
  if (!validTimeline(table)) return { ok: false, reason: '帧表起点、编辑列表或烧录帧与 PTS 不一致' }
  if (!ptsStrictlyIncreasing(table.originalPts)) return { ok: false, reason: 'PTS 非严格递增' }
  if (table.endPts! <= table.originalPts[table.originalPts.length - 1]!)
    return { ok: false, reason: '末点必须大于最后一帧原始 PTS' }
  return { ok: true }
}

export type FrameLookupResult =
  | {
      ok: true
      frameIndex: number
      framePts: number
      originalPts: number
      displayIntervalMs: [string, string]
      normalizedMs: string
      neighborToleranceMs: 0
      burnedLabel: string
    }
  | { ok: false; reason: string; userPrompt: string }

/**
 * 左闭右开精确命中，邻帧容差为 0，单位毫秒（支持分数如 '125/3'）。
 * rawSourceClock=true 时输入按源原始 PTS 时钟毫秒解释，输出 normalizedMs 为首帧归零后的毫秒。
 */
export function lookupFrameByExactTime(
  table: FrameOracleTable,
  pointMs: RationalInput,
  options?: { rawSourceClock?: boolean },
): FrameLookupResult {
  const check = assertFrameOracle(table)
  if (!check.ok) return { ok: false, reason: check.reason, userPrompt: `无法判定展示帧：${check.reason}` }
  const rawClock = options?.rawSourceClock ?? false
  const parsedPoint = (() => {
    try {
      return { ok: true as const, value: parseRational(String(pointMs)) }
    } catch (error) {
      return { ok: false as const, detail: error instanceof Error ? error.message : String(error) }
    }
  })()
  if (!parsedPoint.ok) {
    return {
      ok: false,
      reason: `时间点无法解析：${parsedPoint.detail}`,
      userPrompt: '无法判定展示帧：时间点格式无效',
    }
  }
  const query = parsedPoint.value
  const startMs = ticksToMs(table.originalStartPts, table.timeBase)
  const norm = (ms: Rational) => (rawClock ? ms : add(ms, neg(startMs)))
  const loList = table.originalPts.map((p) => norm(ticksToMs(p, table.timeBase)))
  const end = norm(ticksToMs(table.endPts!, table.timeBase))
  for (let i = 0; i < loList.length; i++) {
    const hi = i + 1 < loList.length ? loList[i + 1]! : end
    if (cmp(query, loList[i]!) >= 0 && cmp(query, hi) < 0) {
      const normQuery = rawClock ? add(query, neg(startMs)) : query
      return hitResult(table, i, loList[i]!, hi, normQuery)
    }
  }
  return {
    ok: false,
    reason: '展示点越界（不在任一左闭右开展示区间内）',
    userPrompt: '无法判定展示帧：时间点超出可判定区间',
  }
}

function hitResult(
  table: FrameOracleTable,
  i: number,
  lo: Rational,
  hi: Rational,
  query: Rational,
): FrameLookupResult {
  const frame = table.frames[i]!
  return {
    ok: true,
    frameIndex: frame.index,
    framePts: frame.pts,
    originalPts: frame.originalPts,
    displayIntervalMs: [formatRational(lo), formatRational(hi)],
    normalizedMs: formatRational(query),
    neighborToleranceMs: 0,
    burnedLabel: frame.burnedLabel,
  }
}

const cfrA = {
  name: 'CFR-A',
  timeBase: { num: 1, den: 12000 },
  originalPts: Array.from({ length: 50 }, (_, i) => i * 480),
  endPts: 24000,
  fps: 25,
  rotationDeg: 0,
  width: 1920,
  height: 1080,
}

export const CFR_A_V1 = buildFrameOracleSample({ ...cfrA, version: 'v1' })
export const CFR_A_V2_SAME_NAME = buildFrameOracleSample({
  ...cfrA,
  version: 'v2',
  markerNamespace: 'CFR-A-v2-burned-other-marker',
})

export const VFR_B_V1: FrameOracleTable = {
  ...buildFrameOracleSample({
    name: 'VFR-B',
    version: 'v1',
    timeBase: { num: 1, den: 1000 },
    originalPts: [500, 540, 620, 650],
    endPts: 710,
    rotationDeg: 90,
    width: 1920,
    height: 1080,
  }),
  proxyMapping: { source: 'proxy-v1', mappedToSameVersion: true },
}

export const CFR_24_PRECISION: FrameOracleTable = {
  ...buildFrameOracleSample({
    name: 'CFR-24-precision',
    version: 'v1',
    timeBase: { num: 1, den: 12000 },
    originalPts: Array.from({ length: 24 }, (_, i) => i * 500),
    endPts: 12000,
    fps: 24,
    rotationDeg: 0,
    width: 640,
    height: 360,
  }),
  firstBoundaryMsFraction: '125/3',
}

export function evaluateIndependentIntervals(table: FrameOracleTable) {
  return table.frames.map((f, i) => {
    const lo = ticksToMs(f.pts, table.timeBase)
    const hiTicks =
      i + 1 < table.frames.length ? table.frames[i + 1]!.pts : table.endPts! - table.originalStartPts
    const hi = ticksToMs(hiTicks, table.timeBase)
    const mid = normalize(lo.n * hi.d + hi.n * lo.d, 2n * lo.d * hi.d)
    const hit = lookupFrameByExactTime(table, formatRational(mid))
    return { ok: hit.ok && hit.frameIndex === i }
  })
}
