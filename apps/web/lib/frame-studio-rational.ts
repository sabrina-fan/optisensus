export type Rational = { readonly n: bigint; readonly d: bigint }

export type StudioTimeBase = {
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
}

export type FrameMediaTime = StudioTimeBase & { readonly pts: number }

export type FrameMapping = {
  readonly version: string
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly frameIndex: number
  readonly frameStartPts: number
  readonly frameEndPts: number
  /** 源首帧绝对 PTS；用于把展示时钟与绝对帧表显式分开。旧映射缺省为 0。 */
  readonly sourceFirstPts?: number
}

export type StudioProbeTiming = StudioTimeBase & {
  readonly firstPts: number
  readonly durationPts: number
  readonly frameRateNumerator: number
  readonly frameRateDenominator: number
  readonly endConfirmed: boolean
}

const ZERO = 0n

function abs(value: bigint): bigint {
  return value < ZERO ? -value : value
}

function gcd(left: bigint, right: bigint): bigint {
  let a = abs(left)
  let b = abs(right)
  while (b !== ZERO) {
    const next = a % b
    a = b
    b = next
  }
  return a === ZERO ? 1n : a
}

export function normalizeRational(numerator: bigint, denominator: bigint): Rational {
  if (denominator === ZERO) throw new RangeError('分母不能为 0')
  const sign = denominator < ZERO ? -1n : 1n
  const divisor = gcd(numerator * sign, denominator * sign === ZERO ? 1n : denominator * sign)
  const divisorSafe = divisor === ZERO ? 1n : divisor
  return { n: (numerator * sign) / divisorSafe, d: (denominator * sign) / divisorSafe }
}

function parseDecimalRational(text: string): Rational | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0 || trimmed.length > 80) return undefined
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/u.exec(trimmed)
  if (!match) return undefined
  const sign = match[1] === '-' ? -1n : 1n
  const whole = match[2] ?? '0'
  const fraction = match[3] ?? ''
  const digits = `${whole}${fraction}`
  if (digits.length > 72) return undefined
  return normalizeRational(sign * BigInt(digits), 10n ** BigInt(fraction.length))
}

function formatRational(value: Rational): string {
  return value.d === 1n ? String(value.n) : `${value.n}/${value.d}`
}

function formatFixedHalfUp(value: Rational, digits: number): string {
  if (!Number.isInteger(digits) || digits < 0) throw new RangeError('小数位数无效')
  const negative = value.n < ZERO
  const absolute = negative ? -value.n : value.n
  const scale = 10n ** BigInt(digits)
  let quotient = (absolute * scale) / value.d
  const remainder = (absolute * scale) % value.d
  if (remainder * 2n >= value.d) quotient += 1n
  const sign = negative && quotient !== ZERO ? '-' : ''
  if (digits === 0) return `${sign}${quotient}`
  const padded = String(quotient).padStart(digits + 1, '0')
  const cut = padded.length - digits
  return `${sign}${padded.slice(0, cut)}.${padded.slice(cut)}`
}

export function timeBaseEqual(left: StudioTimeBase, right: StudioTimeBase): boolean {
  return (
    BigInt(left.timeBaseNumerator) * BigInt(right.timeBaseDenominator) ===
    BigInt(left.timeBaseDenominator) * BigInt(right.timeBaseNumerator)
  )
}

function pointToSeconds(point: FrameMediaTime): Rational {
  return normalizeRational(
    BigInt(point.pts) * BigInt(point.timeBaseNumerator),
    BigInt(point.timeBaseDenominator),
  )
}

