import { asRecord, type JsonRecord } from './identity-client.ts'
import {
  isFiniteNumber,
  isNonEmptyText,
  isNonNegativeInt,
  isPositiveInt,
  isText,
} from './narration-parse-primitives.ts'
import type {
  JmGenerationArtifact,
  JmGenerationAttempt,
  JmGenerationAttemptStatus,
  JmGenerationContinuity,
  JmGenerationMode,
  JmGenerationReference,
  JmGenerationReferenceLabel,
  JmGenerationReferenceRole,
  JmGenerationRefreshResult,
  JmGenerationStopResult,
  JmGenerationSubmitResult,
  JmGenerationView,
} from './jm-generation-types.ts'

const MODES: readonly JmGenerationMode[] = ['generate', 'replace']
const STATUSES: readonly JmGenerationAttemptStatus[] = [
  'submitting',
  'pending',
  'running',
  'succeeded',
  'failed',
  'uncertain',
  'cancelled',
  'stopped',
  'superseded',
]
const REFERENCE_ROLES: readonly JmGenerationReferenceRole[] = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
]
const REFERENCE_LABELS: readonly JmGenerationReferenceLabel[] = [
  'person',
  'voice',
  'tail_frame',
  'previous_segment',
]
const RESOLUTIONS: readonly JmGenerationAttempt['resolution'][] = ['480p', '720p', '1080p']

function oneOf<T extends string>(value: unknown, values: readonly T[]): T | undefined {
  return values.find((item) => item === value)
}

function nullableNonEmpty(value: unknown, max = 1000): string | null | undefined {
  if (value === null) return null
  return isNonEmptyText(value, max) ? value : undefined
}

function nullableText(value: unknown, max = 1000): string | null | undefined {
  if (value === null) return null
  return isText(value, max) ? value : undefined
}

function parseReference(value: unknown): JmGenerationReference | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const role = oneOf(record.role, REFERENCE_ROLES)
  const label = oneOf(record.label, REFERENCE_LABELS)
  if (!role || !label) return undefined
  if (!isNonEmptyText(record.platformVersionId, 128)) return undefined
  if (!isNonEmptyText(record.digest, 256)) return undefined
  if (!isNonEmptyText(record.mediaType, 128)) return undefined
  if (record.segmentIndex !== undefined && !isNonNegativeInt(record.segmentIndex)) return undefined
  return {
    role,
    label,
    platformVersionId: record.platformVersionId,
    digest: record.digest,
    mediaType: record.mediaType,
    ...(record.segmentIndex === undefined ? {} : { segmentIndex: record.segmentIndex }),
  }
}

function parseReferences(value: unknown): JmGenerationReference[] | undefined {
  if (!Array.isArray(value)) return undefined
  const references: JmGenerationReference[] = []
  for (const item of value) {
    const reference = parseReference(item)
    if (!reference) return undefined
    references.push(reference)
  }
  return references
}

function continuityOptionalFields(record: JsonRecord):
  | {
      previousOutfitMode: string | null
      previousOutfitCustom: string | null
      previousVersionId: string | null
    }
  | undefined {
  const previousOutfitMode = nullableText(record.previousOutfitMode, 128)
  const previousOutfitCustom = nullableText(record.previousOutfitCustom, 1000)
  const previousVersionId = nullableNonEmpty(record.previousVersionId, 128)
  const valid = [
    previousOutfitMode !== undefined,
    previousOutfitCustom !== undefined,
    previousVersionId !== undefined,
    typeof record.sameOutfit === 'boolean',
    typeof record.referenceIncluded === 'boolean',
    record.previousSegmentIndex === null || isNonNegativeInt(record.previousSegmentIndex),
  ].every(Boolean)
  if (!valid) return undefined
  return {
    previousOutfitMode: previousOutfitMode as string | null,
    previousOutfitCustom: previousOutfitCustom as string | null,
    previousVersionId: previousVersionId as string | null,
  }
}

