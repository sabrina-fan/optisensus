import { createHash } from 'node:crypto'
import { isRecord, nonEmpty } from './mp-003-contract-common.ts'
import {
  FRAME_BUNDLE_MAX_BYTES,
  type ExecutionV31,
  type FrameBundleFrameV31,
  type FrameBundleManifestV31,
  type FrameBundleMediaOutputV31,
  type ParsedFrameBundleV31,
} from './mp-003-contract-v31.ts'

const SHA256_PATTERN = /^[0-9a-f]{64}$/u
const EXECUTION_BASE_KEYS = ['executionId', 'status', 'progress', 'usageId', 'assetVersionId'] as const
const EXECUTION_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const

function safeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function positiveInteger(value: unknown): value is number {
  return safeInteger(value) && value >= 1
}

function nonNegativeInteger(value: unknown): value is number {
  return safeInteger(value) && value >= 0
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function finiteNumberInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function validSha256(value: unknown): value is string {
  return typeof value === 'string' && SHA256_PATTERN.test(value)
}

function validManifestEnvelope(
  value: unknown,
): value is Record<string, unknown> & { frames: unknown[]; cuts: unknown[] } {
  if (!isRecord(value)) return false
  if (
    !exactKeys(value, ['version', 'firstPts', 'timeBaseNumerator', 'timeBaseDenominator', 'frames', 'cuts'])
  ) {
    return false
  }
  if (!validManifestHeader(value) || !validManifestCollections(value)) return false
  return true
}

function validManifestHeader(value: Record<string, unknown>): boolean {
  return (
    value.version === 1 &&
    safeInteger(value.firstPts) &&
    positiveInteger(value.timeBaseNumerator) &&
    positiveInteger(value.timeBaseDenominator)
  )
}

function validManifestCollections(
  value: Record<string, unknown>,
): value is Record<string, unknown> & { frames: unknown[]; cuts: unknown[] } {
  if (!Array.isArray(value.frames) || !Array.isArray(value.cuts)) return false
  return value.frames.length >= 1 && value.frames.length <= 512 && value.cuts.length <= 512
}

function validBundleFrameNumbers(value: Record<string, unknown>): boolean {
  return (
    nonNegativeInteger(value.frameNumber) &&
    nonNegativeInteger(value.timestampMs) &&
    safeInteger(value.pts) &&
    nonNegativeInteger(value.offset) &&
    positiveInteger(value.length) &&
    validSha256(value.sha256)
  )
}

function validBundleFrame(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!exactKeys(value, ['frameNumber', 'timestampMs', 'pts', 'offset', 'length', 'sha256'])) return false
  return validBundleFrameNumbers(value)
}

function validBundleCut(value: unknown): boolean {
  if (!isRecord(value) || !exactKeys(value, ['at', 'score'])) return false
  return finiteNumberInRange(value.at, 0, Number.MAX_SAFE_INTEGER) && finiteNumberInRange(value.score, 0, 1)
}

function decodeManifestJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown
  } catch {
    return undefined
  }
}

function readFrameBundleManifest(
  bundle: Buffer,
): { manifest: FrameBundleManifestV31; jpegBytes: Buffer } | undefined {
  const manifestLength = bundle.readUInt32BE(0)
  if (manifestLength < 2 || manifestLength > bundle.length - 4) return undefined
  const rawManifest = decodeManifestJson(bundle.subarray(4, 4 + manifestLength))
  const manifest = parseFrameBundleManifestV31(rawManifest)
  if (manifest === undefined) return undefined
  return { manifest, jpegBytes: bundle.subarray(4 + manifestLength) }
}

function validJpegSignature(jpeg: Buffer): boolean {
  if (jpeg.length < 4) return false
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return false
  return jpeg[jpeg.length - 2] === 0xff && jpeg[jpeg.length - 1] === 0xd9
}

function validatedBundleJpeg(
  jpegBytes: Buffer,
  frame: FrameBundleFrameV31,
  cursor: number,
): Buffer | undefined {
  if (frame.offset !== cursor) return undefined
  const end = frame.offset + frame.length
  if (!Number.isSafeInteger(end) || end > jpegBytes.length) return undefined
  const jpeg = jpegBytes.subarray(frame.offset, end)
  if (!validJpegSignature(jpeg) || !validSha256(frame.sha256)) return undefined
  const digest = createHash('sha256').update(jpeg).digest('hex')
  return digest === frame.sha256 ? Buffer.from(jpeg) : undefined
}

