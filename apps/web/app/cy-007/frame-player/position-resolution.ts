import { lookupFrame } from './frame-lookup.ts'
import { formatAttachmentLabel, formatFixed, formatRational, multiply, parseRational } from './rational.ts'
import { validVersionShape } from './version-validation.ts'
import type {
  ContractKind,
  ExactPosition,
  Fail,
  FrameHit,
  MediaVersion,
  ObservedDisplay,
  PositionFailureCode,
  PositionResult,
  Rational,
  RationalInput,
  ResolvePositionInput,
} from './positioning-types.ts'

interface ResolvedRequested {
  seconds: Rational
  milliseconds: Rational
  hit: FrameHit
}

interface ResolveContext {
  ok: true
  version: MediaVersion
  contract: ContractKind
  observed: ObservedDisplay
  readback: Rational
  readbackMs: Rational
  hit: FrameHit
}

function positionFailure(
  code: PositionFailureCode,
  reason: string,
  userPrompt: string,
): Fail<PositionFailureCode> {
  return { ok: false, code, reason, userPrompt }
}

function legacyTimeMs(milliseconds: Rational): number | null {
  if (milliseconds.n < 0n || milliseconds.d !== 1n) return null
  if (milliseconds.n > BigInt(Number.MAX_SAFE_INTEGER)) return null
  return Number(milliseconds.n)
}

function validateObserved(
  version: MediaVersion,
  observed: ObservedDisplay | null,
): { ok: true; observed: ObservedDisplay } | Fail<PositionFailureCode> {
  if (
    observed === null ||
    typeof observed.versionMarker !== 'string' ||
    observed.versionMarker.trim() === '' ||
    typeof observed.frameLabel !== 'string' ||
    observed.frameLabel.trim() === ''
  ) {
    return positionFailure(
      'display-unconfirmed',
      '缺少已确认的画面标记或帧标签',
      '无法证实当前显示帧，请定位或暂停后重试，未派发',
    )
  }
  if (observed.versionMarker !== version.marker) {
    return positionFailure(
      'version-mismatch',
      '所见版本标记与所选版本不一致',
      '所见版本标记与当前版本不一致，请重新选择版本，未派发',
    )
  }
  return { ok: true, observed }
}

function parseReadback(
  readbackSeconds: RationalInput | null,
): { ok: true; readback: Rational; readbackMs: Rational } | Fail<PositionFailureCode> {
  if (readbackSeconds === null) {
    return positionFailure(
      'display-unconfirmed',
      '尚未读取播放器回读时间',
      '无法证实当前显示帧，请定位或暂停后重试，未派发',
    )
  }
  try {
    const readback = parseRational(readbackSeconds)
    const readbackMs = multiply(readback, 1000n)
    if (readback.n < 0n) {
      return positionFailure('out-of-range', '回读时间点为负', '无法判定展示帧：时间点超出可判定区间，未派发')
    }
    return { ok: true, readback, readbackMs }
  } catch {
    return positionFailure('invalid-time', '回读时间格式无效', '无法判定展示帧：回读时间无效，未派发')
  }
}

function validateResolveContext(input: ResolvePositionInput): ResolveContext | Fail<PositionFailureCode> {
  const { version, observed } = input
  if (!validVersionShape(version)) {
    return positionFailure('version-unknown', '版本信息不完整', '无法确定当前版本，请重新选择，未派发')
  }
  const checkedObserved = validateObserved(version, observed)
  if (!checkedObserved.ok) return checkedObserved
  const readback = parseReadback(input.readbackSeconds)
  if (!readback.ok) return readback
  const hit = lookupFrame(version.mapping, formatRational(readback.readbackMs))
  if (!hit.ok) return hit
  if (hit.burnedLabel !== checkedObserved.observed.frameLabel) {
    return positionFailure(
      'frame-mismatch',
      '所见帧标签与回读时间命中的帧不一致',
      '所见帧标记与回读时间不一致，请重新定位，未派发',
    )
  }
  return {
    ok: true,
    version,
    contract: input.contract ?? 'exact',
    observed: checkedObserved.observed,
    readback: readback.readback,
    readbackMs: readback.readbackMs,
    hit,
  }
}

function resolvePresentedTime(
  context: ResolveContext,
): { ok: true; seconds: string | null; milliseconds: string | null } | Fail<PositionFailureCode> {
  const presented = context.observed.presentedMediaTimeSeconds
  if (presented === undefined) return { ok: true, seconds: null, milliseconds: null }
  let seconds: Rational
  let milliseconds: Rational
  try {
    seconds = parseRational(presented)
    milliseconds = multiply(seconds, 1000n)
  } catch {
    return positionFailure(
      'display-unconfirmed',
      '浏览器呈现帧时间格式无效',
      '无法证实呈现帧时间，请定位或暂停后重试，未派发',
    )
  }
  if (seconds.n < 0n) {
    return positionFailure(
      'out-of-range',
      '浏览器呈现帧时间点为负',
      '无法判定展示帧：呈现帧时间超出可判定区间，未派发',
    )
  }
  const presentedHit = lookupFrame(context.version.mapping, formatRational(milliseconds))
  if (!presentedHit.ok) return presentedHit
  if (
    presentedHit.frameIndex !== context.hit.frameIndex ||
    presentedHit.burnedLabel !== context.observed.frameLabel
  ) {
    return positionFailure(
      'frame-mismatch',
      '浏览器呈现帧时间、回读时间与画面帧号不一致',
      '呈现帧时间与画面不一致，请重新定位，未派发',
    )
  }
  return { ok: true, seconds: formatRational(seconds), milliseconds: formatRational(milliseconds) }
}

