import { screenshotDimensions } from './frame-attachments.ts'
import type { FrameMappingContext } from './frame-context.ts'
import type { ProbeResultV3 } from './mp-003-contract.ts'

export type SourceReadinessState = 'uploading' | 'confirming' | 'locatable' | 'failed'

export type SourceReadinessReason =
  | 'UPLOAD_IN_PROGRESS'
  | 'UPLOAD_PARTIAL'
  | 'UPLOAD_EXPIRED'
  | 'UPLOAD_READY_UNREGISTERED'
  | 'PROBE_PENDING'
  | 'OBJECT_MISSING'
  | 'REFERENCE_UNCONFIRMED'
  | 'HOLDS_UNCONFIRMED'
  | 'DIGEST_MISMATCH'
  | 'SIZE_MISMATCH'
  | 'CONTENT_TYPE_MISMATCH'
  | 'PROBE_FAILED'
  | 'PROBE_UNCONFIRMED'
  | 'SOURCE_MISMATCH'
  | 'NO_VIDEO_TRACK'
  | 'INVALID_TIMEBASE'
  | 'MAPPING_UNKNOWN'
  | 'MAPPING_MISMATCH'
  | 'MAPPING_GAP'
  | 'POINT_OUT_OF_FRAME'

export type UploadReadinessInput = {
  readonly status: string
  readonly uploadedPartCount: number
  readonly partCount: number
  readonly expiresAt?: string
  readonly versionId?: string
}

export type ReadinessLink = {
  readonly platformVersionId: string
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
  readonly fileName: string
}

export type ReadinessPlatformVersion = {
  readonly versionId: string
  readonly status: string
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
}

export type SourceReadinessInput = {
  readonly upload?: UploadReadinessInput
  readonly link?: ReadinessLink
  readonly reference?: { readonly state: string } | null
  readonly holds?: { readonly library: boolean; readonly reference: boolean }
  readonly platformVersion?: ReadinessPlatformVersion
  readonly probe?: ProbeResultV3
  readonly probeError?: string
  readonly mapping?: FrameMappingContext
  readonly requestPoint?: {
    readonly pts: number
    readonly timeBaseNumerator: number
    readonly timeBaseDenominator: number
  }
  readonly checkedAt?: string
}

export type FrameDisplay = {
  readonly displayWidth: number
  readonly displayHeight: number
  readonly rotation: 0 | 90 | 180 | 270
  readonly screenshotWidth: number
  readonly screenshotHeight: number
}

export type SourceReadinessView =
  | {
      readonly state: 'uploading'
      readonly reason: 'UPLOAD_IN_PROGRESS' | 'UPLOAD_PARTIAL'
      readonly message: string
      readonly upload: UploadReadinessInput
    }
  | {
      readonly state: 'confirming'
      readonly reason: 'UPLOAD_READY_UNREGISTERED' | 'PROBE_PENDING'
      readonly message: string
    }
  | {
      readonly state: 'failed'
      readonly reason: SourceReadinessReason
      readonly message: string
      readonly retryable: boolean
    }
  | {
      readonly state: 'locatable'
      readonly reason: null
      readonly message: string
      readonly probe: ProbeResultV3
      readonly display: FrameDisplay
      readonly mapping: FrameMappingContext
    }

const ROTATIONS = [0, 90, 180, 270] as const

const MESSAGES: Readonly<Record<SourceReadinessReason, string>> = {
  UPLOAD_IN_PROGRESS: '素材正在上传，请继续上传或稍后重试',
  UPLOAD_PARTIAL: '素材分片尚未传完，可续签授权继续上传同一对象',
  UPLOAD_EXPIRED: '上传会话已过期，请重新发起同一素材上传',
  UPLOAD_READY_UNREGISTERED: '对象已传完，正在确认登记',
  PROBE_PENDING: '正在探测视频轨、时长与映射',
  OBJECT_MISSING: '素材对象或版本缺失，请重新上传',
  REFERENCE_UNCONFIRMED: '素材引用未确认，请先完成引用挂载',
  HOLDS_UNCONFIRMED: '素材持有关系未确认，正在等待登记',
  DIGEST_MISMATCH: '素材对象摘要与登记不一致，禁止取帧',
  SIZE_MISMATCH: '素材对象大小与登记不一致，禁止取帧',
  CONTENT_TYPE_MISMATCH: '素材对象类型与登记不一致，禁止取帧',
  PROBE_FAILED: '素材探测失败，无法确认视频轨',
  PROBE_UNCONFIRMED: '视频末帧或展示区间未确认，无法精确取帧',
  SOURCE_MISMATCH: '素材声明的版本、摘要、大小或尺寸与登记不一致',
  NO_VIDEO_TRACK: '素材没有可显示的视频轨',
  INVALID_TIMEBASE: '视频时间基或时长无效，无法精确取帧',
  MAPPING_UNKNOWN: '映射未知，无法确定所选时刻的显示帧',
  MAPPING_MISMATCH: '映射与视频时间基或时长不一致，无法确定显示帧',
  MAPPING_GAP: '映射存在空隙，无法确定所选时刻的显示帧',
  POINT_OUT_OF_FRAME: '所选时刻不在映射帧区间内，不吸附也不取整猜帧',
}