function validFrameBundleSourceVersions(value: unknown): boolean {
  return Array.isArray(value) && value.length === 1 && nonEmpty(value[0])
}

function validFrameBundleIdentity(value: Record<string, unknown>): boolean {
  return (
    validSha256(value.sha256) &&
    value.contentType === 'application/octet-stream' &&
    nonEmpty(value.objectVersion) &&
    validFrameBundleSourceVersions(value.sourceObjectVersions) &&
    value.format === 'frame-bundle'
  )
}

function validFrameBundleSizes(value: Record<string, unknown>): boolean {
  return (
    positiveInteger(value.byteSize) &&
    value.byteSize <= FRAME_BUNDLE_MAX_BYTES &&
    positiveInteger(value.durationPts) &&
    positiveInteger(value.timeBaseNumerator) &&
    positiveInteger(value.timeBaseDenominator)
  )
}

function validFrameBundleOutput(value: unknown): value is FrameBundleMediaOutputV31 {
  if (!isRecord(value)) return false
  if (
    !exactKeys(value, [
      'byteSize',
      'sha256',
      'contentType',
      'objectVersion',
      'sourceObjectVersions',
      'format',
      'durationPts',
      'timeBaseNumerator',
      'timeBaseDenominator',
    ])
  ) {
    return false
  }
  return validFrameBundleIdentity(value) && validFrameBundleSizes(value)
}

export function parseFrameBundleManifestV31(value: unknown): FrameBundleManifestV31 | undefined {
  if (!validManifestEnvelope(value)) return undefined
  if (!value.frames.every(validBundleFrame) || !value.cuts.every(validBundleCut)) return undefined
  return value as unknown as FrameBundleManifestV31
}

export function parseFrameBundleV31(bytes: Uint8Array): ParsedFrameBundleV31 | undefined {
  if (bytes.byteLength < 4 || bytes.byteLength > FRAME_BUNDLE_MAX_BYTES) return undefined
  const bundle = Buffer.from(bytes)
  const section = readFrameBundleManifest(bundle)
  if (section === undefined) return undefined
  const { manifest, jpegBytes } = section
  let cursor = 0
  const jpegs: Buffer[] = []
  for (const frame of manifest.frames) {
    const jpeg = validatedBundleJpeg(jpegBytes, frame, cursor)
    if (jpeg === undefined) return undefined
    jpegs.push(jpeg)
    cursor += frame.length
  }
  if (cursor !== jpegBytes.length) return undefined
  return { manifest, jpegs }
}

export function isFrameBundleMediaOutputV31(value: unknown): value is FrameBundleMediaOutputV31 {
  return validFrameBundleOutput(value)
}

function validProblem(value: unknown): boolean {
  return (
    isRecord(value) &&
    exactKeys(value, ['code', 'traceId', 'retryable']) &&
    nonEmpty(value.code) &&
    nonEmpty(value.traceId) &&
    typeof value.retryable === 'boolean'
  )
}

function validExecutionStatus(value: unknown): value is ExecutionV31['status'] {
  return typeof value === 'string' && (EXECUTION_STATUSES as readonly string[]).includes(value)
}

function validExecutionProgress(value: unknown): value is number {
  return nonNegativeInteger(value) && value <= 100
}

function validExecutionBase(value: Record<string, unknown>): boolean {
  return (
    nonEmpty(value.executionId) &&
    nonEmpty(value.usageId) &&
    nonEmpty(value.assetVersionId) &&
    validExecutionStatus(value.status) &&
    validExecutionProgress(value.progress)
  )
}

function validExecutionShape(value: Record<string, unknown>): boolean {
  if (value.status === 'succeeded') {
    return (
      exactKeys(value, [...EXECUTION_BASE_KEYS, 'output']) &&
      value.progress === 100 &&
      validFrameBundleOutput(value.output)
    )
  }
  if (value.status === 'failed') {
    return exactKeys(value, [...EXECUTION_BASE_KEYS, 'error']) && validProblem(value.error)
  }
  return exactKeys(value, EXECUTION_BASE_KEYS)
}

export function parseExecutionV31(value: unknown): ExecutionV31 | undefined {
  if (!isRecord(value)) return undefined
  if (!validExecutionBase(value) || !validExecutionShape(value)) return undefined
  return value as unknown as ExecutionV31
}
