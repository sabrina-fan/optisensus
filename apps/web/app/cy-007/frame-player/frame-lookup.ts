import { validateMapping, type ValidatedMapping } from './mapping-validation.ts'
import {
  add,
  compare,
  formatRational,
  multiply,
  normalize,
  parseRational,
  subtract,
  ticksToMs,
} from './rational.ts'
import type {
  Fail,
  FrameHit,
  FrameLookupResult,
  MappingFailureCode,
  Rational,
  RationalInput,
  VersionMapping,
} from './positioning-types.ts'

function lookupFailure(
  code: MappingFailureCode,
  reason: string,
  userPrompt: string,
): Fail<MappingFailureCode> {
  return { ok: false, code, reason, userPrompt }
}

function parseQuery(pointMs: RationalInput): { ok: true; query: Rational } | Fail<MappingFailureCode> {
  try {
    return { ok: true, query: parseRational(pointMs) }
  } catch {
    return lookupFailure('invalid-time', '时间点无法解析', '无法判定展示帧：时间点格式无效，未派发')
  }
}

function hitGap(
  mapping: VersionMapping,
  check: ValidatedMapping,
  relative: Rational,
): Fail<MappingFailureCode> | null {
  for (const gap of mapping.presentationGaps ?? []) {
    const gapStart = ticksToMs(gap.startPts - check.startPts, check.timeBase)
    const gapEnd = ticksToMs(gap.endPts - check.startPts, check.timeBase)
    if (compare(relative, gapStart) >= 0 && compare(relative, gapEnd) < 0) {
      return lookupFailure(
        'gap',
        '展示点在展示空隙内，没有可显示帧',
        '无法判定展示帧：定位落在展示空隙，未派发',
      )
    }
  }
  return null
}

function frameInterval(
  mapping: VersionMapping,
  check: ValidatedMapping,
  index: number,
): { low: Rational; high: Rational } {
  const pts = mapping.originalPts[index]!
  const low = ticksToMs(pts - check.startPts, check.timeBase)
  const high =
    index + 1 < mapping.originalPts.length
      ? ticksToMs(mapping.originalPts[index + 1]! - check.startPts, check.timeBase)
      : ticksToMs(check.endPts - check.startPts, check.timeBase)
  return { low, high }
}

function buildHit(input: {
  check: ValidatedMapping
  mapping: VersionMapping
  index: number
  relative: Rational
  rawSourceClock: boolean
  startMs: Rational
}): FrameHit {
  const { low, high } = frameInterval(input.mapping, input.check, input.index)
  const displayLow = input.rawSourceClock ? add(low, input.startMs) : low
  const displayHigh = input.rawSourceClock ? add(high, input.startMs) : high
  const pts = input.mapping.originalPts[input.index]!
  return {
    ok: true,
    frameIndex: input.index,
    framePts: pts - input.check.startPts,
    originalPts: pts,
    timeBase: { ...input.check.timeBase },
    displayIntervalMs: [formatRational(displayLow), formatRational(displayHigh)],
    normalizedMs: formatRational(input.relative),
    burnedLabel: input.check.burnedLabels[input.index]!,
    neighborToleranceMs: 0,
  }
}

function findFrameHit(
  mapping: VersionMapping,
  check: ValidatedMapping,
  relative: Rational,
  startMs: Rational,
  rawSourceClock: boolean,
): FrameLookupResult {
  for (let index = 0; index < mapping.originalPts.length; index += 1) {
    const { low, high } = frameInterval(mapping, check, index)
    if (compare(relative, low) >= 0 && compare(relative, high) < 0) {
      return buildHit({ check, mapping, index, relative, rawSourceClock, startMs })
    }
  }
  return lookupFailure('gap', '展示点未落在任何帧区间', '无法判定展示帧：定位未落在帧区间，未派发')
}

export function lookupFrame(
  mapping: VersionMapping,
  pointMs: RationalInput,
  options?: { rawSourceClock?: boolean },
): FrameLookupResult {
  const check = validateMapping(mapping)
  if (!check.ok) return check
  const parsed = parseQuery(pointMs)
  if (!parsed.ok) return parsed
  const rawSourceClock = options?.rawSourceClock === true
  const startMs = ticksToMs(check.startPts, check.timeBase)
  const relative = rawSourceClock ? subtract(parsed.query, startMs) : parsed.query
  const endMs = ticksToMs(check.endPts - check.startPts, check.timeBase)
  if (compare(relative, { n: 0n, d: 1n }) < 0 || compare(relative, endMs) >= 0) {
    return lookupFailure(
      'out-of-range',
      '展示点越界，不在任一左闭右开展示区间内',
      '无法判定展示帧：时间点超出可判定区间，未派发',
    )
  }
  const gap = hitGap(mapping, check, relative)
  if (gap) return gap
  return findFrameHit(mapping, check, relative, startMs, rawSourceClock)
}

export function lookupFrameAtSeconds(mapping: VersionMapping, seconds: RationalInput): FrameLookupResult {
  let milliseconds: Rational
  try {
    milliseconds = multiply(parseRational(seconds), 1000n)
  } catch {
    return lookupFailure('invalid-time', '时间点无法解析', '无法判定展示帧：时间点格式无效，未派发')
  }
  return lookupFrame(mapping, formatRational(milliseconds))
}

export function mappingDurationSeconds(mapping: VersionMapping): string | null {
  const check = validateMapping(mapping)
  if (!check.ok) return null
  const seconds = normalize(
    BigInt(check.endPts - check.startPts) * BigInt(check.timeBase.num),
    BigInt(check.timeBase.den),
  )
  return formatRational(seconds)
}
