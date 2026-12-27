import { asRecord, finiteNumber, text } from './remake-values.ts'
import type {
  DepthCameraMotion,
  DepthJobError,
  DepthJobInvocation,
  DepthJobResult,
  DepthJobStatus,
  DepthSeam,
  DepthSource,
  DepthTrajectory,
  DepthTrajectoryKey,
  DepthTrigger,
  DepthVideoInfo,
  DepthWriteback,
} from './depth-types.ts'

const STATUSES: readonly DepthJobStatus[] = ['pending', 'succeeded', 'failed', 'cancelled', 'timed_out']
const SHA256_PATTERN = /^[0-9a-f]{64}$/u

export function nonEmpty(value: unknown): string | undefined {
  const parsed = text(value)
  return parsed !== undefined && parsed.length > 0 ? parsed : undefined
}

export function integer(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : undefined
}

export function optionalString(record: Record<string, unknown>, key: string): string | undefined | null {
  const value = record[key]
  if (value === undefined || value === null) return null
  return nonEmpty(value)
}

export function optionalBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  const value = record[key]
  return typeof value === 'boolean' ? value : undefined
}

export function parseSource(value: unknown): DepthSource | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const assetId = nonEmpty(record.assetId)
  const versionId = nonEmpty(record.versionId)
  const sha256 = nonEmpty(record.sha256)
  const mediaType = nonEmpty(record.mediaType)
  if (!assetId || !versionId || !sha256 || !mediaType) return undefined
  return { assetId, versionId, sha256, mediaType }
}

export function parseCameraMotion(value: unknown): DepthCameraMotion[] | undefined {
  if (!Array.isArray(value)) return undefined
  const keys: DepthCameraMotion[] = []
  for (const item of value) {
    const record = asRecord(item)
    const frame = integer(record?.frame, 0, 5399)
    const dx = finiteNumber(record?.dx)
    const dy = finiteNumber(record?.dy)
    if (!record || frame === undefined || dx === undefined || dy === undefined) return undefined
    keys.push({ frame, dx, dy })
  }
  return keys
}

type InvocationCore = Pick<
  DepthJobInvocation,
  'segmentIndex' | 'startFrame' | 'endFrame' | 'frameCount' | 'status'
>
type InvocationOptional = Pick<
  DepthJobInvocation,
  'invocationId' | 'errorCode' | 'errorMessage' | 'cancelErrorCode'
>

function invocationCoreOf(record: Record<string, unknown>): InvocationCore | undefined {
  const segmentIndex = integer(record.segmentIndex, 0, 10_000)
  const startFrame = integer(record.startFrame, 0, 5399)
  const endFrame = integer(record.endFrame, 1, 5400)
  const frameCount = integer(record.frameCount, 1, 5400)
  const status = nonEmpty(record.status)
  if (segmentIndex === undefined || startFrame === undefined) return undefined
  if (endFrame === undefined || frameCount === undefined || status === undefined) return undefined
  return { segmentIndex, startFrame, endFrame, frameCount, status }
}

function invocationOptionalsOf(record: Record<string, unknown>): InvocationOptional {
  const invocationId = nonEmpty(record.invocationId)
  const errorCode = nonEmpty(record.errorCode)
  const errorMessage = nonEmpty(record.errorMessage)
  const cancelErrorCode = nonEmpty(record.cancelErrorCode)
  return {
    ...(invocationId === undefined ? {} : { invocationId }),
    ...(errorCode === undefined ? {} : { errorCode }),
    ...(errorMessage === undefined ? {} : { errorMessage }),
    ...(cancelErrorCode === undefined ? {} : { cancelErrorCode }),
  }
}

function parseInvocation(value: unknown): DepthJobInvocation | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const core = invocationCoreOf(record)
  if (!core) return undefined
  return { ...core, ...invocationOptionalsOf(record) }
}

export function parseInvocations(value: unknown): DepthJobInvocation[] | undefined {
  if (!Array.isArray(value)) return undefined
  const invocations: DepthJobInvocation[] = []
  for (const item of value) {
    const parsed = parseInvocation(item)
    if (!parsed) return undefined
    invocations.push(parsed)
  }
  return invocations
}

type ErrorExtra = Pick<DepthJobError, 'reason' | 'status'>

