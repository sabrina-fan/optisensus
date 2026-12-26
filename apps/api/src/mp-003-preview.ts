import type { CropRegionV3, MediaTime, ProbeResultV3, SelectionPolicy } from './mp-003-contract.ts'

type Rational = { readonly n: bigint; readonly d: bigint }

export type PreviewGeometry = {
  readonly ok: true
  readonly width: number
  readonly height: number
  readonly codedWidth: number
  readonly codedHeight: number
  readonly rotation: 0 | 90 | 180 | 270
  readonly swapped: boolean
  readonly orientation: 'landscape' | 'portrait' | 'square'
}

type PreviewFailureCode = 'INVALID_PROBE' | 'INVALID_TIME' | 'OUT_OF_RANGE' | 'INVALID_CROP'

export type PreviewFailure = {
  readonly ok: false
  readonly code: PreviewFailureCode
  readonly reason: string
}

export type PreviewTimeMapping = {
  readonly ok: true
  readonly selection: Extract<SelectionPolicy, { readonly strategy: 'timestamp' }>
  readonly requestedSeconds: string
  readonly pointSeconds: string
  readonly durationSeconds: string
  readonly timeBase: { readonly num: number; readonly den: number }
  readonly geometry: PreviewGeometry
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value
}

function gcd(left: bigint, right: bigint): bigint {
  let a = abs(left)
  let b = abs(right)
  while (b !== 0n) {
    const next = a % b
    a = b
    b = next
  }
  return a
}

function reduce(n: bigint, d: bigint): Rational {
  if (d === 0n) return { n: 0n, d: 1n }
  const divisor = gcd(n, d)
  const sign = d < 0n ? -1n : 1n
  return { n: (n / divisor) * sign, d: abs(d / divisor) }
}

function formatRational(value: Rational): string {
  const reduced = reduce(value.n, value.d)
  return reduced.d === 1n ? reduced.n.toString() : `${reduced.n}/${reduced.d}`
}

function previewText(value: string | number): string {
  return typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value.trim()
}

function parseFractionText(text: string): Rational | undefined {
  const fraction = /^(-?)(\d+)\/(\d+)$/u.exec(text)
  if (fraction === null) return undefined
  const denominator = BigInt(fraction[3]!)
  if (denominator === 0n) return undefined
  const numerator = BigInt(fraction[2]!)
  return reduce(fraction[1] === '-' ? -numerator : numerator, denominator)
}

function parseDecimalText(text: string): Rational | undefined {
  const decimal = /^(-?)(\d+)(?:\.(\d+))?$/u.exec(text)
  if (decimal === null) return undefined
  const whole = BigInt(decimal[2]!)
  const fractionalDigits = decimal[3] ?? ''
  const denominator = 10n ** BigInt(fractionalDigits.length)
  const fractional = fractionalDigits.length === 0 ? 0n : BigInt(fractionalDigits)
  const numerator = whole * denominator + fractional
  return reduce(decimal[1] === '-' ? -numerator : numerator, denominator)
}

export function parsePreviewSeconds(value: string | number): Rational | undefined {
  const text = previewText(value)
  if (text.length === 0) return undefined
  return parseFractionText(text) ?? parseDecimalText(text)
}

function compare(left: Rational, right: Rational): number {
  const value = left.n * right.d - right.n * left.d
  return value < 0n ? -1 : value > 0n ? 1 : 0
}

function validPositiveInt(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max
}

function validProbeDimensions(probe: ProbeResultV3): boolean {
  return (
    validPositiveInt(probe.width, 8192) &&
    validPositiveInt(probe.height, 8192) &&
    validPositiveInt(probe.codedWidth, 8192) &&
    validPositiveInt(probe.codedHeight, 8192)
  )
}

function validProbeTimeFields(probe: ProbeResultV3): boolean {
  return (
    validPositiveInt(probe.durationPts) &&
    validPositiveInt(probe.timeBaseNumerator) &&
    validPositiveInt(probe.timeBaseDenominator) &&
    validPositiveInt(probe.frameRateNumerator) &&
    validPositiveInt(probe.frameRateDenominator)
  )
}

function validProbeCursor(probe: ProbeResultV3): boolean {
  return Number.isSafeInteger(probe.firstPts) && typeof probe.endConfirmed === 'boolean'
}

function validRotation(rotation: unknown): rotation is 0 | 90 | 180 | 270 {
  return rotation === 0 || rotation === 90 || rotation === 180 || rotation === 270
}

function isQuarterTurn(rotation: 0 | 90 | 180 | 270): boolean {
  return rotation === 90 || rotation === 270
}

function orientationOf(width: number, height: number): PreviewGeometry['orientation'] {
  if (width > height) return 'landscape'
  if (width < height) return 'portrait'
  return 'square'
}

export type PreviewGeometryOptions = {
  readonly requireDisplayGeometryMatch?: boolean
}

