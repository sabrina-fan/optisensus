import type { JmJsonObject } from './json-types.ts'

export const JM_GENERATION_MODES = ['generate', 'replace'] as const
export type JmGenerationMode = (typeof JM_GENERATION_MODES)[number]

export const JM_GENERATION_ATTEMPT_STATUSES = [
  'submitting',
  'pending',
  'running',
  'succeeded',
  'failed',
  'uncertain',
  'cancelled',
  'stopped',
  'superseded',
] as const
export type JmGenerationAttemptStatus = (typeof JM_GENERATION_ATTEMPT_STATUSES)[number]

export const JM_GENERATION_REFERENCE_ROLES = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
] as const
export type JmGenerationReferenceRole = (typeof JM_GENERATION_REFERENCE_ROLES)[number]

export type JmGenerationReferenceLabel =
  | 'person'
  | 'voice'
  | 'tail_frame'
  | 'previous_segment'
  | 'product'
  | 'wardrobe'
  | 'first_segment_wardrobe'

export type JmGenerationReferenceRecord = {
  role: JmGenerationReferenceRole
  label: JmGenerationReferenceLabel
  platformVersionId: string
  digest: string
  mediaType: string
  segmentIndex?: number
  referenceId?: string
  referenceRevision?: number
  extractionId?: string
  holderId?: string
  sourceVersionId?: string
  cropVersion?: string
}

export type JmGenerationContinuity = {
  outfitMode: string
  outfitCustom: string
  previousOutfitMode: string | null
  previousOutfitCustom: string | null
  sameOutfit: boolean
  previousSegmentIndex: number | null
  previousVersionId: string | null
  referenceIncluded: boolean
}

export type JmGenerationArtifact = {
  platformVersionId: string
  digest: string
  mediaType: string
  byteSize: number
  width: number
  height: number
  durationMs: number | null
}

export type JmGenerationOrigin = {
  ownerNamespace: string
  actorId: string
  projectId: string
}