function errorExtraOf(record: Record<string, unknown>): ErrorExtra | undefined {
  const reason = text(record.reason)
  if (record.reason !== undefined && reason === undefined) return undefined
  if (record.status !== undefined && finiteNumber(record.status) === undefined) return undefined
  return {
    ...(reason === undefined ? {} : { reason }),
    ...(typeof record.status === 'number' ? { status: record.status } : {}),
  }
}

export function parseError(value: unknown): DepthJobError | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const code = nonEmpty(record.code)
  const message = nonEmpty(record.message)
  if (!code || !message) return undefined
  const extra = errorExtraOf(record)
  if (!extra) return undefined
  return { code, message, ...extra }
}

function parseTrajectoryKey(value: unknown): DepthTrajectoryKey | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const frameIndex = integer(record.frameIndex, 0, 5399)
  const dx = finiteNumber(record.dx)
  const dy = finiteNumber(record.dy)
  const weight = finiteNumber(record.weight)
  const angle = finiteNumber(record.angle)
  if (frameIndex === undefined || dx === undefined || dy === undefined) return undefined
  if (weight === undefined || angle === undefined) return undefined
  return { frameIndex, dx, dy, weight, angle }
}

function parseTrajectoryKeys(value: unknown, sourceFrameCount: number): DepthTrajectoryKey[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const keys: DepthTrajectoryKey[] = []
  let previous = -1
  for (const item of value) {
    const key = parseTrajectoryKey(item)
    if (!key || key.frameIndex <= previous || key.frameIndex >= sourceFrameCount) return undefined
    previous = key.frameIndex
    keys.push(key)
  }
  return keys
}

export function depthInterval(value: unknown) {
  return value === 1000 / 30 ? value : integer(value, 1, 60000)
}

function trackedFrameCount(value: unknown, frameCount: number, optical: boolean) {
  return optical ? integer(value, 0, frameCount - 1) : integer(value, frameCount, frameCount)
}

function trajectoryKeys(value: unknown, frameCount: number, optical: boolean) {
  if (optical && Array.isArray(value) && value.length === 0) return []
  return parseTrajectoryKeys(value, frameCount)
}

function parseTrajectory(
  value: unknown,
  frameCount: number,
  frameIntervalMs: number,
): DepthTrajectory | undefined {
  const record = asRecord(value)
  if (!record || record.sourceFrameCount !== frameCount) return undefined
  if (record.algorithm !== 'depth-centroid-v1' && record.algorithm !== 'depth-lk-v1') return undefined
  const optical = record.algorithm === 'depth-lk-v1'
  if (optical !== (frameIntervalMs === 1000 / 30)) return undefined
  const trackedFrames = trackedFrameCount(record.trackedFrames, frameCount, optical)
  if (trackedFrames === undefined) return undefined
  if (record.frameIntervalMs !== frameIntervalMs) return undefined
  if (typeof record.cameraCompensated !== 'boolean') return undefined
  const keys = trajectoryKeys(record.keys, frameCount, optical)
  if (!keys) return undefined
  return {
    algorithm: record.algorithm,
    sourceFrameCount: frameCount,
    trackedFrames,
    frameIntervalMs,
    cameraCompensated: record.cameraCompensated,
    keys,
  }
}

function parseSeam(value: unknown): DepthSeam | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const segmentCount = integer(record.segmentCount, 1, 1000)
  const boundaryCount = integer(record.boundaryCount, 0, 999)
  const overlapFrames = integer(record.overlapFrames, 0, 5399)
  const fusedFrames = integer(record.fusedFrames, 0, 5399)
  if (
    segmentCount === undefined ||
    boundaryCount === undefined ||
    overlapFrames === undefined ||
    fusedFrames === undefined
  ) {
    return undefined
  }
  return { segmentCount, boundaryCount, overlapFrames, fusedFrames }
}

type VideoParts = {
  bytes: number
  sha256: string
  width: number
  height: number
  videoFrames: number
  videoInterval: number
  durationMs: number
}

function videoPartsOf(record: Record<string, unknown>): VideoParts | undefined {
  const bytes = integer(record.bytes, 1, 64 * 1024 * 1024)
  const sha256 = nonEmpty(record.sha256)
  const width = integer(record.width, 1, 4096)
  const height = integer(record.height, 1, 4096)
  const videoFrames = integer(record.frameCount, 1, 5400)
  const videoInterval = depthInterval(record.frameIntervalMs)
  const durationMs = finiteNumber(record.durationMs)
  if (bytes === undefined || sha256 === undefined) return undefined
  if (width === undefined || height === undefined) return undefined
  if (videoFrames === undefined || videoInterval === undefined || durationMs === undefined) {
    return undefined
  }
  return { bytes, sha256, width, height, videoFrames, videoInterval, durationMs }
}