function probeGeometryFailure(
  probe: ProbeResultV3,
  requireDisplayGeometryMatch: boolean,
): PreviewFailure | undefined {
  if (!validProbeDimensions(probe) || !validProbeTimeFields(probe) || !validProbeCursor(probe)) {
    return { ok: false, code: 'INVALID_PROBE', reason: '探测参数不完整' }
  }
  if (!validRotation(probe.rotation)) {
    return { ok: false, code: 'INVALID_PROBE', reason: '旋转方向无效' }
  }
  const swapped = isQuarterTurn(probe.rotation)
  const expectedWidth = swapped ? probe.codedHeight : probe.codedWidth
  const expectedHeight = swapped ? probe.codedWidth : probe.codedHeight
  if (requireDisplayGeometryMatch && (probe.width !== expectedWidth || probe.height !== expectedHeight)) {
    return { ok: false, code: 'INVALID_PROBE', reason: '展示尺寸与编码尺寸和旋转不一致' }
  }
  return undefined
}

export function previewGeometryOf(
  probe: ProbeResultV3,
  options: PreviewGeometryOptions = {},
): PreviewGeometry | PreviewFailure {
  const failure = probeGeometryFailure(probe, options.requireDisplayGeometryMatch ?? true)
  if (failure !== undefined) return failure
  const rotation = probe.rotation as 0 | 90 | 180 | 270
  return {
    ok: true,
    width: probe.width,
    height: probe.height,
    codedWidth: probe.codedWidth,
    codedHeight: probe.codedHeight,
    rotation,
    swapped: isQuarterTurn(rotation),
    orientation: orientationOf(probe.width, probe.height),
  }
}

export function previewDurationSeconds(probe: ProbeResultV3): Rational | undefined {
  const geometry = previewGeometryOf(probe)
  if (!geometry.ok) return undefined
  return reduce(
    BigInt(probe.durationPts) * BigInt(probe.timeBaseNumerator),
    BigInt(probe.timeBaseDenominator),
  )
}

export function mapPreviewTime(
  probe: ProbeResultV3,
  seconds: string | number,
): PreviewTimeMapping | PreviewFailure {
  const geometry = previewGeometryOf(probe)
  if (!geometry.ok) return geometry
  const requested = parsePreviewSeconds(seconds)
  if (requested === undefined) {
    return { ok: false, code: 'INVALID_TIME', reason: '预览时间格式无效' }
  }
  if (requested.n < 0n) {
    return { ok: false, code: 'OUT_OF_RANGE', reason: '预览时间点为负' }
  }
  const duration = reduce(
    BigInt(probe.durationPts) * BigInt(probe.timeBaseNumerator),
    BigInt(probe.timeBaseDenominator),
  )
  if (compare(requested, duration) >= 0) {
    return { ok: false, code: 'OUT_OF_RANGE', reason: '预览时间点超出可判定区间' }
  }
  const ticks =
    (requested.n * BigInt(probe.timeBaseDenominator)) / (requested.d * BigInt(probe.timeBaseNumerator))
  if (ticks < 0n || ticks >= BigInt(probe.durationPts) || ticks > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, code: 'OUT_OF_RANGE', reason: '预览时间点超出可判定区间' }
  }
  const point: MediaTime = {
    pts: Number(ticks),
    timeBaseNumerator: probe.timeBaseNumerator,
    timeBaseDenominator: probe.timeBaseDenominator,
  }
  return {
    ok: true,
    selection: { strategy: 'timestamp', point },
    requestedSeconds: formatRational(requested),
    pointSeconds: formatRational({
      n: ticks * BigInt(probe.timeBaseNumerator),
      d: BigInt(probe.timeBaseDenominator),
    }),
    durationSeconds: formatRational(duration),
    timeBase: { num: probe.timeBaseNumerator, den: probe.timeBaseDenominator },
    geometry,
  }
}

export type TailSelection =
  | { readonly ok: true; readonly selection: { readonly strategy: 'tail' } }
  | PreviewFailure

export function tailSelectionOf(probe: ProbeResultV3): TailSelection {
  const geometry = previewGeometryOf(probe)
  if (!geometry.ok) return geometry
  if (!probe.endConfirmed) {
    return {
      ok: false,
      code: 'INVALID_PROBE',
      reason: probe.endReason ?? 'end_not_confirmed',
    }
  }
  return { ok: true, selection: { strategy: 'tail' } }
}

export type PreviewCropResult = { readonly ok: true; readonly region: CropRegionV3 } | PreviewFailure

function validPreviewCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validPreviewBox(box: {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}): boolean {
  const coordinates: readonly unknown[] = [box.x, box.y, box.width, box.height]
  if (!coordinates.every(validPreviewCoordinate)) return false
  return box.width >= 2 && box.height >= 2 && box.width % 2 === 0 && box.height % 2 === 0
}

export function cropRegionFromPreview(
  probe: ProbeResultV3,
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): PreviewCropResult {
  const geometry = previewGeometryOf(probe)
  if (!geometry.ok) return geometry
  if (!validPreviewBox(box) || box.x + box.width > geometry.width || box.y + box.height > geometry.height) {
    return { ok: false, code: 'INVALID_CROP', reason: '预览裁切区域无效或越界' }
  }
  return {
    ok: true,
    region: { x: box.x, y: box.y, width: box.width, height: box.height },
  }
}