export type JmGenerationRecord = {
  attemptId: string
  segmentIndex: number
  position: number
  mode: JmGenerationMode
  idempotencyKey: string
  requestDigest: string
  origin: JmGenerationOrigin | null
  reservedAmount: number | null
  status: JmGenerationAttemptStatus
  baseVersionId: string | null
  profileKey: string
  configVersion: number
  modelId: string
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  durationSec: number
  prompt: string
  parameters: JmJsonObject
  references: JmGenerationReferenceRecord[]
  continuity: JmGenerationContinuity | null
  invocationId: string | null
  providerRequestId: string | null
  modelIdempotencyKey: string
  budgetRequestKey: string
  expectedVersion: number | null
  errorCode: string | null
  errorMessage: string | null
  stopRequested: boolean
  versionId: string | null
  versionNumber: number | null
  artifact: JmGenerationArtifact | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type JmGenerationState = {
  stoppedAt: string | null
  stopReason: string | null
  records: JmGenerationRecord[]
}

export function emptyGenerationState(): JmGenerationState {
  return { stoppedAt: null, stopReason: null, records: [] }
}

export function isGenerationActive(status: JmGenerationAttemptStatus): boolean {
  return status === 'submitting' || status === 'pending' || status === 'running' || status === 'uncertain'
}

export function isGenerationStoppable(status: JmGenerationAttemptStatus): boolean {
  return isGenerationActive(status)
}

const MAX_RECORDS = 200

export function appendGenerationRecord(
  state: JmGenerationState,
  record: JmGenerationRecord,
): JmGenerationState {
  const records = [...state.records, record].slice(-MAX_RECORDS)
  return { ...state, records }
}

export function replaceGenerationRecord(
  state: JmGenerationState,
  record: JmGenerationRecord,
): JmGenerationState {
  const exists = state.records.some((item) => item.attemptId === record.attemptId)
  if (!exists) return appendGenerationRecord(state, record)
  return {
    ...state,
    records: state.records.map((item) => (item.attemptId === record.attemptId ? record : item)),
  }
}

export function currentGenerationRecord(
  state: JmGenerationState,
  segmentIndex: number,
): JmGenerationRecord | null {
  const records = state.records.filter((item) => item.segmentIndex === segmentIndex)
  return records.at(-1) ?? null
}

export function activeGenerationRecord(
  state: JmGenerationState,
  segmentIndex?: number,
): JmGenerationRecord | null {
  const records = state.records.filter(
    (item) =>
      (segmentIndex === undefined || item.segmentIndex === segmentIndex) && isGenerationActive(item.status),
  )
  return records.at(-1) ?? null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validString(value: unknown): value is string {
  return typeof value === 'string'
}

function validMode(value: unknown): boolean {
  return value === 'generate' || value === 'replace'
}

function validStatus(value: unknown): boolean {
  return typeof value === 'string' && (JM_GENERATION_ATTEMPT_STATUSES as readonly string[]).includes(value)
}

function validResolution(value: unknown): boolean {
  return value === '480p' || value === '720p' || value === '1080p'
}

function validRecordIdentity(value: Record<string, unknown>): boolean {
  return (
    validString(value.attemptId) &&
    typeof value.segmentIndex === 'number' &&
    typeof value.position === 'number' &&
    validMode(value.mode) &&
    validString(value.idempotencyKey) &&
    validString(value.requestDigest)
  )
}

function validRecordModel(value: Record<string, unknown>): boolean {
  return (
    validStatus(value.status) &&
    validString(value.profileKey) &&
    typeof value.configVersion === 'number' &&
    validString(value.modelId) &&
    validResolution(value.resolution) &&
    value.aspectRatio === '9:16'
  )
}

function validRecordContent(value: Record<string, unknown>): boolean {
  return (
    typeof value.durationSec === 'number' &&
    validString(value.prompt) &&
    isObject(value.parameters) &&
    Array.isArray(value.references) &&
    validString(value.modelIdempotencyKey) &&
    validString(value.budgetRequestKey) &&
    validString(value.createdAt) &&
    validString(value.updatedAt)
  )
}

function validRecord(value: unknown): value is JmGenerationRecord {
  if (!isObject(value)) return false
  return validRecordIdentity(value) && validRecordModel(value) && validRecordContent(value)
}

function stoppedField(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`JM 生成${label}损坏`)
  return value
}

function validGenerationOrigin(value: unknown): value is JmGenerationOrigin {
  return (
    isObject(value) &&
    validString(value.ownerNamespace) &&
    validString(value.actorId) &&
    validString(value.projectId)
  )
}

function storedOrigin(originRaw: unknown): JmGenerationOrigin | null {
  if (originRaw === undefined || originRaw === null) return null
  if (!validGenerationOrigin(originRaw)) throw new Error('JM 生成记录来源损坏')
  return {
    ownerNamespace: originRaw.ownerNamespace,
    actorId: originRaw.actorId,
    projectId: originRaw.projectId,
  }
}

function storedReservedAmount(reserved: unknown): number | null {
  if (reserved === undefined || reserved === null) return null
  if (typeof reserved !== 'number' || !Number.isSafeInteger(reserved) || reserved < 0) {
    throw new Error('JM 生成预留金额损坏')
  }
  return reserved
}

function normalizeStoredRecord(record: JmGenerationRecord): JmGenerationRecord {
  const raw = record as JmGenerationRecord & { origin?: unknown; reservedAmount?: unknown }
  return {
    ...record,
    origin: storedOrigin(raw.origin),
    reservedAmount: storedReservedAmount(raw.reservedAmount),
  }
}

export function storedGenerationState(raw: unknown): JmGenerationState | null {
  if (raw === null || raw === undefined) return null
  if (!isObject(raw)) throw new Error('JM 生成状态损坏')
  const records = raw.records
  if (!Array.isArray(records) || !records.every(validRecord)) throw new Error('JM 生成记录损坏')
  return {
    stoppedAt: stoppedField(raw.stoppedAt, '停止状态'),
    stopReason: stoppedField(raw.stopReason, '停止原因'),
    records: records.map(normalizeStoredRecord),
  }
}