function parseContinuity(value: unknown): JmGenerationContinuity | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const basic = isText(record.outfitMode, 128) && isText(record.outfitCustom, 1000)
  const optional = continuityOptionalFields(record)
  if (!basic || !optional) return undefined
  return {
    outfitMode: record.outfitMode as string,
    outfitCustom: record.outfitCustom as string,
    ...optional,
    sameOutfit: record.sameOutfit as boolean,
    previousSegmentIndex: record.previousSegmentIndex as number | null,
    referenceIncluded: record.referenceIncluded as boolean,
  }
}

function parseArtifactDetails(record: JsonRecord): JmGenerationArtifact | undefined {
  const valid = [
    isNonEmptyText(record.platformVersionId, 128),
    isNonEmptyText(record.digest, 256),
    isNonEmptyText(record.mediaType, 128),
    isNonNegativeInt(record.byteSize),
    isPositiveInt(record.width),
    isPositiveInt(record.height),
    record.durationMs === null || (isFiniteNumber(record.durationMs) && record.durationMs >= 0),
  ].every(Boolean)
  if (!valid) return undefined
  return {
    platformVersionId: record.platformVersionId as string,
    digest: record.digest as string,
    mediaType: record.mediaType as string,
    byteSize: record.byteSize as number,
    width: record.width as number,
    height: record.height as number,
    durationMs: record.durationMs as number | null,
  }
}

function parseArtifact(value: unknown): JmGenerationArtifact | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  return parseArtifactDetails(record)
}

function parseParameters(value: unknown): Record<string, unknown> | undefined {
  const record = asRecord(value)
  return record ? { ...record } : undefined
}

type AttemptKind = {
  mode: JmGenerationMode
  status: JmGenerationAttemptStatus
  resolution: JmGenerationAttempt['resolution']
}

function parseAttemptKind(record: JsonRecord): AttemptKind | undefined {
  const mode = oneOf(record.mode, MODES)
  const status = oneOf(record.status, STATUSES)
  const resolution = oneOf(record.resolution, RESOLUTIONS)
  if (!mode || !status || !resolution) return undefined
  return { mode, status, resolution }
}

type AttemptLinks = {
  invocationId: string | null
  providerRequestId: string | null
  errorCode: string | null
  errorMessage: string | null
  versionId: string | null
  completedAt: string | null
}

function attemptLinks(record: JsonRecord): AttemptLinks | undefined {
  const invocationId = nullableNonEmpty(record.invocationId, 256)
  const providerRequestId = nullableNonEmpty(record.providerRequestId, 256)
  const errorCode = nullableNonEmpty(record.errorCode, 128)
  const errorMessage = nullableText(record.errorMessage, 1000)
  const versionId = nullableNonEmpty(record.versionId, 128)
  const completedAt = nullableNonEmpty(record.completedAt, 64)
  const valid = [
    invocationId !== undefined,
    providerRequestId !== undefined,
    errorCode !== undefined,
    errorMessage !== undefined,
    versionId !== undefined,
    completedAt !== undefined,
  ].every(Boolean)
  if (!valid) return undefined
  return {
    invocationId: invocationId as string | null,
    providerRequestId: providerRequestId as string | null,
    errorCode: errorCode as string | null,
    errorMessage: errorMessage as string | null,
    versionId: versionId as string | null,
    completedAt: completedAt as string | null,
  }
}

type AttemptFields = {
  attemptId: string
  segmentIndex: number
  profileKey: string
  configVersion: number
  modelId: string
  durationSec: number
  prompt: string
  idempotencyKey: string
  stopRequested: boolean
  versionNumber: number | null
  createdAt: string
  updatedAt: string
}

function attemptFields(record: JsonRecord): AttemptFields | undefined {
  const valid = [
    record.aspectRatio === '9:16',
    isNonEmptyText(record.attemptId, 128),
    isPositiveInt(record.segmentIndex),
    isNonEmptyText(record.profileKey, 128),
    isPositiveInt(record.configVersion),
    isNonEmptyText(record.modelId, 256),
    isPositiveInt(record.durationSec),
    isText(record.prompt, 16_000),
    isNonEmptyText(record.idempotencyKey, 128),
    typeof record.stopRequested === 'boolean',
    record.versionNumber === null || isPositiveInt(record.versionNumber),
    isNonEmptyText(record.createdAt, 64),
    isNonEmptyText(record.updatedAt, 64),
  ].every(Boolean)
  if (!valid) return undefined
  return {
    attemptId: record.attemptId as string,
    segmentIndex: record.segmentIndex as number,
    profileKey: record.profileKey as string,
    configVersion: record.configVersion as number,
    modelId: record.modelId as string,
    durationSec: record.durationSec as number,
    prompt: record.prompt as string,
    idempotencyKey: record.idempotencyKey as string,
    stopRequested: record.stopRequested as boolean,
    versionNumber: record.versionNumber as number | null,
    createdAt: record.createdAt as string,
    updatedAt: record.updatedAt as string,
  }
}

