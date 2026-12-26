import type { ProbeResultV3 } from './mp-003-contract.ts'
import { previewGeometryOf } from './mp-003-preview.ts'
import { hasExactKeys, isRecord, nonEmpty } from './mp-003-validation-common.ts'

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

type ProbeShapeFailure = {
  readonly ok: false
  readonly reason: string
}

type ProbeShapeResult = { readonly ok: true; readonly probe: ProbeResultV3 } | ProbeShapeFailure

export type ProbeShapeOptions = {
  readonly requireEndConfirmed?: boolean
  readonly requireDisplayGeometryMatch?: boolean
}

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

function probeCompletionFailure(
  value: Record<string, unknown>,
  requireEndConfirmed: boolean,
): string | undefined {
  if (typeof value.endConfirmed !== 'boolean') return 'probe_end_flag_invalid'
  if (requireEndConfirmed && !value.endConfirmed) return 'source_end_not_confirmed'
  return undefined
}

function probeEnvelopeFailure(value: unknown): string | undefined {
  if (!isRecord(value)) return 'probe_not_object'
  if (!hasExactKeys(value, PROBE_REQUIRED_KEYS, PROBE_OPTIONAL_KEYS)) {
    return 'probe_fields_invalid'
  }
  return undefined
}

function probeContentFailure(
  value: Record<string, unknown>,
  requireEndConfirmed: boolean,
): string | undefined {
  return (
    probeVersionFailure(value) ??
    probeCodecFailure(value) ??
    probeOptionalTextFailure(value) ??
    probeCompletionFailure(value, requireEndConfirmed)
  )
}

export function validateProbeResultShape(value: unknown, options: ProbeShapeOptions = {}): ProbeShapeResult {
  const envelopeFailure = probeEnvelopeFailure(value)
  if (envelopeFailure !== undefined) return { ok: false, reason: envelopeFailure }
  const failure = probeContentFailure(value as Record<string, unknown>, options.requireEndConfirmed ?? true)
  if (failure !== undefined) return { ok: false, reason: failure }
  const probe = value as unknown as ProbeResultV3
  const geometry = previewGeometryOf(probe, {
    requireDisplayGeometryMatch: options.requireDisplayGeometryMatch ?? true,
  })
  return geometry.ok ? { ok: true, probe } : { ok: false, reason: geometry.reason }
}

export function validateProbeResultV3(value: unknown): ProbeShapeResult {
  return validateProbeResultShape(value, { requireEndConfirmed: true })
}