export function secondsToPoint(
  secondsText: string,
  timeBase: StudioTimeBase,
):
  | { readonly ok: true; readonly point: FrameMediaTime }
  | { readonly ok: false; readonly code: 'TIME_NOT_REPRESENTABLE'; readonly message: string } {
  const seconds = parseDecimalRational(secondsText)
  if (seconds === undefined || seconds.n < ZERO) {
    return { ok: false, code: 'TIME_NOT_REPRESENTABLE', message: '请求时间无效，需为非负十进制秒数' }
  }
  const ticks = normalizeRational(
    seconds.n * BigInt(timeBase.timeBaseDenominator),
    seconds.d * BigInt(timeBase.timeBaseNumerator),
  )
  if (ticks.d !== 1n || ticks.n < ZERO || ticks.n > BigInt(Number.MAX_SAFE_INTEGER)) {
    return {
      ok: false,
      code: 'TIME_NOT_REPRESENTABLE',
      message: '所选时间无法用整数时间基 PTS 精确表示，不取整也不吸附',
    }
  }
  const pts = Number(ticks.n)
  if (!Number.isSafeInteger(pts)) {
    return { ok: false, code: 'TIME_NOT_REPRESENTABLE', message: '请求时间超出安全整数范围' }
  }
  return {
    ok: true,
    point: {
      pts,
      timeBaseNumerator: timeBase.timeBaseNumerator,
      timeBaseDenominator: timeBase.timeBaseDenominator,
    },
  }
}

function validSourceFirstPts(value: number | undefined): number | undefined {
  if (value === undefined) return 0
  return Number.isSafeInteger(value) ? value : undefined
}

/** 界面输入是相对源首帧的展示秒数；解析为绝对帧表/任务坐标（保存 PTS 与源首帧偏移）。 */
export function displaySecondsToSourcePoint(
  secondsText: string,
  probe: StudioProbeTiming,
):
  | { readonly ok: true; readonly point: FrameMediaTime }
  | { readonly ok: false; readonly code: 'TIME_NOT_REPRESENTABLE'; readonly message: string } {
  const firstPts = validSourceFirstPts(probe.firstPts)
  if (firstPts === undefined) {
    return { ok: false, code: 'TIME_NOT_REPRESENTABLE', message: '视频源首帧 PTS 无效，无法定位显示帧' }
  }
  const display = secondsToPoint(secondsText, probe)
  if (!display.ok) return display
  const pts = firstPts + display.point.pts
  if (!Number.isSafeInteger(pts)) {
    return { ok: false, code: 'TIME_NOT_REPRESENTABLE', message: '请求时间超出安全整数范围' }
  }
  return { ok: true, point: { ...display.point, pts } }
}

export function pointToExactSeconds(point: FrameMediaTime): number {
  return (point.pts * point.timeBaseNumerator) / point.timeBaseDenominator
}

/** 绝对源 PTS 换算为浏览器展示/播放时间（相对源首帧），不用于源 PTS 审计。 */
export function pointToDisplayExactSeconds(point: FrameMediaTime, sourceFirstPts = 0): number | undefined {
  const firstPts = validSourceFirstPts(sourceFirstPts)
  if (firstPts === undefined || point.pts < firstPts) return undefined
  return ((point.pts - firstPts) * point.timeBaseNumerator) / point.timeBaseDenominator
}

export function savedSecondsOfPoint(point: FrameMediaTime, sourceFirstPts = 0): string {
  const firstPts = validSourceFirstPts(sourceFirstPts)
  if (firstPts === undefined || point.pts < firstPts) {
    throw new RangeError('请求点早于源首帧，无法保存展示时间')
  }
  const numerator = (BigInt(point.pts) - BigInt(firstPts)) * BigInt(point.timeBaseNumerator) * 1000n
  const denominator = BigInt(point.timeBaseDenominator)
  const whole = numerator / denominator
  const remainder = numerator % denominator
  const rounded = remainder * 2n >= denominator ? whole + 1n : whole
  return `${rounded / 1000n}.${String(rounded % 1000n).padStart(3, '0')}`
}

export function formatAttachmentSeconds(savedSeconds: string): string {
  const parsed = parseDecimalRational(savedSeconds)
  if (parsed === undefined) return '0.00'
  return formatFixedHalfUp(parsed, 2)
}

export function attachmentLabel(savedSeconds: string, fileName: string): string {
  return `${formatAttachmentSeconds(savedSeconds)}s · ${fileName}`
}

export function frameMarker(sequence: number, savedSeconds: string, versionId: string): string {
  return `[cy-frame seq=${sequence} seconds=${savedSeconds} version=${versionId}]`
}

