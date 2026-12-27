import {
  frameBundleMaxBytes,
  MP003_V3_1_CONTRACT,
  type FrameSampleJobRequestV31,
} from './mp-003-contract-v31.ts'
import {
  hasExactKeys,
  intInRange,
  isRecord,
  matchesSha,
  nonEmpty,
  validContext,
  validReadGrantSource,
  validReadGrantTarget,
  validWriteGrantTarget,
  type Row,
} from './mp-003-validation-common.ts'

const V31_CONTRACT_VERSION = MP003_V3_1_CONTRACT.version
const V31_CONTENT_TYPES = ['video/mp4', 'audio/mp4', 'audio/wav', 'application/octet-stream'] as const
const V31_JOB_KEYS = [
  'contractVersion',
  'context',
  'idempotencyKey',
  'assetVersionId',
  'transfer',
  'output',
  'operation',
]
const V31_READ_GRANT_KEYS = ['role', 'url', 'expiresAt', 'sha256', 'byteSize', 'objectVersion']
const V31_WRITE_GRANT_KEYS = ['url', 'expiresAt', 'maxBytes', 'contentType']
const FRAME_SAMPLE_OUTPUT_KEYS = [
  'format',
  'startMs',
  'endMs',
  'windowMs',
  'minIntervalMs',
  'maxFrames',
  'maxEdge',
  'quality',
]
const CUT_DETECTION_KEYS = ['rate', 'size', 'threshold']
const FRAME_BUNDLE_OUTPUT_KEYS = [
  'byteSize',
  'sha256',
  'contentType',
  'objectVersion',
  'sourceObjectVersions',
  'format',
  'durationPts',
  'timeBaseNumerator',
  'timeBaseDenominator',
]

type V31ContentType = (typeof V31_CONTENT_TYPES)[number]

function isV31ContentType(value: unknown): value is V31ContentType {
  return typeof value === 'string' && (V31_CONTENT_TYPES as readonly string[]).includes(value)
}

function validReadGrant(grant: unknown): boolean {
  if (!isRecord(grant) || !hasExactKeys(grant, V31_READ_GRANT_KEYS)) return false
  return validReadGrantTarget(grant) && validReadGrantSource(grant)
}

function validWriteGrant(grant: unknown): boolean {
  if (!isRecord(grant) || !hasExactKeys(grant, V31_WRITE_GRANT_KEYS)) return false
  return validWriteGrantTarget(grant) && isV31ContentType(grant.contentType)
}

function validCutDetection(value: unknown): boolean {
  if (!isRecord(value) || !hasExactKeys(value, CUT_DETECTION_KEYS)) return false
  return (
    intInRange(value.rate, 1, 60) &&
    intInRange(value.size, 1, 128) &&
    typeof value.threshold === 'number' &&
    Number.isFinite(value.threshold) &&
    value.threshold >= 0 &&
    value.threshold <= 1
  )
}

function validateFrameSampleOutputV31(output: unknown): readonly string[] {
  if (!isRecord(output)) return ['invalid_frame_sample']
  const errors: string[] = []
  if (!hasExactKeys(output, FRAME_SAMPLE_OUTPUT_KEYS, ['cutDetection'])) {
    errors.push('invalid_frame_sample')
  }
  if (!validFrameSampleOutput(output) && !errors.includes('invalid_frame_sample')) {
    errors.push('invalid_frame_sample')
  }
  if (output.cutDetection !== undefined && !validCutDetection(output.cutDetection)) {
    errors.push('invalid_cut_detection')
  }
  return errors
}

function validFrameSampleRange(output: Row): boolean {
  return intInRange(output.startMs, 0) && intInRange(output.endMs, 1) && output.endMs > output.startMs
}

function validFrameSampleLimits(output: Row): boolean {
  return (
    intInRange(output.windowMs, 1) &&
    intInRange(output.minIntervalMs, 1) &&
    intInRange(output.maxFrames, 1, 512) &&
    intInRange(output.maxEdge, 2, 2048) &&
    intInRange(output.quality, 1, 100)
  )
}

function validFrameSampleOutput(output: Row): boolean {
  return output.format === 'frame-bundle' && validFrameSampleRange(output) && validFrameSampleLimits(output)
}

function checkReadGrants(readGrants: unknown, errors: string[]): void {
  if (!Array.isArray(readGrants) || readGrants.length !== 1) {
    errors.push('invalid_read_grants')
    return
  }
  if (readGrants.some((grant) => !validReadGrant(grant))) errors.push('invalid_read_grant')
}

