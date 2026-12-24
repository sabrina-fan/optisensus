import type { ProbeResultV3 } from './mp-003-contract.ts'
import {
  mapPreviewTime,
  parsePreviewSeconds,
  previewGeometryOf,
  type PreviewTimeMapping,
} from './mp-003-preview.ts'

type Rational = { readonly n: bigint; readonly d: bigint }

export type ProxyTiming = {
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly width?: number
  readonly height?: number
}

type PreviewGap = {
  readonly kind: 'missing_frames'
  readonly startSeconds: string
  readonly endSeconds: string
  readonly prompt: string
}

type PreviewWarning = {
  readonly code: 'END_UNCONFIRMED' | 'PROXY_DURATION_EXCEEDS_SOURCE'
  readonly message: string
}

export type PreviewMapFailure = {
  readonly ok: false
  readonly code: 'INVALID_TIME' | 'OUT_OF_RANGE' | 'MISSING_FRAME' | 'INVALID_PROBE'
  readonly reason: string
  readonly prompt: string
  readonly status: number
  readonly gap?: PreviewGap
}

export type PreviewMapSuccess = {
  readonly ok: true
  readonly mapping: PreviewTimeMapping
  readonly gaps: readonly PreviewGap[]
  readonly warnings: readonly PreviewWarning[]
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
  const divisor = gcd(n, d) || 1n
  return { n: n / divisor, d: d / divisor }
}

function rationalText(value: Rational): string {
  const reduced = reduce(value.n, value.d)
  return reduced.d === 1n ? reduced.n.toString() : `${reduced.n}/${reduced.d}`
}

function durationOf(pts: number, numerator: number, denominator: number): Rational {
  return reduce(BigInt(pts) * BigInt(numerator), BigInt(denominator))
}

function compare(left: Rational, right: Rational): number {
  const value = left.n * right.d - right.n * left.d
  return value < 0n ? -1 : value > 0n ? 1 : 0
}

function missingFramesPrompt(start: string, end: string): string {
  return `代理仅覆盖到 ${start} 秒，${start}-${end} 秒区间缺少代理帧，无法映射到原片；请重新生成完整代理或直接查看原片。`
}

function gapsOf(source: Rational, proxy: Rational): PreviewGap[] {
  if (compare(proxy, source) >= 0) return []
  const startSeconds = rationalText(proxy)
  const endSeconds = rationalText(source)
  return [
    {
      kind: 'missing_frames',
      startSeconds,
      endSeconds,
      prompt: missingFramesPrompt(startSeconds, endSeconds),
    },
  ]
}

function warningsOf(probe: ProbeResultV3, source: Rational, proxy: Rational): PreviewWarning[] {
  const warnings: PreviewWarning[] = []
  if (!probe.endConfirmed) {
    const reason = probe.endReason ?? 'end_not_confirmed'
    warnings.push({
      code: 'END_UNCONFIRMED',
      message: `源视频末帧时间无法确认（${reason}），尾部缺帧可能未被检测，已拒绝猜测末点。`,
    })
  }
  if (compare(proxy, source) > 0) {
    warnings.push({
      code: 'PROXY_DURATION_EXCEEDS_SOURCE',
      message: '代理时长超过源时长，时间映射仍受源时长约束。',
    })
  }
  return warnings
}

export type PreviewCoverage = {
  readonly sourceSeconds: string
  readonly proxySeconds: string
  readonly gaps: readonly PreviewGap[]
  readonly warnings: readonly PreviewWarning[]
}

export function previewCoverageDetail(probe: ProbeResultV3, proxy: ProxyTiming): PreviewCoverage {
  const source = durationOf(probe.durationPts, probe.timeBaseNumerator, probe.timeBaseDenominator)
  const proxyDuration = durationOf(proxy.durationPts, proxy.timeBaseNumerator, proxy.timeBaseDenominator)
  return {
    sourceSeconds: rationalText(source),
    proxySeconds: rationalText(proxyDuration),
    gaps: gapsOf(source, proxyDuration),
    warnings: warningsOf(probe, source, proxyDuration),
  }
}