export function parseFrameMarker(
  marker: string,
): { readonly sequence: number; readonly savedSeconds: string; readonly versionId: string } | undefined {
  const match =
    /^\[cy-frame seq=([1-9]\d*) seconds=(0|[1-9]\d{0,4})\.(\d{3}) version=([A-Za-z0-9._:-]{1,128})\]$/u.exec(
      marker,
    )
  if (!match) return undefined
  const sequence = Number(match[1])
  const whole = Number(match[2])
  const savedSeconds = `${match[2]}.${match[3]}`
  const versionId = match[4]!
  if (!Number.isSafeInteger(sequence) || sequence < 1) return undefined
  if (whole > 10_800 || (whole === 10_800 && match[3] !== '000')) return undefined
  return { sequence, savedSeconds, versionId }
}

export function scaledDimensions(
  width: number,
  height: number,
  maxLongEdge: number,
): { readonly width: number; readonly height: number } {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new RangeError('图片尺寸无效')
  }
  const longEdge = Math.max(width, height)
  if (longEdge <= maxLongEdge) return { width, height }
  const roundHalfUp = (value: number): number => Math.max(1, Math.floor(value + 0.5))
  if (width >= height) {
    return { width: maxLongEdge, height: roundHalfUp((height * maxLongEdge) / width) }
  }
  return { width: roundHalfUp((width * maxLongEdge) / height), height: maxLongEdge }
}

export function screenshotDimensions(
  width: number,
  height: number,
  rotation: 0 | 90 | 180 | 270 = 0,
): { readonly width: number; readonly height: number } {
  const swap = rotation === 90 || rotation === 270
  return scaledDimensions(swap ? height : width, swap ? width : height, 1280)
}

export function displayDimensions(
  width: number,
  height: number,
  rotation: 0 | 90 | 180 | 270,
): { readonly displayWidth: number; readonly displayHeight: number } {
  const swap = rotation === 90 || rotation === 270
  return { displayWidth: swap ? height : width, displayHeight: swap ? width : height }
}

export function reconstructPtsFromMediaTime(
  mediaTimeSeconds: number,
  timeBase: StudioTimeBase,
): { readonly ok: true; readonly pts: number } | { readonly ok: false; readonly message: string } {
  if (!Number.isFinite(mediaTimeSeconds) || mediaTimeSeconds < 0) {
    return { ok: false, message: '浏览器未报告有效的实际显示帧时间，无法证明实际 PTS' }
  }
  const seconds = parseDecimalRational(String(mediaTimeSeconds))
  if (seconds === undefined) {
    return { ok: false, message: '浏览器显示帧时间无法转换为精确有理数，无法证明实际 PTS' }
  }
  const scaledNumerator = seconds.n * BigInt(timeBase.timeBaseDenominator)
  const scaledDenominator = seconds.d * BigInt(timeBase.timeBaseNumerator)
  if (scaledDenominator <= ZERO) {
    return { ok: false, message: '视频时间基无效，无法证明实际 PTS' }
  }
  const floor = scaledNumerator / scaledDenominator
  const remainder = scaledNumerator % scaledDenominator
  const pts = remainder * 2n >= scaledDenominator ? floor + 1n : floor
  if (pts < ZERO || pts > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, message: '浏览器显示帧时间超出可核对范围，无法证明实际 PTS' }
  }
  const errorNumerator = abs(scaledNumerator - pts * scaledDenominator)
  // requestVideoFrameCallback 在 Chromium 以微秒精度报告 mediaTime（最多舍入 0.5µs，如 12500/300000 报 0.041667）。
  // 仅当误差不超过 0.5µs 且严格小于半个 tick（唯一整数 PTS，非半点取整）时才认定；否则提示无法证明，不吸附邻帧。
  const errorSecondsDenominator = seconds.d * BigInt(timeBase.timeBaseDenominator)
  const uniqueWithinTick = errorNumerator * 2n < seconds.d * BigInt(timeBase.timeBaseNumerator)
  const withinReportPrecision = errorNumerator * 2_000_000n <= errorSecondsDenominator
  if (!uniqueWithinTick || !withinReportPrecision) {
    return {
      ok: false,
      message: `浏览器显示帧时间 ${String(mediaTimeSeconds)} 无法唯一映射到整数 PTS，不取整猜帧`,
    }
  }
  return { ok: true, pts: Number(pts) }
}