function checkFrameSampleTransfer(
  transfer: unknown,
  expectedContentType: V31ContentType,
  errors: string[],
): void {
  if (!isRecord(transfer) || !hasExactKeys(transfer, ['readGrants', 'writeGrant'])) {
    errors.push('invalid_transfer')
    return
  }
  checkReadGrants(transfer.readGrants, errors)
  if (!validWriteGrant(transfer.writeGrant)) {
    errors.push('invalid_write_grant')
    return
  }
  if (isRecord(transfer.writeGrant) && transfer.writeGrant.contentType !== expectedContentType) {
    errors.push('output_format_write_grant_mismatch')
  }
}

export function validateFrameSampleJobRequestV31(
  input: unknown,
  version: '0.3.1' | '0.3.2' = V31_CONTRACT_VERSION,
): readonly string[] {
  if (!isRecord(input)) return ['request_not_object']
  const errors: string[] = []
  if (!hasExactKeys(input, V31_JOB_KEYS)) errors.push('unknown_field')
  if (input.contractVersion !== version) errors.push('unsupported_contract_version')
  if (input.operation !== 'media.frame-sample') errors.push('unsupported_operation')
  if (!nonEmpty(input.idempotencyKey)) errors.push('invalid_idempotency_key')
  if (!nonEmpty(input.assetVersionId)) errors.push('invalid_asset_version_id')
  if (!validContext(input.context)) errors.push('invalid_context')
  checkFrameSampleTransfer(input.transfer, 'application/octet-stream', errors)
  errors.push(...validateFrameSampleOutputV31(input.output))
  return errors
}

export function validateFrameSampleProbeRequestV31(input: unknown): readonly string[] {
  if (!isRecord(input)) return ['request_not_object']
  const errors: string[] = []
  if (!hasExactKeys(input, ['contractVersion', 'context', 'assetVersionId', 'source'])) {
    errors.push('unknown_field')
  }
  if (input.contractVersion !== V31_CONTRACT_VERSION) errors.push('unsupported_contract_version')
  if (!nonEmpty(input.assetVersionId)) errors.push('invalid_asset_version_id')
  if (!validContext(input.context)) errors.push('invalid_context')
  if (!validReadGrant(input.source)) errors.push('invalid_read_grant')
  return errors
}

export function validateFrameSampleRenewRequestV31(input: unknown): readonly string[] {
  if (!isRecord(input)) return ['request_not_object']
  const errors: string[] = []
  if (!hasExactKeys(input, ['contractVersion', 'context', 'transfer'])) errors.push('unknown_field')
  if (input.contractVersion !== V31_CONTRACT_VERSION) errors.push('unsupported_contract_version')
  if (!validContext(input.context)) errors.push('invalid_context')
  checkFrameSampleTransfer(input.transfer, 'application/octet-stream', errors)
  return errors
}

function checkFrameBundleOutputFields(
  output: Row,
  request: FrameSampleJobRequestV31,
  errors: string[],
): void {
  if (!hasExactKeys(output, FRAME_BUNDLE_OUTPUT_KEYS)) errors.push('output_fields_invalid')
  if (
    output.contentType !== 'application/octet-stream' ||
    output.contentType !== request.transfer.writeGrant.contentType
  ) {
    errors.push('content_type_mismatch')
  }
  if (output.format !== 'frame-bundle') errors.push('format_mismatch')
  if (!matchesSha(output.sha256)) errors.push('sha256_invalid')
  const maxBytes = Math.min(request.transfer.writeGrant.maxBytes, frameBundleMaxBytes())
  if (
    !intInRange(output.byteSize, 1) ||
    (typeof output.byteSize === 'number' && output.byteSize > maxBytes)
  ) {
    errors.push('byte_size_invalid')
  }
  if (!nonEmpty(output.objectVersion)) errors.push('object_version_missing')
}

function checkFrameBundleSources(output: Row, request: FrameSampleJobRequestV31, errors: string[]): void {
  const expected = request.transfer.readGrants[0].objectVersion
  const actual = output.sourceObjectVersions
  if (!Array.isArray(actual) || actual.length !== 1 || actual[0] !== expected) {
    errors.push('source_object_versions_mismatch')
  }
}

function checkFrameBundleTiming(output: Row, errors: string[]): void {
  if (!intInRange(output.durationPts, 1)) errors.push('duration_pts_invalid')
  if (!intInRange(output.timeBaseNumerator, 1) || !intInRange(output.timeBaseDenominator, 1)) {
    errors.push('time_base_invalid')
  }
}

export function validateFrameSampleMediaOutputForRequestV31(
  output: unknown,
  request: FrameSampleJobRequestV31,
): readonly string[] {
  if (!isRecord(output)) return ['output_not_object']
  const errors: string[] = []
  checkFrameBundleOutputFields(output, request, errors)
  checkFrameBundleSources(output, request, errors)
  checkFrameBundleTiming(output, errors)
  return errors
}