function parseAttempt(value: unknown): JmGenerationAttempt | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const kind = parseAttemptKind(record)
  if (!kind) return undefined
  const links = attemptLinks(record)
  if (!links) return undefined
  const fields = attemptFields(record)
  if (!fields) return undefined
  const parameters = parseParameters(record.parameters)
  if (!parameters) return undefined
  const references = parseReferences(record.references)
  if (!references) return undefined
  const continuity = parseContinuity(record.continuity)
  if (continuity === undefined) return undefined
  const artifact = parseArtifact(record.artifact)
  if (artifact === undefined) return undefined
  return {
    attemptId: fields.attemptId,
    segmentIndex: fields.segmentIndex,
    ...kind,
    aspectRatio: '9:16',
    profileKey: fields.profileKey,
    configVersion: fields.configVersion,
    modelId: fields.modelId,
    durationSec: fields.durationSec,
    prompt: fields.prompt,
    parameters,
    references,
    continuity,
    ...links,
    idempotencyKey: fields.idempotencyKey,
    stopRequested: fields.stopRequested,
    versionNumber: fields.versionNumber,
    artifact,
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt,
  }
}

function parseAttempts(value: unknown): JmGenerationAttempt[] | undefined {
  if (!Array.isArray(value)) return undefined
  const attempts: JmGenerationAttempt[] = []
  for (const item of value) {
    const attempt = parseAttempt(item)
    if (!attempt) return undefined
    attempts.push(attempt)
  }
  return attempts
}

function parseGeneration(value: unknown): JmGenerationView | undefined {
  const record: JsonRecord | undefined = asRecord(value)
  if (!record) return undefined
  if (!isNonEmptyText(record.taskId, 128) || !isPositiveInt(record.taskVersion)) return undefined
  if (typeof record.stopped !== 'boolean') return undefined
  const stoppedAt = nullableNonEmpty(record.stoppedAt, 64)
  const stopReason = nullableText(record.stopReason, 1000)
  const activeAttemptId = nullableNonEmpty(record.activeAttemptId, 128)
  const attempts = parseAttempts(record.attempts)
  if (
    stoppedAt === undefined ||
    stopReason === undefined ||
    activeAttemptId === undefined ||
    attempts === undefined
  ) {
    return undefined
  }
  return {
    taskId: record.taskId,
    taskVersion: record.taskVersion,
    stopped: record.stopped,
    stoppedAt,
    stopReason,
    activeAttemptId,
    attempts,
  }
}

export function parseGenerationReadEnvelope(payload: unknown): JmGenerationView | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseGeneration(body.generation)
}

export function parseGenerationSubmitEnvelope(payload: unknown): JmGenerationSubmitResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || typeof body.replayed !== 'boolean') return undefined
  const generation = parseGeneration(body.generation)
  const attempt = parseAttempt(body.attempt)
  if (!generation || !attempt) return undefined
  return { replayed: body.replayed, generation, attempt }
}

export function parseGenerationRefreshEnvelope(payload: unknown): JmGenerationRefreshResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const generation = parseGeneration(body.generation)
  const attempt = parseAttempt(body.attempt)
  if (!generation || !attempt) return undefined
  return { generation, attempt }
}

export function parseGenerationStopEnvelope(payload: unknown): JmGenerationStopResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const generation = parseGeneration(body.generation)
  if (!generation) return undefined
  const attempt = body.attempt === null ? null : parseAttempt(body.attempt)
  if (attempt === undefined) return undefined
  return { generation, attempt }
}

export function parseGenerationAttemptValue(value: unknown): JmGenerationAttempt | undefined {
  return parseAttempt(value)
}
