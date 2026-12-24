import { isIdentifier, type ParsedValue } from './access-policy.ts'
import type { MediaTime, ProbeResultV3, SelectionPolicy } from './mp-003-contract.ts'
import {
  mapPreviewTime,
  parsePreviewSeconds,
  previewGeometryOf,
  type PreviewTimeMapping,
} from './mp-003-preview.ts'
import { hasExactKeys, isRecord, matchesSha, nonEmpty } from './mp-003-validation-common.ts'
import { validateOutputForRequest } from './mp-003-validation.ts'
import { compareRational, formatRational, reduce, type Rational } from './remake-rational.ts'

export const REMAKE_MAX_OUTPUT_BYTES = 32 * 1024 * 1024
export const REMAKE_OUTPUT_CONTENT_TYPE = 'image/png'

const REQUEST_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/u
const TIME_TEXT_PATTERN = /^-?(?:\d{1,18}\/\d{1,18}|\d{1,18}(?:\.\d{1,18})?)$/u
const IDENTITY_FIELDS = new Set([
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workspace_id',
  'owner_namespace',
  'projectId',
  'project_id',
  'workbench',
  'userId',
  'user_id',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
])
const IMPORT_KEYS = ['assetId', 'versionId'] as const
const FRAME_KEYS = ['timeSeconds', 'requestKey'] as const
const PROBE_REQUIRED_KEYS = [
  'assetVersionId',
  'sourceObjectVersion',
  'width',
  'height',
  'codedWidth',
  'codedHeight',
  'rotation',
  'firstPts',
  'durationPts',
  'timeBaseNumerator',
  'timeBaseDenominator',
  'frameRateNumerator',
  'frameRateDenominator',
  'endConfirmed',
  'hasAudio',
  'videoCodec',
  'formatName',
] as const
const PROBE_OPTIONAL_KEYS = ['endReason', 'audioCodec'] as const
const OUTPUT_KEYS = [
  'byteSize',
  'sha256',
  'contentType',
  'actual',
  'sourceObjectVersion',
  'objectVersion',
  'width',
  'height',
] as const
const MEDIA_TIME_KEYS = ['pts', 'timeBaseNumerator', 'timeBaseDenominator'] as const

export type RemakeImportInput = {
  readonly assetId: string
  readonly versionId: string
}

export type RemakeFrameInput = {
  readonly timeSeconds: string | number
  readonly requestKey?: string
}

function tampered(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(record).some((key) => !allowed.includes(key) && IDENTITY_FIELDS.has(key))
}

export function parseRemakeImportBody(body: unknown): ParsedValue<RemakeImportInput> {
  if (!isRecord(body)) return { ok: false, tampered: false }
  const keys = Object.keys(body)
  if (keys.some((key) => !(IMPORT_KEYS as readonly string[]).includes(key))) {
    return { ok: false, tampered: tampered(body, IMPORT_KEYS) }
  }
  if (!IMPORT_KEYS.every((key) => Object.hasOwn(body, key))) return { ok: false, tampered: false }
  if (!isIdentifier(body.assetId) || !isIdentifier(body.versionId)) return { ok: false, tampered: false }
  return { ok: true, value: { assetId: body.assetId, versionId: body.versionId } }
}

function validTimeInput(value: unknown): value is string | number {
  if (typeof value === 'number') return Number.isFinite(value) && timeTextOf(value) !== undefined
  if (typeof value !== 'string') return false
  return timeTextOf(value) !== undefined
}

export function parseRemakeFrameBody(body: unknown): ParsedValue<RemakeFrameInput> {
  if (!isRecord(body)) return { ok: false, tampered: false }
  const keys = Object.keys(body)
  if (keys.some((key) => !(FRAME_KEYS as readonly string[]).includes(key))) {
    return { ok: false, tampered: tampered(body, FRAME_KEYS) }
  }
  if (!Object.hasOwn(body, 'timeSeconds') || !validTimeInput(body.timeSeconds)) {
    return { ok: false, tampered: false }
  }
  let requestKey: string | undefined
  if (Object.hasOwn(body, 'requestKey')) {
    if (typeof body.requestKey !== 'string' || !REQUEST_KEY_PATTERN.test(body.requestKey)) {
      return { ok: false, tampered: false }
    }
    requestKey = body.requestKey
  }
  return {
    ok: true,
    value: {
      timeSeconds: body.timeSeconds,
      ...(requestKey === undefined ? {} : { requestKey }),
    },
  }
}

