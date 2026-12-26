import { screenshotDimensions } from './frame-attachments.ts'
import type { ImageInfo, ImageInfoResult } from './frame-image-info.ts'
import { sha256Hex } from './mp-003-contract.ts'
import { parseImageContentType } from './frame-image-info.ts'
import type { FrameMappingContext } from './frame-context.ts'
import type { MediaTime, ProbeResultV3 } from './mp-003-contract.ts'
import { compareRational } from './remake-rational.ts'
import {
  matchesFrameOrigin,
  mediaTimeSeconds,
  parseSourceTime,
  probeStartSeconds,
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

function isInt(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
}

export function parseOutputMediaTime(value: unknown, sourceFirstPts = 0): MediaTime | undefined {
  const actual = parseSourceTime(value)
  if (actual && actual.pts < 0 && !(Number.isSafeInteger(sourceFirstPts) && sourceFirstPts < 0))
    return undefined
  return actual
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

type FrameClockInput = Pick<OutputVerificationInput, 'mapping' | 'requestPoint' | 'probe' | 'output'>

function segmentSeconds(pts: number, timeBase: Omit<MediaTime, 'pts'>): ReturnType<typeof mediaTimeSeconds> {
  return mediaTimeSeconds({
    pts,
    timeBaseNumerator: timeBase.timeBaseNumerator,
    timeBaseDenominator: timeBase.timeBaseDenominator,
  })
}

function mappingClockFailure(input: FrameClockInput, actual: MediaTime): OutputFailureCode | undefined {
  const { mapping, requestPoint, probe } = input
  const { frameIndex, frameStartPts, frameEndPts, sourceFirstPts } = mapping
  const start = segmentSeconds(frameStartPts, mapping)
  if (compareRational(mediaTimeSeconds(actual), start) !== 0) return 'WRONG_FRAME'
  if (probe !== undefined) {
    const origin = probeStartSeconds(probe)
    const order = compareRational(start, origin)
    if (order < 0 || (frameIndex === 0) !== (order === 0)) return 'WRONG_FRAME'
    if (
      sourceFirstPts !== undefined &&
      compareRational(segmentSeconds(sourceFirstPts, mapping), origin) !== 0
    ) {
      return 'WRONG_FRAME'
    }
  }
  if (requestPoint !== undefined) {
    const point = mediaTimeSeconds(requestPoint)
    const end = segmentSeconds(frameEndPts, mapping)
    if (compareRational(point, start) < 0 || compareRational(point, end) >= 0) {
      return 'WRONG_FRAME'
    }
  }
  return undefined
}

export function verifyFrameOutputClock(input: FrameClockInput): OutputFailureCode | undefined {
  const { frameIndex, frameStartPts, sourceFirstPts } = input.mapping
  if (sourceFirstPts !== undefined && !matchesFrameOrigin(frameIndex, frameStartPts, sourceFirstPts)) {
    return 'WRONG_FRAME'
  }
  const actual = parseOutputMediaTime(
    input.output.actual,
    input.probe?.firstPts ?? input.mapping.sourceFirstPts,
  )
  if (actual === undefined) return 'ACTUAL_PTS_UNPROVEN'
  const failure = mappingClockFailure(input, actual)
  if (failure !== undefined || input.output.frameInterval === undefined) return failure
  return intervalClockFailure(input, actual)
}

function intervalClockFailure(input: FrameClockInput, actual: MediaTime): OutputFailureCode | undefined {
  const checked = validateFrameInterval({
    interval: input.output.frameInterval,
    actual,
    ...(input.probe === undefined ? {} : { probe: input.probe }),
  })
  if (!checked.ok) {
    return checked.reason === 'frame_interval_invalid' ? 'ACTUAL_PTS_UNPROVEN' : 'WRONG_FRAME'
  }
  const { interval } = checked
  const { mapping } = input
  if (interval.index !== mapping.frameIndex) return 'WRONG_FRAME'
  const end = segmentSeconds(mapping.frameEndPts, mapping)
  if (compareRational(segmentSeconds(interval.endPts, actual), end) !== 0) return 'WRONG_FRAME'
  if (mapping.sourceFirstPts === undefined) return input.probe ? undefined : 'ACTUAL_PTS_UNPROVEN'
  const first = segmentSeconds(mapping.sourceFirstPts, mapping)
  return compareRational(segmentSeconds(interval.firstPts, actual), first) === 0 ? undefined : 'WRONG_FRAME'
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
  return verifyFrameOutputClock(input)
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
  const actual = parseOutputMediaTime(output.actual, input.probe?.firstPts ?? input.mapping.sourceFirstPts)!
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
