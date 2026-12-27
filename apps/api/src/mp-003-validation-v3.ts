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
import type { FrameSampleJobRequestV31 } from './mp-003-contract-v31.ts'
import {
  validateFrameSampleJobRequestV31,
  validateFrameSampleMediaOutputForRequestV31,
} from './mp-003-validation-v31.ts'

const V3_SUPPORTED_CONTRACT_VERSIONS = ['0.3.0', '0.3.1'] as const
const MEDIA_V3_OPERATIONS = ['media.audio-extract', 'media.crop', 'media.transcode', 'media.concat'] as const
const MEDIA_V3_CONTENT_TYPES = ['video/mp4', 'audio/mp4', 'audio/wav'] as const
const V3_JOB_KEYS = [
  'contractVersion',
  'context',
  'idempotencyKey',
  'assetVersionId',
  'transfer',
  'output',
  'operation',
]
const V3_READ_GRANT_KEYS = ['role', 'url', 'expiresAt', 'sha256', 'byteSize', 'objectVersion']
const V3_WRITE_GRANT_KEYS = ['url', 'expiresAt', 'maxBytes', 'contentType']
const MEDIA_OUTPUT_COMMON_KEYS = [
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

type MediaV3Operation = (typeof MEDIA_V3_OPERATIONS)[number]
type MediaV3ContentType = (typeof MEDIA_V3_CONTENT_TYPES)[number]
type MediaOutputFormatV3 = 'mp4' | 'm4a' | 'wav'

function isSupportedV3ContractVersion(value: unknown): boolean {
  return typeof value === 'string' && (V3_SUPPORTED_CONTRACT_VERSIONS as readonly string[]).includes(value)
}

function isMediaV3Operation(value: unknown): value is MediaV3Operation {
  return typeof value === 'string' && (MEDIA_V3_OPERATIONS as readonly string[]).includes(value)
}

function isMediaV3ContentType(value: unknown): value is MediaV3ContentType {
  return typeof value === 'string' && (MEDIA_V3_CONTENT_TYPES as readonly string[]).includes(value)
}

function validV3ReadGrant(grant: unknown): boolean {
  if (!isRecord(grant) || !hasExactKeys(grant, V3_READ_GRANT_KEYS)) return false
  return validReadGrantTarget(grant) && validReadGrantSource(grant)
}

function validV3WriteGrant(grant: unknown): boolean {
  if (!isRecord(grant) || !hasExactKeys(grant, V3_WRITE_GRANT_KEYS)) return false
  return validWriteGrantTarget(grant) && isMediaV3ContentType(grant.contentType)
}

function validV3WriteGrantWithBinary(grant: unknown, allowBinary: boolean): boolean {
  if (!isRecord(grant) || !hasExactKeys(grant, V3_WRITE_GRANT_KEYS)) return false
  return (
    validWriteGrantTarget(grant) &&
    (isMediaV3ContentType(grant.contentType) ||
      (allowBinary && grant.contentType === 'application/octet-stream'))
  )
}

function validCropRegionV3(value: unknown): boolean {
  if (!isRecord(value) || !hasExactKeys(value, ['x', 'y', 'width', 'height'])) return false
  if (!intInRange(value.x, 0) || !intInRange(value.y, 0)) return false
  if (!intInRange(value.width, 2, 8192) || value.width % 2 !== 0) return false
  return intInRange(value.height, 2, 8192) && value.height % 2 === 0
}

function validEvenDimensionV3(value: unknown): boolean {
  return intInRange(value, 2, 4096) && value % 2 === 0
}

function validFitV3(value: unknown): boolean {
  return value === undefined || value === 'contain' || value === 'stretch'
}

function validReadGrantCount(operation: MediaV3Operation | undefined, count: number): boolean {
  if (operation === 'media.concat') return count >= 2 && count <= 8
  if (operation !== undefined) return count === 1
  return count >= 1 && count <= 8
}

function checkV3ReadGrants(
  readGrants: unknown,
  operation: MediaV3Operation | undefined,
  errors: string[],
): void {
  if (!Array.isArray(readGrants)) {
    errors.push('invalid_read_grants')
    return
  }
  if (!validReadGrantCount(operation, readGrants.length)) errors.push('invalid_read_grants')
  if (readGrants.some((grant) => !validV3ReadGrant(grant))) errors.push('invalid_read_grant')
}

function checkV3WriteGrant(
  operation: MediaV3Operation | undefined,
  expectedContentType: MediaV3ContentType | undefined,
  write: unknown,
  errors: string[],
): void {
  if (!validV3WriteGrant(write)) {
    errors.push('invalid_write_grant')
    return
  }
  if (operation === undefined || expectedContentType === undefined) return
  if (isRecord(write) && write.contentType !== expectedContentType) {
    errors.push('output_format_write_grant_mismatch')
  }
}

function checkV3Transfer(
  transfer: unknown,
  operation: MediaV3Operation | undefined,
  expectedContentType: MediaV3ContentType | undefined,
  errors: string[],
): void {
  if (!isRecord(transfer) || !hasExactKeys(transfer, ['readGrants', 'writeGrant'])) {
    errors.push('invalid_transfer')
    return
  }
  checkV3ReadGrants(transfer.readGrants, operation, errors)
  checkV3WriteGrant(operation, expectedContentType, transfer.writeGrant, errors)
}

function checkV3AudioHeader(output: Row, errors: string[]): void {
  if (!hasExactKeys(output, ['format'], ['sampleRate', 'channels', 'bitrateKbps'])) {
    errors.push('unknown_output_field')
  }
  if (output.format !== 'm4a' && output.format !== 'wav') errors.push('unsupported_output_format')
}

function checkV3AudioSampleRate(output: Row, errors: string[]): void {
  if (output.sampleRate !== undefined && !intInRange(output.sampleRate, 8000, 96000)) {
    errors.push('invalid_sample_rate')
  }
}

function checkV3AudioChannels(output: Row, errors: string[]): void {
  if (output.channels !== undefined && output.channels !== 1 && output.channels !== 2) {
    errors.push('invalid_channels')
  }
}

function checkV3AudioBitrate(output: Row, errors: string[]): void {
  if (output.bitrateKbps === undefined) return
  if (output.format !== 'm4a') errors.push('wav_bitrate_not_allowed')
  if (!intInRange(output.bitrateKbps, 32, 320)) errors.push('invalid_bitrate_kbps')
}

function checkV3AudioOutput(output: Row, errors: string[]): void {
  checkV3AudioHeader(output, errors)
  checkV3AudioSampleRate(output, errors)
  checkV3AudioChannels(output, errors)
  checkV3AudioBitrate(output, errors)
}

function checkV3TranscodeFields(output: Row, errors: string[]): void {
  if (!validEvenDimensionV3(output.width)) errors.push('invalid_width')
  if (!validEvenDimensionV3(output.height)) errors.push('invalid_height')
  if (!intInRange(output.fps, 1, 120)) errors.push('invalid_fps')
  if (!validFitV3(output.fit)) errors.push('invalid_fit')
}

function checkV3CropOutput(output: Row, errors: string[]): void {
  if (!hasExactKeys(output, ['format', 'region'])) {
    errors.push('invalid_output')
    return
  }
  if (output.format !== 'mp4') errors.push('unsupported_output_format')
  if (!validCropRegionV3(output.region)) errors.push('invalid_crop_region')
}

function checkV3TranscodeOutput(output: Row, errors: string[]): void {
  if (!hasExactKeys(output, ['format', 'width', 'height', 'fps'], ['fit'])) {
    errors.push('invalid_output')
    return
  }
  if (output.format !== 'mp4') errors.push('unsupported_output_format')
  checkV3TranscodeFields(output, errors)
}

function checkV3ConcatCopyOutput(output: Row, errors: string[]): void {
  if (!hasExactKeys(output, ['mode', 'format'])) errors.push('unknown_output_field')
  if (output.format !== 'mp4') errors.push('unsupported_output_format')
}

function checkV3ConcatTranscodeOutput(output: Row, errors: string[]): void {
  if (!hasExactKeys(output, ['mode', 'format', 'width', 'height', 'fps'], ['fit', 'crop'])) {
    errors.push('unknown_output_field')
  }
  if (output.format !== 'mp4') errors.push('unsupported_output_format')
  checkV3TranscodeFields(output, errors)
  if (output.crop !== undefined && !validCropRegionV3(output.crop)) errors.push('invalid_crop_region')
}

function checkV3ConcatOutput(output: Row, errors: string[]): void {
  if (output.mode === 'copy') {
    checkV3ConcatCopyOutput(output, errors)
    return
  }
  if (output.mode === 'transcode') {
    checkV3ConcatTranscodeOutput(output, errors)
    return
  }
  errors.push('unsupported_concat_mode')
}

function checkV3Output(operation: MediaV3Operation | undefined, output: unknown, errors: string[]): void {
  if (!isRecord(output)) {
    errors.push('invalid_output')
    return
  }
  if (operation === 'media.audio-extract') {
    checkV3AudioOutput(output, errors)
    return
  }
  if (operation === 'media.crop') {
    checkV3CropOutput(output, errors)
    return
  }
  if (operation === 'media.transcode') {
    checkV3TranscodeOutput(output, errors)
    return
  }
  if (operation === 'media.concat') checkV3ConcatOutput(output, errors)
}

function v3ExpectedWriteContentType(
  operation: MediaV3Operation | undefined,
  output: unknown,
): MediaV3ContentType | undefined {
  if (!isRecord(output)) return undefined
  const format = output.format
  if (operation === 'media.audio-extract') {
    if (format === 'm4a') return 'audio/mp4'
    if (format === 'wav') return 'audio/wav'
    return undefined
  }
  return format === 'mp4' ? 'video/mp4' : undefined
}

export function validateJobRequestV3(input: unknown): readonly string[] {
  if (!isRecord(input)) return ['request_not_object']
  if (input.operation === 'media.frame-sample') return validateFrameSampleJobRequestV31(input)
  const errors: string[] = []
  if (!hasExactKeys(input, V3_JOB_KEYS)) errors.push('unknown_field')
  if (!isSupportedV3ContractVersion(input.contractVersion)) {
    errors.push('unsupported_contract_version')
  }
  const operation = isMediaV3Operation(input.operation) ? input.operation : undefined
  if (operation === undefined) errors.push('unsupported_operation')
  if (!nonEmpty(input.idempotencyKey)) errors.push('invalid_idempotency_key')
  if (!nonEmpty(input.assetVersionId)) errors.push('invalid_asset_version_id')
  if (!validContext(input.context)) errors.push('invalid_context')
  const expected = v3ExpectedWriteContentType(operation, input.output)
  checkV3Transfer(input.transfer, operation, expected, errors)
  checkV3Output(operation, input.output, errors)
  return errors
}

export function validateProbeRequestV3(input: unknown): readonly string[] {
  if (!isRecord(input)) return ['request_not_object']
  const errors: string[] = []
  if (!hasExactKeys(input, ['contractVersion', 'context', 'assetVersionId', 'source'])) {
    errors.push('unknown_field')
  }
  if (!isSupportedV3ContractVersion(input.contractVersion)) {
    errors.push('unsupported_contract_version')
  }
  if (!nonEmpty(input.assetVersionId)) errors.push('invalid_asset_version_id')
  if (!validContext(input.context)) errors.push('invalid_context')
  if (!validV3ReadGrant(input.source)) errors.push('invalid_read_grant')
  return errors
}

function checkV3RenewReadGrants(readGrants: unknown, errors: string[]): void {
  if (
    !Array.isArray(readGrants) ||
    readGrants.length < 1 ||
    readGrants.length > 8 ||
    readGrants.some((grant) => !validV3ReadGrant(grant))
  ) {
    errors.push('invalid_read_grants')
  }
}

function checkV3RenewTransfer(transfer: unknown, contractVersion: unknown, errors: string[]): void {
  if (!isRecord(transfer) || !hasExactKeys(transfer, ['readGrants', 'writeGrant'])) {
    errors.push('invalid_transfer')
    return
  }
  checkV3RenewReadGrants(transfer.readGrants, errors)
  const allowBinary = contractVersion === '0.3.1'
  if (!validV3WriteGrantWithBinary(transfer.writeGrant, allowBinary)) {
    errors.push('invalid_write_grant')
    return
  }
  if (
    allowBinary &&
    isRecord(transfer.writeGrant) &&
    transfer.writeGrant.contentType === 'application/octet-stream' &&
    (!Array.isArray(transfer.readGrants) || transfer.readGrants.length !== 1)
  ) {
    errors.push('invalid_read_grants')
  }
}

export function validateRenewRequestV3(input: unknown): readonly string[] {
  if (!isRecord(input)) return ['request_not_object']
  const errors: string[] = []
  if (!hasExactKeys(input, ['contractVersion', 'context', 'transfer'])) errors.push('unknown_field')
  if (!isSupportedV3ContractVersion(input.contractVersion)) {
    errors.push('unsupported_contract_version')
  }
  if (!validContext(input.context)) errors.push('invalid_context')
  checkV3RenewTransfer(input.transfer, input.contractVersion, errors)
  return errors
}

type MediaOutputRequestV3 = {
  readonly operation: MediaV3Operation
  readonly output: { readonly format: 'm4a' | 'wav' } | { readonly format: 'mp4' }
  readonly transfer: {
    readonly readGrants: readonly { readonly objectVersion: string }[]
    readonly writeGrant: { readonly contentType: MediaV3ContentType; readonly maxBytes: number }
  }
}

function expectedMediaOutputFormat(request: MediaOutputRequestV3): MediaOutputFormatV3 {
  return request.operation === 'media.audio-extract' ? request.output.format : 'mp4'
}

function contentTypeForFormat(format: MediaOutputFormatV3): MediaV3ContentType {
  if (format === 'wav') return 'audio/wav'
  if (format === 'm4a') return 'audio/mp4'
  return 'video/mp4'
}

function mediaOutputRequiredKeys(format: MediaOutputFormatV3): readonly string[] {
  if (format !== 'mp4') return MEDIA_OUTPUT_COMMON_KEYS
  return [...MEDIA_OUTPUT_COMMON_KEYS, 'width', 'height']
}

function checkMediaOutputType(
  output: Row,
  request: MediaOutputRequestV3,
  expectedFormat: MediaOutputFormatV3,
  expectedContentType: MediaV3ContentType,
  errors: string[],
): void {
  if (
    output.contentType !== expectedContentType ||
    output.contentType !== request.transfer.writeGrant.contentType
  ) {
    errors.push('content_type_mismatch')
  }
  if (output.format !== expectedFormat) errors.push('format_mismatch')
}

function checkMediaOutputFields(
  output: Row,
  expectedFormat: MediaOutputFormatV3,
  maxBytes: number,
  errors: string[],
): void {
  if (!hasExactKeys(output, mediaOutputRequiredKeys(expectedFormat))) {
    errors.push('output_fields_invalid')
  }
  if (!matchesSha(output.sha256)) errors.push('sha256_invalid')
  if (!intInRange(output.byteSize, 1) || output.byteSize > maxBytes) {
    errors.push('byte_size_invalid')
  }
  if (!nonEmpty(output.objectVersion)) errors.push('object_version_missing')
}

function checkMediaOutputSources(output: Row, request: MediaOutputRequestV3, errors: string[]): void {
  const expectedVersions = request.transfer.readGrants.map((grant) => grant.objectVersion)
  const actual = output.sourceObjectVersions
  const matches =
    Array.isArray(actual) &&
    actual.length === expectedVersions.length &&
    !actual.some((version, index) => version !== expectedVersions[index])
  if (!matches) errors.push('source_object_versions_mismatch')
}

function checkMediaOutputTiming(output: Row, errors: string[]): void {
  if (!intInRange(output.durationPts, 1)) errors.push('duration_pts_invalid')
  if (!intInRange(output.timeBaseNumerator, 1) || !intInRange(output.timeBaseDenominator, 1)) {
    errors.push('time_base_invalid')
  }
}

function checkMediaOutputVideoSize(output: Row, expectedFormat: MediaOutputFormatV3, errors: string[]): void {
  if (expectedFormat !== 'mp4') return
  if (!intInRange(output.width, 1, 8192)) errors.push('width_invalid')
  if (!intInRange(output.height, 1, 8192)) errors.push('height_invalid')
}

export function validateMediaOutputForRequest(
  output: unknown,
  request: MediaOutputRequestV3 | FrameSampleJobRequestV31,
): readonly string[] {
  if (request.operation === 'media.frame-sample') {
    return validateFrameSampleMediaOutputForRequestV31(output, request)
  }
  if (!isRecord(output)) return ['output_not_object']
  const errors: string[] = []
  const expectedFormat = expectedMediaOutputFormat(request)
  const expectedContentType = contentTypeForFormat(expectedFormat)
  checkMediaOutputType(output, request, expectedFormat, expectedContentType, errors)
  checkMediaOutputFields(output, expectedFormat, request.transfer.writeGrant.maxBytes, errors)
  checkMediaOutputSources(output, request, errors)
  checkMediaOutputTiming(output, errors)
  checkMediaOutputVideoSize(output, expectedFormat, errors)
  return errors
}