type BrowserFrameInput = {
  readonly mediaTimeSeconds: number | null | undefined
  readonly hasFrameCallback: boolean
  readonly timeBase: StudioTimeBase
  readonly mapping: FrameMapping
  readonly sourceFirstPts?: number
  readonly browserFirstPts?: number
}

type BrowserFrameProof =
  | { readonly ok: true; readonly actualPts: number }
  | {
      readonly ok: false
      readonly code: 'BROWSER_FRAME_UNPROVEN' | 'BROWSER_FRAME_MISMATCH'
      readonly message: string
    }

export function proveBrowserDisplayedFrame(input: BrowserFrameInput): BrowserFrameProof {
  if (!input.hasFrameCallback || input.mediaTimeSeconds === undefined || input.mediaTimeSeconds === null) {
    return {
      ok: false,
      code: 'BROWSER_FRAME_UNPROVEN',
      message: '浏览器未能报告实际显示帧时间（requestVideoFrameCallback），无法确认所见帧，不吸附猜帧',
    }
  }
  const reconstructed = reconstructPtsFromMediaTime(input.mediaTimeSeconds, input.timeBase)
  if (!reconstructed.ok) {
    return { ok: false, code: 'BROWSER_FRAME_UNPROVEN', message: reconstructed.message }
  }
  return compareBrowserFrame(input, reconstructed.pts)
}

function compareBrowserFrame(input: BrowserFrameInput, observedPts: number): BrowserFrameProof {
  const firstPts = validSourceFirstPts(input.sourceFirstPts ?? input.mapping.sourceFirstPts)
  if (firstPts === undefined) {
    return { ok: false, code: 'BROWSER_FRAME_UNPROVEN', message: '源首帧 PTS 无效，无法证明实际 PTS' }
  }
  const origin = input.browserFirstPts ?? 0
  if (origin !== 0 && origin !== firstPts)
    return { ok: false, code: 'BROWSER_FRAME_UNPROVEN', message: '浏览器起点与原片不一致，无法证明实际 PTS' }
  const actualPts = observedPts - origin + firstPts
  if (!Number.isSafeInteger(actualPts)) {
    return {
      ok: false,
      code: 'BROWSER_FRAME_UNPROVEN',
      message: '浏览器显示帧超出可核对范围，无法证明实际 PTS',
    }
  }
  if (actualPts < input.mapping.frameStartPts || actualPts >= input.mapping.frameEndPts) {
    return {
      ok: false,
      code: 'BROWSER_FRAME_MISMATCH',
      message: '浏览器实际显示帧与定位映射不一致，请重新定位后再附图',
    }
  }
  return { ok: true, actualPts }
}

export function formatRationalTime(point: FrameMediaTime, sourceFirstPts?: number): string {
  if (sourceFirstPts === undefined) {
    const seconds = pointToSeconds(point)
    return `${formatRational(seconds)} s（PTS ${point.pts} / 时基 ${point.timeBaseNumerator}/${point.timeBaseDenominator}）`
  }
  const firstPts = validSourceFirstPts(sourceFirstPts)
  if (firstPts === undefined || point.pts < firstPts) {
    return `原始 PTS ${point.pts} / 时基 ${point.timeBaseNumerator}/${point.timeBaseDenominator}（源首帧无效）`
  }
  const display = normalizeRational(
    (BigInt(point.pts) - BigInt(firstPts)) * BigInt(point.timeBaseNumerator),
    BigInt(point.timeBaseDenominator),
  )
  return `展示 ${formatRational(display)} s（原始 PTS ${point.pts} / 时基 ${point.timeBaseNumerator}/${point.timeBaseDenominator}，源首帧 PTS ${firstPts}）`
}