function parseVideoInfo(
  value: unknown,
  frameCount: number,
  frameIntervalMs: number,
): DepthVideoInfo | undefined {
  const record = asRecord(value)
  if (!record || record.contentType !== 'video/x-msvideo') return undefined
  const parts = videoPartsOf(record)
  if (!parts || !SHA256_PATTERN.test(parts.sha256)) return undefined
  if (parts.durationMs < 0) return undefined
  if (parts.videoFrames !== frameCount || parts.videoInterval !== frameIntervalMs) return undefined
  return {
    contentType: 'video/x-msvideo',
    bytes: parts.bytes,
    sha256: parts.sha256,
    width: parts.width,
    height: parts.height,
    frameCount: parts.videoFrames,
    frameIntervalMs: parts.videoInterval,
    durationMs: parts.durationMs,
  }
}

type ResultSource = DepthJobResult['source']
type ResultDimensions = DepthJobResult['dimensions']
type ResultScalars = Pick<
  DepthJobResult,
  'frameCount' | 'frameIntervalMs' | 'segmentCount' | 'reorderedFrames'
>

function parseResultSource(value: unknown): ResultSource | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const assetVersionId = nonEmpty(record.assetVersionId)
  const digest = nonEmpty(record.digest)
  const mediaType = nonEmpty(record.mediaType)
  if (!assetVersionId || !digest || !mediaType) return undefined
  return { assetVersionId, digest, mediaType }
}

function parseDimensions(value: unknown): ResultDimensions | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const width = integer(record.width, 1, 4096)
  const height = integer(record.height, 1, 4096)
  if (width === undefined || height === undefined) return undefined
  return { width, height }
}

function parseResultScalars(
  record: Record<string, unknown>,
  frameCount: number,
  frameIntervalMs: number,
): ResultScalars | undefined {
  const parsedFrameCount = integer(record.frameCount, 1, 5400)
  const parsedInterval = depthInterval(record.frameIntervalMs)
  const segmentCount = integer(record.segmentCount, 1, 1000)
  const reorderedFrames = integer(record.reorderedFrames, 0, 5400)
  if (parsedFrameCount !== frameCount || parsedInterval !== frameIntervalMs) return undefined
  if (segmentCount === undefined || reorderedFrames === undefined) return undefined
  return { frameCount: parsedFrameCount, frameIntervalMs: parsedInterval, segmentCount, reorderedFrames }
}

export function parseResult(
  value: unknown,
  frameCount: number,
  frameIntervalMs: number,
): DepthJobResult | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const source = parseResultSource(record.source)
  const dimensions = parseDimensions(record.dimensions)
  const scalars = parseResultScalars(record, frameCount, frameIntervalMs)
  if (!source || !dimensions || !scalars) return undefined
  const seam = parseSeam(record.seam)
  const trajectory = parseTrajectory(record.trajectory, frameCount, frameIntervalMs)
  const depthVideo = parseVideoInfo(record.depthVideo, frameCount, frameIntervalMs)
  if (!seam || !trajectory || !depthVideo) return undefined
  return { source, ...scalars, dimensions, seam, trajectory, depthVideo }
}

export function parseWriteback(value: unknown): DepthWriteback | null | undefined {
  if (value === null || value === undefined) return null
  const record = asRecord(value)
  if (!record) return undefined
  if (record.status === 'not_applicable') {
    const reason = nonEmpty(record.reason)
    return reason === undefined ? undefined : { status: 'not_applicable', reason }
  }
  if (record.status === 'written') {
    const canvasId = nonEmpty(record.canvasId)
    const canvasVersion = integer(record.canvasVersion, 2, 1_000_000)
    const previousVersion = integer(record.previousVersion, 1, 999_999)
    if (!canvasId || canvasVersion === undefined || previousVersion === undefined) return undefined
    return { status: 'written', canvasId, canvasVersion, previousVersion }
  }
  return undefined
}

export function parseTrigger(value: unknown): DepthTrigger | undefined {
  return value === 'canvas' || value === 'remake' ? value : undefined
}

export function parseStatus(value: unknown): DepthJobStatus | undefined {
  return STATUSES.includes(value as DepthJobStatus) ? (value as DepthJobStatus) : undefined
}