function previewCoverage(
  probe: ProbeResultV3,
  proxy: ProxyTiming,
): { readonly gaps: readonly PreviewGap[]; readonly warnings: readonly PreviewWarning[] } {
  const detail = previewCoverageDetail(probe, proxy)
  return { gaps: detail.gaps, warnings: detail.warnings }
}

export function previewSecondsText(pts: number, numerator: number, denominator: number): string {
  return rationalText(durationOf(pts, numerator, denominator))
}

function failureOf(
  code: PreviewMapFailure['code'],
  reason: string,
  prompt: string,
  status: number,
  gap?: PreviewGap,
): PreviewMapFailure {
  return { ok: false, code, reason, prompt, status, ...(gap === undefined ? {} : { gap }) }
}

function rangeFailure(probe: ProbeResultV3): PreviewMapFailure {
  const duration = durationOf(probe.durationPts, probe.timeBaseNumerator, probe.timeBaseDenominator)
  return failureOf(
    'OUT_OF_RANGE',
    'preview_time_out_of_range',
    `预览时间点超出可判定区间（0 至 ${rationalText(duration)} 秒，左闭右开）。`,
    422,
  )
}

function gapFailure(
  requested: Rational,
  source: Rational,
  gap: PreviewGap | undefined,
): PreviewMapFailure | undefined {
  if (gap === undefined || compare(requested, source) >= 0) return undefined
  const gapStart = previewSecondsOf(gap.startSeconds)
  if (gapStart === undefined || compare(requested, gapStart) < 0) return undefined
  return failureOf('MISSING_FRAME', 'proxy_missing_frames', gap.prompt, 422, gap)
}

function previewSecondsOf(text: string): Rational | undefined {
  return parsePreviewSeconds(text)
}

function failureFromPreview(
  mapped: Exclude<ReturnType<typeof mapPreviewTime>, { readonly ok: true }>,
  probe: ProbeResultV3,
): PreviewMapFailure {
  if (mapped.code === 'INVALID_TIME') {
    return failureOf(
      'INVALID_TIME',
      'preview_time_invalid',
      '预览时间格式无效；请输入非负秒数或有理数（如 1.234 或 1/3）。',
      400,
    )
  }
  if (mapped.code === 'INVALID_PROBE') {
    return failureOf('INVALID_PROBE', mapped.reason, `素材探测结果无效：${mapped.reason}。`, 502)
  }
  return rangeFailure(probe)
}

export function mapPreviewToSource(
  probe: ProbeResultV3,
  proxy: ProxyTiming,
  seconds: string | number,
): PreviewMapSuccess | PreviewMapFailure {
  const geometry = previewGeometryOf(probe)
  if (!geometry.ok) {
    return failureOf('INVALID_PROBE', geometry.reason, `素材探测结果无效：${geometry.reason}。`, 502)
  }
  const requested = previewSecondsOf(typeof seconds === 'number' ? String(seconds) : seconds)
  if (requested === undefined) {
    return failureFromPreview({ ok: false, code: 'INVALID_TIME', reason: '预览时间格式无效' }, probe)
  }
  if (requested.n < 0n) {
    return failureOf('OUT_OF_RANGE', 'preview_time_negative', '预览时间点不能为负。', 422)
  }
  const source = durationOf(probe.durationPts, probe.timeBaseNumerator, probe.timeBaseDenominator)
  const { gaps, warnings } = previewCoverage(probe, proxy)
  const missing = gapFailure(requested, source, gaps[0])
  if (missing !== undefined) return missing
  const mapped = mapPreviewTime(probe, seconds)
  if (!mapped.ok) return failureFromPreview(mapped, probe)
  return { ok: true, mapping: mapped, gaps, warnings }
}
