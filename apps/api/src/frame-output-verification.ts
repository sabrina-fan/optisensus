import { screenshotDimensions } from './frame-attachments.ts'
import type { ImageInfo, ImageInfoResult } from './frame-image-info.ts'
import { sha256Hex } from './mp-003-contract.ts'
import { parseImageContentType } from './frame-image-info.ts'
import type { FrameMappingContext } from './frame-context.ts'
import type { MediaTime, ProbeResultV3 } from './mp-003-contract.ts'
import { compareRational } from './remake-rational.ts'
import {
  frameIntervalSelfConsistent,
  mediaTimeSeconds,
  parseFrameInterval,
  probeStartSeconds,
  subtractRational,
  validateFrameInterval,
} from './media-clock.ts'

export type OutputFailureCode =
  | 'ATTEMPT_MISMATCH'
  | 'ATTEMPT_EXPIRED'
  | 'WRONG_SOURCE'
  | 'WRONG_FRAME'
  | 'ACTUAL_PTS_UNPROVEN'
  | 'OUTPUT_MISSING'
  | 'EVIDENCE_MISSING'
  | 'OUTPUT_OVERSIZE'
  | 'FORMAT_INVALID'
  | 'OUTPUT_UNDECODABLE'
  | 'DIGEST_MISMATCH'
  | 'SIZE_MISMATCH'
  | 'DIMENSIONS_MISMATCH'
  | 'TOO_MANY_PIXELS'

export const OUTPUT_FAILURE_MESSAGES: Readonly<Record<OutputFailureCode, string>> = {
  ATTEMPT_MISMATCH: '执行尝试与当前任务不匹配，未登记',
  ATTEMPT_EXPIRED: '素材授权尝试已过期，未登记也未结算',
  WRONG_SOURCE: '输出对象不是当前播放器版本对应源，未登记',
  WRONG_FRAME: '实际取到的帧不是映射所选帧，未登记',
  ACTUAL_PTS_UNPROVEN: '无法证明实际帧 PTS，未登记',
  OUTPUT_MISSING: '执行成功但缺少输出对象，未登记',
  EVIDENCE_MISSING: '输出对象证据不完整，未登记',
  OUTPUT_OVERSIZE: '输出对象超过写入上限，未登记',
  FORMAT_INVALID: '输出对象格式不是约定 JPEG，未登记',
  OUTPUT_UNDECODABLE: '输出对象无法解码，未登记',
  DIGEST_MISMATCH: '输出对象 SHA-256 不一致，未登记',
  SIZE_MISMATCH: '输出对象字节数与登记不一致，未登记',
  DIMENSIONS_MISMATCH: '输出对象尺寸与截图规格不一致，未登记',
  TOO_MANY_PIXELS: '输出对象像素超过上限，未登记',
}

export type OutputVerificationInput = {
  readonly taskExecutionId: string
  readonly executionId: string
  readonly taskSourceVersionId: string
  readonly taskSourceObjectVersion: string
  readonly taskSourceSha256: string
  readonly taskSourceByteSize: number
  readonly attemptExpiresAtMs: number
  readonly authorizationState: string
  readonly nowMs: number
  readonly mapping: FrameMappingContext
  readonly requestPoint?: MediaTime | undefined
  readonly probe?: ProbeResultV3 | undefined
  readonly output: Record<string, unknown>
  readonly outputObject?:
    | {
        readonly versionId: string
        readonly status: string
        readonly sha256: string
        readonly byteSize: number
        readonly contentType: string
      }
    | undefined
  readonly bytes?: Buffer | undefined
  readonly decoded?: ImageInfoResult | undefined
  readonly expectedScreenshot: { readonly width: number; readonly height: number }
  readonly maxWriteBytes: number
  readonly attemptExpired?: boolean | undefined
}