const RETRYABLE = new Set<SourceReadinessReason>([
  'UPLOAD_IN_PROGRESS',
  'UPLOAD_PARTIAL',
  'UPLOAD_EXPIRED',
  'UPLOAD_READY_UNREGISTERED',
  'PROBE_PENDING',
  'REFERENCE_UNCONFIRMED',
  'HOLDS_UNCONFIRMED',
  'PROBE_FAILED',
])

function fail(reason: SourceReadinessReason): SourceReadinessView {
  return { state: 'failed', reason, message: MESSAGES[reason], retryable: RETRYABLE.has(reason) }
}

export function failedReadiness(reason: SourceReadinessReason): SourceReadinessView {
  return fail(reason)
}

function normalizeType(value: string): string {
  return value.split(';', 1)[0]!.trim().toLowerCase()
}

function probeDimensionsValid(probe: ProbeResultV3): boolean {
  return (
    Number.isSafeInteger(probe.width) &&
    Number.isSafeInteger(probe.height) &&
    probe.width > 0 &&
    probe.height > 0 &&
    Number.isSafeInteger(probe.codedWidth) &&
    Number.isSafeInteger(probe.codedHeight) &&
    probe.codedWidth > 0 &&
    probe.codedHeight > 0
  )
}

function probeTimingValid(probe: ProbeResultV3): boolean {
  return (
    Number.isSafeInteger(probe.firstPts) &&
    Number.isSafeInteger(probe.durationPts) &&
    probe.durationPts > 0 &&
    Number.isSafeInteger(probe.timeBaseNumerator) &&
    probe.timeBaseNumerator >= 1 &&
    Number.isSafeInteger(probe.timeBaseDenominator) &&
    probe.timeBaseDenominator >= 1 &&
    (ROTATIONS as readonly number[]).includes(probe.rotation)
  )
}

function validProbe(probe: ProbeResultV3): SourceReadinessReason | undefined {
  if (!probe.videoCodec || !probeDimensionsValid(probe)) return 'NO_VIDEO_TRACK'
  if (!probeTimingValid(probe)) return 'INVALID_TIMEBASE'
  if (typeof probe.endConfirmed !== 'boolean') return 'PROBE_UNCONFIRMED'
  if (!probe.endConfirmed) return 'PROBE_UNCONFIRMED'
  return undefined
}

export function displayOf(probe: {
  readonly width: number
  readonly height: number
  readonly rotation: 0 | 90 | 180 | 270
}): FrameDisplay {
  const swap = probe.rotation === 90 || probe.rotation === 270
  const displayWidth = swap ? probe.height : probe.width
  const displayHeight = swap ? probe.width : probe.height
  const screenshot = screenshotDimensions(displayWidth, displayHeight)
  return {
    displayWidth,
    displayHeight,
    rotation: probe.rotation,
    screenshotWidth: screenshot.width,
    screenshotHeight: screenshot.height,
  }
}

function timebaseEqual(
  left: { readonly timeBaseNumerator: number; readonly timeBaseDenominator: number },
  right: { readonly timeBaseNumerator: number; readonly timeBaseDenominator: number },
): boolean {
  return (
    BigInt(left.timeBaseNumerator) * BigInt(right.timeBaseDenominator) ===
    BigInt(right.timeBaseNumerator) * BigInt(left.timeBaseDenominator)
  )
}

function mappingInsideTimeline(mapping: FrameMappingContext, probe: ProbeResultV3): boolean {
  if (mapping.frameIndex < 0 || mapping.frameStartPts < 0 || mapping.frameEndPts <= mapping.frameStartPts)
    return false
  if (mapping.frameStartPts < probe.firstPts) return false
  return mapping.frameEndPts <= probe.firstPts + probe.durationPts
}

export function mappingFailure(
  mapping: FrameMappingContext | undefined,
  probe: ProbeResultV3 | undefined,
): SourceReadinessReason | undefined {
  if (mapping === undefined || mapping.version.length === 0) return 'MAPPING_UNKNOWN'
  if (probe === undefined) return 'MAPPING_UNKNOWN'
  if (
    !timebaseEqual(
      {
        timeBaseNumerator: mapping.timeBaseNumerator,
        timeBaseDenominator: mapping.timeBaseDenominator,
      },
      {
        timeBaseNumerator: probe.timeBaseNumerator,
        timeBaseDenominator: probe.timeBaseDenominator,
      },
    )
  ) {
    return 'MAPPING_MISMATCH'
  }
  if (!mappingInsideTimeline(mapping, probe)) return 'MAPPING_MISMATCH'
  return undefined
}