function resolveRequested(
  context: ResolveContext,
  requestedSeconds: RationalInput | null,
): { ok: true; requested: ResolvedRequested | null } | Fail<PositionFailureCode> {
  if (requestedSeconds === null) return { ok: true, requested: null }
  try {
    const seconds = parseRational(requestedSeconds)
    const milliseconds = multiply(seconds, 1000n)
    const hit = lookupFrame(context.version.mapping, formatRational(milliseconds))
    if (!hit.ok) return hit
    return { ok: true, requested: { seconds, milliseconds, hit } }
  } catch {
    return positionFailure('invalid-time', '请求时间格式无效', '无法判定展示帧：请求时间格式无效，未派发')
  }
}

function assessLegacy(
  context: ResolveContext,
  requested: ResolvedRequested | null,
):
  | {
      ok: true
      readbackLegacy: number | null
      losslessForLegacy: boolean
    }
  | Fail<PositionFailureCode> {
  const readbackLegacy = legacyTimeMs(context.readbackMs)
  const requestedLegacy = requested ? legacyTimeMs(requested.milliseconds) : null
  const losslessForLegacy =
    readbackLegacy !== null &&
    (requested === null || (requestedLegacy !== null && requested.hit.frameIndex === context.hit.frameIndex))
  if (context.contract === 'mp-003-0.1.0' && !losslessForLegacy) {
    return positionFailure(
      'contract-loss',
      '当前契约仅接受非负整数毫秒，无法无损表达该定位',
      '当前取帧契约仅接受整数毫秒，无法无损表达该定位，禁止截断或吸附，未派发',
    )
  }
  return { ok: true, readbackLegacy, losslessForLegacy }
}

function collectWarnings(requested: ResolvedRequested | null, hit: FrameHit, readbackMs: Rational): string[] {
  if (requested === null) return []
  if (requested.hit.frameIndex !== hit.frameIndex) {
    return ['请求时间与回读画面落在不同帧，以已确认的显示帧为准']
  }
  if (requested.milliseconds.n * readbackMs.d !== readbackMs.n * requested.milliseconds.d) {
    return ['请求时间与回读时间不同，以已确认的显示帧为准']
  }
  return []
}

function exactPositionFor(
  context: ResolveContext,
  requested: ResolvedRequested | null,
  presentedSeconds: string | null,
  presentedMilliseconds: string | null,
  legacy: { readbackLegacy: number | null; losslessForLegacy: boolean },
): ExactPosition {
  const { hit, observed, readback, readbackMs } = context
  return {
    requestedSeconds: requested ? formatRational(requested.seconds) : null,
    requestedMs: requested ? formatRational(requested.milliseconds) : null,
    readbackSeconds: formatRational(readback),
    readbackMs: formatRational(readbackMs),
    presentedMediaTimeSeconds: presentedSeconds,
    presentedMediaTimeMs: presentedMilliseconds,
    normalizedMs: hit.normalizedMs,
    frameIndex: hit.frameIndex,
    framePts: hit.framePts,
    originalPts: hit.originalPts,
    timeBase: { ...hit.timeBase },
    displayIntervalMs: hit.displayIntervalMs,
    burnedLabel: hit.burnedLabel,
    versionMarker: observed.versionMarker,
    legacyTimeMs: legacy.readbackLegacy,
    losslessForLegacyTimeMs: legacy.losslessForLegacy,
  }
}

export function resolveFramePosition(input: ResolvePositionInput): PositionResult {
  const context = validateResolveContext(input)
  if (!context.ok) return context
  const presented = resolvePresentedTime(context)
  if (!presented.ok) return presented
  const requested = resolveRequested(context, input.requestedSeconds)
  if (!requested.ok) return requested
  const legacy = assessLegacy(context, requested.requested)
  if (!legacy.ok) return legacy
  const { version, hit, readback, readbackMs, observed, contract } = context
  return {
    ok: true,
    versionId: version.id,
    filename: version.filename,
    kind: version.kind,
    revision: version.revision,
    marker: version.marker,
    frameIndex: hit.frameIndex,
    framePts: hit.framePts,
    originalPts: hit.originalPts,
    timeBase: { ...hit.timeBase },
    displayIntervalMs: hit.displayIntervalMs,
    burnedLabel: hit.burnedLabel,
    requestedFrameIndex: requested.requested ? requested.requested.hit.frameIndex : null,
    usedReadback: true,
    savedPlayerSeconds: formatFixed(readback, 3),
    attachmentLabel: formatAttachmentLabel(readback, version.filename),
    warnings: collectWarnings(requested.requested, hit, readbackMs),
    exactPosition: exactPositionFor(
      context,
      requested.requested,
      presented.seconds,
      presented.milliseconds,
      legacy,
    ),
    contract,
    observed: { ...observed },
  }
}