export type ProbeShapeFailure = {
  readonly ok: false
  readonly reason: string
}

export type ProbeShapeResult = { readonly ok: true; readonly probe: ProbeResultV3 } | ProbeShapeFailure

function probeVersionFailure(value: Record<string, unknown>): string | undefined {
  return nonEmpty(value.assetVersionId) && nonEmpty(value.sourceObjectVersion)
    ? undefined
    : 'probe_version_missing'
}

function probeCodecFailure(value: Record<string, unknown>): string | undefined {
  return nonEmpty(value.videoCodec) && nonEmpty(value.formatName) ? undefined : 'probe_codec_missing'
}

function probeOptionalTextFailure(value: Record<string, unknown>): string | undefined {
  if (typeof value.hasAudio !== 'boolean') return 'probe_audio_flag_invalid'
  if (value.endReason !== undefined && !nonEmpty(value.endReason)) return 'probe_end_reason_invalid'
  if (value.audioCodec !== undefined && !nonEmpty(value.audioCodec)) {
    return 'probe_audio_codec_invalid'
  }
  return undefined
}

function probeCompletionFailure(value: Record<string, unknown>): string | undefined {
  if (typeof value.endConfirmed !== 'boolean') return 'probe_end_flag_invalid'
  if (!value.endConfirmed) return 'source_end_not_confirmed'
  return undefined
}

export function validateProbeResultV3(value: unknown): ProbeShapeResult {
  if (!isRecord(value)) return { ok: false, reason: 'probe_not_object' }
  if (!hasExactKeys(value, PROBE_REQUIRED_KEYS, PROBE_OPTIONAL_KEYS)) {
    return { ok: false, reason: 'probe_fields_invalid' }
  }
  const failure =
    probeVersionFailure(value) ??
    probeCodecFailure(value) ??
    probeOptionalTextFailure(value) ??
    probeCompletionFailure(value)
  if (failure !== undefined) return { ok: false, reason: failure }
  const probe = value as unknown as ProbeResultV3
  const geometry = previewGeometryOf(probe)
  if (!geometry.ok) return { ok: false, reason: geometry.reason }
  return { ok: true, probe }
}

export type LockedProbeSource = {
  readonly sourceVersionId: string
  readonly sourceObjectVersion: string
}

export type LockedProbeFailure = {
  readonly ok: false
  readonly code:
    | 'REMAKE_SOURCE_INDETERMINATE'
    | 'REMAKE_SOURCE_PROBE_INVALID'
    | 'REMAKE_SOURCE_PROBE_MISMATCH'
  readonly status: 422
  readonly reason: string
}

export type LockedProbeResult = { readonly ok: true; readonly probe: ProbeResultV3 } | LockedProbeFailure

export function validateRemakeProbe(value: unknown, source: LockedProbeSource): LockedProbeResult {
  const shape = validateProbeResultV3(value)
  if (!shape.ok) {
    const indeterminate = shape.reason === 'source_end_not_confirmed'
    return {
      ok: false,
      code: indeterminate ? 'REMAKE_SOURCE_INDETERMINATE' : 'REMAKE_SOURCE_PROBE_INVALID',
      status: 422,
      reason: shape.reason,
    }
  }
  if (shape.probe.assetVersionId !== source.sourceVersionId) {
    return {
      ok: false,
      code: 'REMAKE_SOURCE_PROBE_MISMATCH',
      status: 422,
      reason: 'probe_version_mismatch',
    }
  }
  if (shape.probe.sourceObjectVersion !== source.sourceObjectVersion) {
    return {
      ok: false,
      code: 'REMAKE_SOURCE_PROBE_MISMATCH',
      status: 422,
      reason: 'probe_object_version_mismatch',
    }
  }
  return shape
}