export type OutputVerificationResult =
  | {
      readonly ok: true
      readonly actual: MediaTime
      readonly info: ImageInfo
      readonly sha256: string
      readonly byteSize: number
      readonly contentType: 'image/jpeg'
      readonly display: { readonly width: number; readonly height: number }
    }
  | { readonly ok: false; readonly code: OutputFailureCode; readonly message: string }

function fail(code: OutputFailureCode): OutputVerificationResult {
  return { ok: false, code, message: OUTPUT_FAILURE_MESSAGES[code] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isInt(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
}

export function parseOutputMediaTime(value: unknown): MediaTime | undefined {
  if (!isRecord(value)) return undefined
  if (!isInt(value.pts, 0)) return undefined
  if (!isInt(value.timeBaseNumerator, 1) || !isInt(value.timeBaseDenominator, 1)) return undefined
  return {
    pts: value.pts,
    timeBaseNumerator: value.timeBaseNumerator,
    timeBaseDenominator: value.timeBaseDenominator,
  }
}

function rationalEqual(left: MediaTime, right: MediaTime): boolean {
  return (
    BigInt(left.pts) * BigInt(left.timeBaseNumerator) * BigInt(right.timeBaseDenominator) ===
    BigInt(right.pts) * BigInt(right.timeBaseNumerator) * BigInt(left.timeBaseDenominator)
  )
}

function actualMatchesMapping(actual: MediaTime, mapping: FrameMappingContext): boolean {
  if (
    !rationalEqual(actual, {
      pts: mapping.frameStartPts,
      timeBaseNumerator: mapping.timeBaseNumerator,
      timeBaseDenominator: mapping.timeBaseDenominator,
    })
  ) {
    return false
  }
  return true
}

function attemptFailure(input: OutputVerificationInput): OutputFailureCode | undefined {
  if (input.executionId !== input.taskExecutionId || input.executionId.length === 0) {
    return 'ATTEMPT_MISMATCH'
  }
  if (
    input.attemptExpired === true ||
    input.authorizationState !== 'active' ||
    input.attemptExpiresAtMs <= input.nowMs
  ) {
    return 'ATTEMPT_EXPIRED'
  }
  return undefined
}

function outputBaseFailure(
  input: OutputVerificationInput,
  output: Record<string, unknown>,
): OutputFailureCode | undefined {
  if (typeof output.objectVersion !== 'string' || output.objectVersion.length === 0) {
    return 'OUTPUT_MISSING'
  }
  if (typeof output.sourceObjectVersion !== 'string' || output.sourceObjectVersion.length === 0) {
    return 'WRONG_SOURCE'
  }
  if (output.sourceObjectVersion !== input.taskSourceObjectVersion) return 'WRONG_SOURCE'
  if (!isInt(output.byteSize, 1)) return 'SIZE_MISMATCH'
  if (output.byteSize > input.maxWriteBytes) return 'OUTPUT_OVERSIZE'
  return undefined
}

type FrameClockInput = Pick<OutputVerificationInput, 'mapping' | 'requestPoint' | 'probe'>

function segmentSeconds(pts: number, timeBase: Omit<MediaTime, 'pts'>): ReturnType<typeof mediaTimeSeconds> {
  return mediaTimeSeconds({
    pts,
    timeBaseNumerator: timeBase.timeBaseNumerator,
    timeBaseDenominator: timeBase.timeBaseDenominator,
  })
}

function probeIntervalFailure(
  input: FrameClockInput,
  interval: NonNullable<ReturnType<typeof parseFrameInterval>>,
  actual: MediaTime,
): OutputFailureCode | undefined {
  if (input.probe === undefined) {
    return frameIntervalSelfConsistent(actual, interval) ? undefined : 'WRONG_FRAME'
  }
  const point =
    input.requestPoint === undefined
      ? undefined
      : subtractRational(mediaTimeSeconds(input.requestPoint), probeStartSeconds(input.probe))
  const checked = validateFrameInterval({
    interval,
    actual,
    probe: input.probe,
    ...(point === undefined ? {} : { point }),
  })
  if (checked.ok) return undefined
  return checked.reason === 'frame_interval_invalid' ? 'ACTUAL_PTS_UNPROVEN' : 'WRONG_FRAME'
}

function intervalIdentityFailure(
  mapping: FrameMappingContext,
  interval: NonNullable<ReturnType<typeof parseFrameInterval>>,
  actual: MediaTime,
): OutputFailureCode | undefined {
  if (interval.index !== mapping.frameIndex) return 'WRONG_FRAME'
  const expectedEnd = segmentSeconds(mapping.frameEndPts, {
    timeBaseNumerator: mapping.timeBaseNumerator,
    timeBaseDenominator: mapping.timeBaseDenominator,
  })
  return compareRational(segmentSeconds(interval.endPts, actual), expectedEnd) === 0
    ? undefined
    : 'WRONG_FRAME'
}

function requestIntervalFailure(
  requestPoint: MediaTime | undefined,
  interval: NonNullable<ReturnType<typeof parseFrameInterval>>,
  actual: MediaTime,
): OutputFailureCode | undefined {
  if (requestPoint === undefined) return undefined
  const requestSeconds = mediaTimeSeconds(requestPoint)
  if (compareRational(requestSeconds, mediaTimeSeconds(actual)) < 0) return 'WRONG_FRAME'
  if (compareRational(requestSeconds, segmentSeconds(interval.endPts, actual)) >= 0) {
    return 'WRONG_FRAME'
  }
  return undefined
}

function intervalOriginFailure(
  mapping: FrameMappingContext,
  interval: NonNullable<ReturnType<typeof parseFrameInterval>>,
  actual: MediaTime,
  hasProbe: boolean,
): OutputFailureCode | undefined {
  if (mapping.sourceFirstPts !== undefined) {
    const expectedFirst = segmentSeconds(mapping.sourceFirstPts, {
      timeBaseNumerator: mapping.timeBaseNumerator,
      timeBaseDenominator: mapping.timeBaseDenominator,
    })
    return compareRational(segmentSeconds(interval.firstPts, actual), expectedFirst) === 0
      ? undefined
      : 'WRONG_FRAME'
  }
  return hasProbe ? undefined : 'ACTUAL_PTS_UNPROVEN'
}

function frameIntervalFailure(
  input: FrameClockInput,
  output: Record<string, unknown>,
  actual: MediaTime,
): OutputFailureCode | undefined {
  if (output.frameInterval === undefined) return undefined
  const interval = parseFrameInterval(output.frameInterval)
  if (interval === undefined) return 'ACTUAL_PTS_UNPROVEN'
  const failure =
    probeIntervalFailure(input, interval, actual) ??
    intervalIdentityFailure(input.mapping, interval, actual) ??
    requestIntervalFailure(input.requestPoint, interval, actual) ??
    intervalOriginFailure(input.mapping, interval, actual, input.probe !== undefined)
  return failure
}

export function verifyFrameOutputClock(
  input: Pick<OutputVerificationInput, 'mapping' | 'requestPoint' | 'probe' | 'output'>,
): OutputFailureCode | undefined {
  const actual = parseOutputMediaTime(input.output.actual)
  if (actual === undefined) return 'ACTUAL_PTS_UNPROVEN'
  if (!actualMatchesMapping(actual, input.mapping)) return 'WRONG_FRAME'
  return frameIntervalFailure(input, input.output, actual)
}

function outputMediaFailure(
  input: OutputVerificationInput,
  output: Record<string, unknown>,
): OutputFailureCode | undefined {
  if (!isSha256(output.sha256)) return 'DIGEST_MISMATCH'
  if (parseImageContentType(String(output.contentType)) !== 'jpeg') return 'FORMAT_INVALID'
  if (!isInt(output.width, 1, 65_535) || !isInt(output.height, 1, 65_535)) {
    return 'DIMENSIONS_MISMATCH'
  }
  const actual = parseOutputMediaTime(output.actual)
  if (actual === undefined) return 'ACTUAL_PTS_UNPROVEN'
  if (!actualMatchesMapping(actual, input.mapping)) return 'WRONG_FRAME'
  return frameIntervalFailure(input, output, actual)
}

function outputShapeCheck(
  input: OutputVerificationInput,
  output: Record<string, unknown>,
): OutputFailureCode | undefined {
  return attemptFailure(input) ?? outputBaseFailure(input, output) ?? outputMediaFailure(input, output)
}

function objectShapeCheck(
  input: OutputVerificationInput,
  output: Record<string, unknown>,
): OutputFailureCode | undefined {
  const object = input.outputObject
  if (object === undefined) return 'EVIDENCE_MISSING'
  if (object.versionId !== output.objectVersion) return 'WRONG_SOURCE'
  if (object.status !== 'ready') return 'EVIDENCE_MISSING'
  if (object.sha256 !== output.sha256) return 'DIGEST_MISMATCH'
  if (object.byteSize !== output.byteSize) return 'SIZE_MISMATCH'
  if (parseImageContentType(object.contentType) !== 'jpeg') return 'FORMAT_INVALID'
  const bytes = input.bytes
  if (bytes === undefined) return 'EVIDENCE_MISSING'
  if (bytes.length !== output.byteSize) return 'SIZE_MISMATCH'
  const digest = sha256Hex(bytes)
  if (digest !== output.sha256) return 'DIGEST_MISMATCH'
  return undefined
}

function decodedShapeCheck(
  input: OutputVerificationInput,
  output: Record<string, unknown>,
): OutputFailureCode | undefined {
  const decoded = input.decoded
  if (decoded === undefined) return 'EVIDENCE_MISSING'
  if (!decoded.ok) return decoded.code === 'TOO_MANY_PIXELS' ? 'TOO_MANY_PIXELS' : 'OUTPUT_UNDECODABLE'
  const info = decoded.info
  if (info.format !== 'jpeg') return 'FORMAT_INVALID'
  if (info.width !== output.width || info.height !== output.height) return 'DIMENSIONS_MISMATCH'
  if (info.width !== input.expectedScreenshot.width || info.height !== input.expectedScreenshot.height) {
    return 'DIMENSIONS_MISMATCH'
  }
  return undefined
}

export function verifyFrameOutput(input: OutputVerificationInput): OutputVerificationResult {
  const failure =
    outputShapeCheck(input, input.output) ??
    objectShapeCheck(input, input.output) ??
    decodedShapeCheck(input, input.output)
  if (failure !== undefined) return fail(failure)
  const output = input.output
  const actual = parseOutputMediaTime(output.actual)!
  const decoded = input.decoded as { ok: true; info: ImageInfo }
  return {
    ok: true,
    actual,
    info: decoded.info,
    sha256: output.sha256 as string,
    byteSize: output.byteSize as number,
    contentType: 'image/jpeg',
    display: { width: input.expectedScreenshot.width, height: input.expectedScreenshot.height },
  }
}

export function expectedScreenshotForProbe(probe: {
  readonly width: number
  readonly height: number
  readonly rotation: 0 | 90 | 180 | 270
}): { width: number; height: number } {
  return screenshotDimensions(probe.width, probe.height)
}

export function sourceObjectMatches(
  input: {
    readonly sourceObjectVersion: string
    readonly sourceSha256: string
    readonly sourceByteSize: number
  },
  probe: { readonly sourceObjectVersion: string },
  link: { readonly platformVersionId: string; readonly sha256: string; readonly byteSize: number },
): boolean {
  return (
    probe.sourceObjectVersion === input.sourceObjectVersion &&
    input.sourceObjectVersion === link.platformVersionId &&
    input.sourceSha256 === link.sha256 &&
    input.sourceByteSize === link.byteSize
  )
}
