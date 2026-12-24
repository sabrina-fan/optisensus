const CONTRACT_VERSION = '0.2.0'
const V1_CONTRACT_VERSION = '0.1.0'
const HTTPS_URL = /^https:\/\/[^/?#\s]+\/[^\s]*$/u
const SHA256_PATTERN = /^[0-9a-f]{64}$/u
const CONTEXT_KEYS = ['clientId', 'environment', 'tenantId', 'namespace', 'actorId', 'traceId']
const POINT_KEYS = ['pts', 'timeBaseNumerator', 'timeBaseDenominator']
const ENVELOPE_KEYS = [
  'contractVersion',
  'context',
  'idempotencyKey',
  'assetVersionId',
  'transfer',
  'selection',
  'output',
  'operation',
]
const V1_ENVELOPE_REQUIRED = [
  'contractVersion',
  'context',
  'idempotencyKey',
  'assetVersionId',
  'transfer',
  'mode',
]
const V1_READ_GRANT_KEYS = ['url', 'expiresAt', 'role', 'sha256', 'byteSize']
const V1_WRITE_GRANT_KEYS = ['url', 'expiresAt', 'maxBytes', 'contentType']
type Row = Record<string, unknown>

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function intInRange(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function validDateText(value: unknown): boolean {
  return nonEmpty(value) && !Number.isNaN(Date.parse(value))
}

function validHttpsUrl(value: unknown): boolean {
  return nonEmpty(value) && HTTPS_URL.test(value)
}

function matchesSha(value: unknown): boolean {
  return typeof value === 'string' && SHA256_PATTERN.test(value)
}

function allowedMime(value: unknown): value is 'image/jpeg' | 'image/png' {
  return value === 'image/jpeg' || value === 'image/png'
}

function checkEnvelope(input: Row, errors: string[]): void {
  if (Object.keys(input).some((key) => !ENVELOPE_KEYS.includes(key))) errors.push('unknown_field')
  for (const key of ENVELOPE_KEYS) if (!Object.hasOwn(input, key)) errors.push(`missing_${key}`)
  if (input.contractVersion !== CONTRACT_VERSION) errors.push('unsupported_contract_version')
  if (input.operation !== 'media.frame') errors.push('unsupported_operation')
  if (!nonEmpty(input.idempotencyKey)) errors.push('invalid_idempotency_key')
  if (!nonEmpty(input.assetVersionId)) errors.push('invalid_asset_version_id')
}

function validContext(context: unknown): boolean {
  if (!isRecord(context)) return false
  if (Object.keys(context).length !== CONTEXT_KEYS.length) return false
  return CONTEXT_KEYS.every((key) => nonEmpty(context[key]))
}

function validReadGrantTarget(grant: Row): boolean {
  if (grant.role !== 'source' || !validHttpsUrl(grant.url)) return false
  return validDateText(grant.expiresAt)
}

function validReadGrantSource(grant: Row): boolean {
  if (!matchesSha(grant.sha256) || !intInRange(grant.byteSize, 1)) return false
  return nonEmpty(grant.objectVersion)
}

function checkReadGrants(readGrants: unknown, errors: string[]): void {
  if (!Array.isArray(readGrants) || readGrants.length !== 1) {
    errors.push('invalid_read_grants')
    return
  }
  const grant = readGrants[0]
  if (!isRecord(grant) || !validReadGrantTarget(grant) || !validReadGrantSource(grant)) {
    errors.push('invalid_read_grant')
  }
}

function validWriteGrantTarget(write: Row): boolean {
  if (!validHttpsUrl(write.url) || !validDateText(write.expiresAt)) return false
  return intInRange(write.maxBytes, 1)
}

function checkWriteGrant(write: unknown, errors: string[]): string | undefined {
  if (!isRecord(write)) {
    errors.push('invalid_write_grant')
    return undefined
  }
  if (!validWriteGrantTarget(write)) errors.push('invalid_write_grant')
  if (!allowedMime(write.contentType)) {
    errors.push('invalid_write_content_type')
    return undefined
  }
  return write.contentType
}

function checkTransfer(transfer: unknown, errors: string[]): string | undefined {
  if (!isRecord(transfer)) {
    errors.push('invalid_transfer')
    return undefined
  }
  checkReadGrants(transfer.readGrants, errors)
  return checkWriteGrant(transfer.writeGrant, errors)
}

function hasUnknownSelectionKey(selection: Row): boolean {
  return Object.keys(selection).some((key) => key !== 'strategy' && key !== 'point')
}

function validPoint(point: Row): boolean {
  if (!intInRange(point.pts, 0)) return false
  if (!intInRange(point.timeBaseNumerator, 1)) return false
  return intInRange(point.timeBaseDenominator, 1)
}

function checkTimestampSelection(selection: Row, errors: string[]): void {
  if (hasUnknownSelectionKey(selection)) {
    errors.push('invalid_selection_point')
    return
  }
  const point = selection.point
  if (!isRecord(point) || Object.keys(point).some((key) => !POINT_KEYS.includes(key))) {
    errors.push('invalid_selection_point')
    return
  }
  if (!validPoint(point)) errors.push('invalid_selection_point')
}

function checkSelection(selection: unknown, errors: string[]): void {
  if (!isRecord(selection)) {
    errors.push('invalid_selection')
    return
  }
  if (selection.strategy === 'timestamp') {
    checkTimestampSelection(selection, errors)
    return
  }
  if (selection.strategy === 'head' || selection.strategy === 'tail') {
    if (Object.keys(selection).some((key) => key !== 'strategy')) errors.push('invalid_selection')
    return
  }
  errors.push('unsupported_selection_strategy')
}

function outputMimeOf(format: unknown): string | undefined {
  if (format === 'png') return 'image/png'
  if (format === 'jpeg') return 'image/jpeg'
  return undefined
}

function checkOutputHeader(output: Row, writeContentType: string | undefined, errors: string[]): void {
  if (Object.keys(output).some((key) => !['format', 'sizing', 'quality'].includes(key))) {
    errors.push('unknown_output_field')
  }
  if (output.format !== 'jpeg' && output.format !== 'png') errors.push('unsupported_output_format')
  const expectedMime = outputMimeOf(output.format)
  if (expectedMime !== undefined && writeContentType !== undefined && expectedMime !== writeContentType) {
    errors.push('output_format_write_grant_mismatch')
  }
}

function checkOutputQuality(output: Row, errors: string[]): void {
  if (output.quality === undefined) return
  if (output.format === 'png') errors.push('png_quality_not_allowed')
  if (!intInRange(output.quality, 1, 100)) errors.push('invalid_quality')
}

function checkLongEdgeSizing(sizing: Row, errors: string[]): void {
  if (Object.keys(sizing).length !== 2 || !intInRange(sizing.maxLongEdge, 1, 8192)) {
    errors.push('invalid_long_edge')
  }
}

function checkBoxSizing(sizing: Row, errors: string[]): void {
  if (Object.keys(sizing).length !== 3 || !intInRange(sizing.maxWidth, 1, 8192)) {
    errors.push('invalid_box')
    return
  }
  if (!intInRange(sizing.maxHeight, 1, 8192)) errors.push('invalid_box')
}

function checkSizing(sizing: unknown, errors: string[]): void {
  if (!isRecord(sizing)) {
    errors.push('invalid_sizing')
    return
  }
  if (sizing.mode === 'long-edge') {
    checkLongEdgeSizing(sizing, errors)
    return
  }
  if (sizing.mode === 'box') {
    checkBoxSizing(sizing, errors)
    return
  }
  if (sizing.mode === 'source') {
    if (Object.keys(sizing).length !== 1) errors.push('invalid_source_sizing')
    return
  }
  errors.push('unsupported_sizing_mode')
}

function checkOutput(output: unknown, writeContentType: string | undefined, errors: string[]): void {
  if (!isRecord(output)) {
    errors.push('invalid_output')
    return
  }
  checkOutputHeader(output, writeContentType, errors)
  checkOutputQuality(output, errors)
  checkSizing(output.sizing, errors)
}

export function validateFrameRequestV2(input: unknown): readonly string[] {
  if (!isRecord(input)) return ['request_not_object']
  const errors: string[] = []
  checkEnvelope(input, errors)
  if (!validContext(input.context)) errors.push('invalid_context')
  const writeContentType = checkTransfer(input.transfer, errors)
  checkSelection(input.selection, errors)
  checkOutput(input.output, writeContentType, errors)
  return errors
}

function hasExactKeys(value: Row, required: readonly string[], optional: readonly string[] = []): boolean {
  const allowed = [...required, ...optional]
  return (
    Object.keys(value).every((key) => allowed.includes(key)) &&
    required.every((key) => Object.hasOwn(value, key))
  )
}

function validV1ReadGrant(grant: unknown): boolean {
  if (!isRecord(grant) || !hasExactKeys(grant, V1_READ_GRANT_KEYS)) return false
  if (!nonEmpty(grant.role) || !validHttpsUrl(grant.url) || !validDateText(grant.expiresAt)) return false
  return matchesSha(grant.sha256) && intInRange(grant.byteSize, 1)
}

function validV1WriteGrant(grant: unknown): boolean {
  if (!isRecord(grant) || !hasExactKeys(grant, V1_WRITE_GRANT_KEYS)) return false
  if (!validHttpsUrl(grant.url) || !validDateText(grant.expiresAt)) return false
  return intInRange(grant.maxBytes, 1) && allowedMime(grant.contentType)
}

function validV1Transfer(transfer: unknown): boolean {
  if (!isRecord(transfer) || !hasExactKeys(transfer, ['readGrants', 'writeGrant'])) return false
  if (!Array.isArray(transfer.readGrants) || transfer.readGrants.length !== 1) return false
  return validV1ReadGrant(transfer.readGrants[0]) && validV1WriteGrant(transfer.writeGrant)
}

function checkV1Mode(input: Row, errors: string[]): void {
  if (input.mode === 'timestamp') {
    if (!Object.hasOwn(input, 'timeMs') || !intInRange(input.timeMs, 0)) errors.push('invalid_time_ms')
  } else if (input.mode === 'tail') {
    if (Object.hasOwn(input, 'timeMs')) errors.push('tail_has_time_ms')
  } else errors.push('invalid_mode')
}

export function validateFrameRequestV1(input: unknown): readonly string[] {
  if (!isRecord(input)) return ['request_not_object']
  const errors: string[] = []
  if (!hasExactKeys(input, V1_ENVELOPE_REQUIRED, ['timeMs'])) errors.push('unknown_field')
  if (input.contractVersion !== V1_CONTRACT_VERSION) errors.push('unsupported_contract_version')
  if (!nonEmpty(input.idempotencyKey) || !nonEmpty(input.assetVersionId)) errors.push('invalid_identifier')
  if (!validContext(input.context)) errors.push('invalid_context')
  if (!validV1Transfer(input.transfer)) errors.push('invalid_transfer')
  checkV1Mode(input, errors)
  return errors
}

function validMediaTime(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.pts !== 'number' || !Number.isSafeInteger(value.pts)) return false
  if (!intInRange(value.timeBaseNumerator, 1)) return false
  return intInRange(value.timeBaseDenominator, 1)
}

function validOutputByteSize(value: unknown, maxBytes: number): boolean {
  return intInRange(value, 1) && value <= maxBytes
}

function checkSizingBounds(
  sizing: {
    readonly mode: string
    readonly maxLongEdge?: number
    readonly maxWidth?: number
    readonly maxHeight?: number
  },
  width: number,
  height: number,
  errors: string[],
): void {
  if (sizing.mode === 'long-edge' && Math.max(width, height) > (sizing.maxLongEdge ?? 0)) {
    errors.push('exceeds_long_edge')
  }
  if (sizing.mode === 'box' && (width > (sizing.maxWidth ?? 0) || height > (sizing.maxHeight ?? 0))) {
    errors.push('exceeds_box')
  }
}

function checkOutputSize(
  output: Row,
  request: {
    readonly output: {
      readonly sizing: {
        readonly mode: string
        readonly maxLongEdge?: number
        readonly maxWidth?: number
        readonly maxHeight?: number
      }
    }
  },
  sourceSize: { readonly width: number; readonly height: number } | undefined,
  errors: string[],
): void {
  const width = output.width
  const height = output.height
  if (!intInRange(width, 1, 8192)) errors.push('width_invalid')
  if (!intInRange(height, 1, 8192)) errors.push('height_invalid')
  if (!intInRange(width, 1, 8192) || !intInRange(height, 1, 8192)) return
  checkSizingBounds(request.output.sizing, width, height, errors)
  if (sourceSize !== undefined && (width > sourceSize.width || height > sourceSize.height)) {
    errors.push('upscaling_not_allowed')
  }
}

function checkOutputSourceVersion(
  output: Row,
  request: {
    readonly assetVersionId?: string
    readonly transfer: {
      readonly readGrants?: readonly { readonly objectVersion?: string }[]
    }
  },
  errors: string[],
): void {
  if (!nonEmpty(output.sourceObjectVersion)) {
    errors.push('source_object_version_missing')
    return
  }
  const expected = request.transfer.readGrants?.[0]?.objectVersion ?? request.assetVersionId
  if (nonEmpty(expected) && output.sourceObjectVersion !== expected) {
    errors.push('source_object_version_mismatch')
  }
}

export function validateOutputForRequest(
  output: unknown,
  request: {
    readonly assetVersionId?: string
    readonly output: {
      readonly format: 'jpeg' | 'png'
      readonly sizing: {
        readonly mode: string
        readonly maxLongEdge?: number
        readonly maxWidth?: number
        readonly maxHeight?: number
      }
    }
    readonly transfer: {
      readonly readGrants?: readonly { readonly objectVersion?: string }[]
      readonly writeGrant: { readonly contentType: 'image/jpeg' | 'image/png'; readonly maxBytes: number }
    }
  },
  sourceSize?: { readonly width: number; readonly height: number },
): readonly string[] {
  if (!isRecord(output)) return ['output_not_object']
  const errors: string[] = []
  const expectedMime = request.output.format === 'png' ? 'image/png' : 'image/jpeg'
  if (output.contentType !== expectedMime || output.contentType !== request.transfer.writeGrant.contentType) {
    errors.push('content_type_mismatch')
  }
  if (!matchesSha(output.sha256)) errors.push('sha256_invalid')
  if (!validOutputByteSize(output.byteSize, request.transfer.writeGrant.maxBytes)) {
    errors.push('byte_size_invalid')
  }
  if (!nonEmpty(output.objectVersion)) errors.push('object_version_missing')
  checkOutputSourceVersion(output, request, errors)
  checkOutputSize(output, request, sourceSize, errors)
  if (!validMediaTime(output.actual)) errors.push('actual_invalid')
  return errors
}