function timeTextOf(value: unknown): string | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return undefined
    const text = String(value)
    return TIME_TEXT_PATTERN.test(text) ? text : undefined
  }
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return TIME_TEXT_PATTERN.test(text) ? text : undefined
}

export type RemakeTimeFailure = {
  readonly ok: false
  readonly code: 'REMAKE_TIME_INVALID' | 'REMAKE_TIME_OUT_OF_RANGE' | 'REMAKE_SOURCE_PROBE_INVALID'
  readonly status: number
  readonly reason: string
}

export type RemakeTimeResult = { readonly ok: true; readonly mapping: PreviewTimeMapping } | RemakeTimeFailure

export function mapRemakeTime(probe: ProbeResultV3, value: unknown): RemakeTimeResult {
  const text = timeTextOf(value)
  if (text === undefined) {
    return { ok: false, code: 'REMAKE_TIME_INVALID', status: 400, reason: 'time_invalid' }
  }
  const mapped = mapPreviewTime(probe, text)
  if (mapped.ok) return { ok: true, mapping: mapped }
  if (mapped.code === 'OUT_OF_RANGE') {
    return { ok: false, code: 'REMAKE_TIME_OUT_OF_RANGE', status: 422, reason: 'time_out_of_range' }
  }
  if (mapped.code === 'INVALID_TIME') {
    return { ok: false, code: 'REMAKE_TIME_INVALID', status: 400, reason: 'time_invalid' }
  }
  return { ok: false, code: 'REMAKE_SOURCE_PROBE_INVALID', status: 422, reason: 'probe_invalid' }
}

export function remakeDurationSeconds(probe: ProbeResultV3): string | undefined {
  const geometry = previewGeometryOf(probe)
  if (!geometry.ok) return undefined
  return formatRational({
    n: BigInt(probe.durationPts) * BigInt(probe.timeBaseNumerator),
    d: BigInt(probe.timeBaseDenominator),
  })
}

export type RemakeOutputSource = {
  readonly sourceVersionId: string
  readonly sourceObjectVersion: string
  readonly sourceSha256: string
  readonly sourceByteSize: number
  readonly probe: ProbeResultV3
}

export type RemakeFrameBasis = {
  readonly sourceVersionId: string
  readonly sourceObjectVersion: string
  readonly sourceSha256: string
  readonly sourceByteSize: number
  readonly sourceWidth: number
  readonly sourceHeight: number
  readonly requestedSeconds: string
  readonly pointSeconds: string
  readonly durationSeconds: string
  readonly frameDurationSeconds: string
  readonly selection: Extract<SelectionPolicy, { readonly strategy: 'timestamp' }>
  readonly actual: MediaTime
  readonly actualSeconds: string
  readonly output: {
    readonly contentType: 'image/png'
    readonly sha256: string
    readonly byteSize: number
    readonly objectVersion: string
    readonly width: number
    readonly height: number
  }
}

export type RemakeOutputFailure = { readonly ok: false; readonly reason: string }

export type RemakeOutputResult = { readonly ok: true; readonly basis: RemakeFrameBasis } | RemakeOutputFailure

function outputEnvelopeFailure(output: unknown, source: RemakeOutputSource): string | undefined {
  if (!isRecord(output)) return 'output_not_object'
  if (!hasExactKeys(output, OUTPUT_KEYS)) return 'output_fields_invalid'
  const errors = validateOutputForRequest(
    output,
    {
      assetVersionId: source.sourceVersionId,
      output: { format: 'png', sizing: { mode: 'source' } },
      transfer: {
        readGrants: [{ objectVersion: source.sourceObjectVersion }],
        writeGrant: { contentType: REMAKE_OUTPUT_CONTENT_TYPE, maxBytes: REMAKE_MAX_OUTPUT_BYTES },
      },
    },
    { width: source.probe.width, height: source.probe.height },
  )
  return errors.length > 0 ? errors[0] : undefined
}