export function pointFailure(
  mapping: FrameMappingContext,
  probe: ProbeResultV3,
  point: { readonly pts: number; readonly timeBaseNumerator: number; readonly timeBaseDenominator: number },
): SourceReadinessReason | undefined {
  if (
    !timebaseEqual(
      {
        timeBaseNumerator: point.timeBaseNumerator,
        timeBaseDenominator: point.timeBaseDenominator,
      },
      {
        timeBaseNumerator: mapping.timeBaseNumerator,
        timeBaseDenominator: mapping.timeBaseDenominator,
      },
    )
  ) {
    return 'MAPPING_MISMATCH'
  }
  if (point.pts < mapping.frameStartPts || point.pts >= mapping.frameEndPts) return 'POINT_OUT_OF_FRAME'
  return mappingFailure(mapping, probe)
}

function uploadView(upload: UploadReadinessInput): SourceReadinessView {
  if (upload.status === 'pending') {
    const complete = upload.partCount > 0 && upload.uploadedPartCount >= upload.partCount
    return {
      state: 'uploading',
      reason: complete ? 'UPLOAD_IN_PROGRESS' : 'UPLOAD_PARTIAL',
      message: MESSAGES[complete ? 'UPLOAD_IN_PROGRESS' : 'UPLOAD_PARTIAL'],
      upload,
    }
  }
  return {
    state: 'confirming',
    reason: 'UPLOAD_READY_UNREGISTERED',
    message: MESSAGES.UPLOAD_READY_UNREGISTERED,
  }
}

function referenceFailure(input: SourceReadinessInput): SourceReadinessReason | undefined {
  if (input.reference === null || input.reference === undefined || input.reference.state !== 'active')
    return 'REFERENCE_UNCONFIRMED'
  return undefined
}

function holdsFailure(input: SourceReadinessInput): SourceReadinessReason | undefined {
  if (input.holds === undefined || !input.holds.library || !input.holds.reference) return 'HOLDS_UNCONFIRMED'
  return undefined
}

function metadataFailure(
  link: NonNullable<SourceReadinessInput['link']>,
  platformVersion: NonNullable<SourceReadinessInput['platformVersion']>,
): SourceReadinessReason | undefined {
  if (platformVersion.sha256 !== link.sha256) return 'DIGEST_MISMATCH'
  if (platformVersion.byteSize !== link.byteSize) return 'SIZE_MISMATCH'
  if (normalizeType(platformVersion.contentType) !== normalizeType(link.contentType))
    return 'CONTENT_TYPE_MISMATCH'
  return undefined
}

function registeredLinkFailure(
  input: SourceReadinessInput,
  link: NonNullable<SourceReadinessInput['link']>,
  platformVersion: NonNullable<SourceReadinessInput['platformVersion']>,
): SourceReadinessReason | undefined {
  if (platformVersion.status !== 'ready') return 'OBJECT_MISSING'
  return referenceFailure(input) ?? holdsFailure(input) ?? metadataFailure(link, platformVersion)
}

function probeFailureOf(
  link: NonNullable<SourceReadinessInput['link']>,
  probe: NonNullable<SourceReadinessInput['probe']>,
): SourceReadinessReason | undefined {
  if (probe.assetVersionId !== link.platformVersionId) return 'PROBE_FAILED'
  if (probe.sourceObjectVersion !== link.platformVersionId) return 'PROBE_FAILED'
  return validProbe(probe)
}

function locatableView(
  input: SourceReadinessInput,
  probe: NonNullable<SourceReadinessInput['probe']>,
): SourceReadinessView {
  const mapping = input.mapping!
  if (input.requestPoint !== undefined) {
    const pointError = pointFailure(mapping, probe, input.requestPoint)
    if (pointError !== undefined) return fail(pointError)
  }
  return {
    state: 'locatable',
    reason: null,
    message: '素材版本可定位，可精确取帧',
    probe,
    display: displayOf(probe),
    mapping,
  }
}

function evaluateRegistered(input: SourceReadinessInput): SourceReadinessView {
  const { link, platformVersion } = input
  if (link === undefined || platformVersion === undefined) return fail('OBJECT_MISSING')
  const linkError = registeredLinkFailure(input, link, platformVersion)
  if (linkError !== undefined) return fail(linkError)
  if (input.probeError !== undefined) return fail('PROBE_FAILED')
  const probe = input.probe
  if (probe === undefined) {
    return { state: 'confirming', reason: 'PROBE_PENDING', message: MESSAGES.PROBE_PENDING }
  }
  const probeError = probeFailureOf(link, probe)
  if (probeError !== undefined) return fail(probeError)
  const mappingError = mappingFailure(input.mapping, probe)
  if (mappingError !== undefined) return fail(mappingError)
  return locatableView(input, probe)
}

export function evaluateSourceReadiness(input: SourceReadinessInput): SourceReadinessView {
  if (input.upload !== undefined && input.upload.status === 'pending') return uploadView(input.upload)
  if (input.link === undefined) {
    return input.upload === undefined ? fail('OBJECT_MISSING') : uploadView(input.upload!)
  }
  return evaluateRegistered(input)
}