function outputReceiptFailure(
  output: Record<string, unknown>,
  source: RemakeOutputSource,
): string | undefined {
  if (!isRecord(output.actual) || !hasExactKeys(output.actual, MEDIA_TIME_KEYS)) {
    return 'actual_invalid'
  }
  if (output.width !== source.probe.width || output.height !== source.probe.height) {
    return 'output_dimensions_mismatch'
  }
  if (
    typeof output.objectVersion !== 'string' ||
    output.objectVersion.length > 256 ||
    !nonEmpty(output.objectVersion)
  ) {
    return 'object_version_invalid'
  }
  if (!matchesSha(output.sha256) || typeof output.byteSize !== 'number') {
    return 'output_receipt_invalid'
  }
  return undefined
}

type OutputTiming = {
  readonly ok: true
  readonly actual: Rational
  readonly frameDuration: Rational
  readonly actualMediaTime: MediaTime
}

type OutputTimingFailure = { readonly ok: false; readonly reason: string }

function frameWindowFailure(actual: Rational, point: Rational, frameDuration: Rational): string | undefined {
  if (compareRational(actual, point) > 0) return 'actual_after_requested'
  const upperBound = reduce(
    actual.n * frameDuration.d + frameDuration.n * actual.d,
    actual.d * frameDuration.d,
  )
  if (compareRational(point, upperBound) >= 0) return 'actual_frame_not_covering_point'
  return undefined
}

function validateOutputTiming(
  output: Record<string, unknown>,
  source: RemakeOutputSource,
  mapping: PreviewTimeMapping,
): OutputTiming | OutputTimingFailure {
  const actualInput = output.actual as Record<string, unknown>
  const pts = actualInput.pts as number
  const timeBaseNumerator = actualInput.timeBaseNumerator as number
  const timeBaseDenominator = actualInput.timeBaseDenominator as number
  if (pts < 0) return { ok: false, reason: 'actual_negative' }
  const point = parsePreviewSeconds(mapping.pointSeconds)
  if (point === undefined) return { ok: false, reason: 'mapping_invalid' }
  const actual: Rational = reduce(BigInt(pts) * BigInt(timeBaseNumerator), BigInt(timeBaseDenominator))
  const frameDuration: Rational = reduce(
    BigInt(source.probe.frameRateDenominator),
    BigInt(source.probe.frameRateNumerator),
  )
  const windowFailure = frameWindowFailure(actual, point, frameDuration)
  if (windowFailure !== undefined) return { ok: false, reason: windowFailure }
  return {
    ok: true,
    actual,
    frameDuration,
    actualMediaTime: { pts, timeBaseNumerator, timeBaseDenominator },
  }
}

export function validateRemakeOutput(
  output: unknown,
  input: { readonly source: RemakeOutputSource; readonly mapping: PreviewTimeMapping },
): RemakeOutputResult {
  const envelopeFailure = outputEnvelopeFailure(output, input.source)
  if (envelopeFailure !== undefined) return { ok: false, reason: envelopeFailure }
  const record = output as Record<string, unknown>
  const receiptFailure = outputReceiptFailure(record, input.source)
  if (receiptFailure !== undefined) return { ok: false, reason: receiptFailure }
  const timing = validateOutputTiming(record, input.source, input.mapping)
  if (!timing.ok) return { ok: false, reason: timing.reason }
  return {
    ok: true,
    basis: {
      sourceVersionId: input.source.sourceVersionId,
      sourceObjectVersion: input.source.sourceObjectVersion,
      sourceSha256: input.source.sourceSha256,
      sourceByteSize: input.source.sourceByteSize,
      sourceWidth: input.source.probe.width,
      sourceHeight: input.source.probe.height,
      requestedSeconds: input.mapping.requestedSeconds,
      pointSeconds: input.mapping.pointSeconds,
      durationSeconds: input.mapping.durationSeconds,
      frameDurationSeconds: formatRational(timing.frameDuration),
      selection: input.mapping.selection,
      actual: timing.actualMediaTime,
      actualSeconds: formatRational(timing.actual),
      output: {
        contentType: 'image/png',
        sha256: record.sha256 as string,
        byteSize: record.byteSize as number,
        objectVersion: record.objectVersion as string,
        width: record.width as number,
        height: record.height as number,
      },
    },
  }
}
