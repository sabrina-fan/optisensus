import type { JmJsonObject } from './json-types.ts'

const JM_GENERATION_MODES = ['generate', 'replace'] as const
export type JmGenerationMode = (typeof JM_GENERATION_MODES)[number]

const JM_GENERATION_ATTEMPT_STATUSES = [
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

const JM_GENERATION_REFERENCE_ROLES = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
] as const
type JmGenerationReferenceRole = (typeof JM_GENERATION_REFERENCE_ROLES)[number]

type JmGenerationReferenceLabel =
  | 'person'
  | 'voice'
  | 'tail_frame'
  | 'previous_segment'
  | 'product'
  | 'location'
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

type LegacyGenerationReferences = {
  references?: JmGenerationReferenceRecord[] | null
}

export function generationReferencesOf(
  record: LegacyGenerationReferences,
): readonly JmGenerationReferenceRecord[] {
  const value = record.references
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error('JM 生成参考记录损坏')
  return value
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

type JmGenerationOrigin = {
  ownerNamespace: string
  actorId: string
  projectId: string
}

export type JmBudgetReleaseKind = 'released' | 'cancelled'

export type JmBudgetIntent =
  | {
      kind: 'platform'
      invocationId: string
      providerRequestId: string | null
      usageId: string | null
      releaseKind: JmBudgetReleaseKind
      reason: string
    }
  | { kind: 'release'; releaseKind: JmBudgetReleaseKind; reason: string }
  | {
      kind: 'review'
      reason: string
      providerRequestId: string | null
      executionId: string | null
      usageId: string | null
    }

export type JmGenerationRecord = {
  attemptId: string
  segmentIndex: number
  position: number
  mode: JmGenerationMode
  idempotencyKey: string
  requestDigest: string
  submitLeaseUntil?: number
  origin: JmGenerationOrigin | null
  reservedAmount: number | null
  status: JmGenerationAttemptStatus
  baseVersionId: string | null
  profileKey: string
  configVersion: number
  provider?: string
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
  budgetIntent: JmBudgetIntent | null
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
  versionPrompts?: Record<string, string>
  records: JmGenerationRecord[]
}

export function emptyGenerationState(): JmGenerationState {
  return { stoppedAt: null, stopReason: null, records: [] }
}

export function isGenerationActive(status: JmGenerationAttemptStatus): boolean {
  return status === 'submitting' || status === 'pending' || status === 'running' || status === 'uncertain'
}

export const ACTIVE_GENERATION_STATUSES = JM_GENERATION_ATTEMPT_STATUSES.filter(isGenerationActive)

const MAX_RECORDS = 200

export function appendGenerationRecord(
  state: JmGenerationState,
  record: JmGenerationRecord,
): JmGenerationState {
  const all = [...state.records, record]
  const records = all.slice(-MAX_RECORDS)
  // Attempts rotate independently of the clips that remain available for restoration.
  const archived = all.slice(0, -MAX_RECORDS).filter((item) => item.status === 'succeeded' && item.versionId)
  if (!archived.length) return { ...state, records }
  const versionPrompts = { ...state.versionPrompts }
  for (const item of archived) versionPrompts[item.versionId!] = item.prompt
  return { ...state, records, versionPrompts }
}

export function replaceGenerationRecord(
  state: JmGenerationState,
  record: JmGenerationRecord,
): JmGenerationState {
  if (record.status !== 'submitting' && record.submitLeaseUntil !== undefined) {
    record = { ...record }
    delete record.submitLeaseUntil
  }
  const exists = state.records.some((item) => item.attemptId === record.attemptId)
  if (!exists) return appendGenerationRecord(state, record)
  return {
    ...state,
    records: state.records.map((item) => (item.attemptId === record.attemptId ? record : item)),
  }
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
    validString(value.requestDigest) &&
    (value.submitLeaseUntil === undefined || Number.isSafeInteger(value.submitLeaseUntil))
  )
}

function validRecordModel(value: Record<string, unknown>): boolean {
  return (
    validStatus(value.status) &&
    validString(value.profileKey) &&
    typeof value.configVersion === 'number' &&
    (value.provider === undefined || validString(value.provider)) &&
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

function validReleaseKind(value: unknown): value is JmBudgetReleaseKind {
  return value === 'released' || value === 'cancelled'
}

function nullableText(value: unknown): string | null | undefined {
  if (value === null) return null
  return validString(value) ? value : undefined
}

function parsePlatformIntent(value: Record<string, unknown>): JmBudgetIntent | null {
  const providerRequestId = nullableText(value.providerRequestId)
  const usageId = nullableText(value.usageId)
  if (
    !validString(value.invocationId) ||
    !validString(value.reason) ||
    !validReleaseKind(value.releaseKind) ||
    providerRequestId === undefined ||
    usageId === undefined
  ) {
    return null
  }
  return {
    kind: 'platform',
    invocationId: value.invocationId,
    providerRequestId,
    usageId,
    releaseKind: value.releaseKind,
    reason: value.reason,
  }
}

function parseReviewIntent(value: Record<string, unknown>): JmBudgetIntent | null {
  const providerRequestId = nullableText(value.providerRequestId)
  const executionId = nullableText(value.executionId)
  const usageId = nullableText(value.usageId)
  if (
    !validString(value.reason) ||
    providerRequestId === undefined ||
    executionId === undefined ||
    usageId === undefined
  ) {
    return null
  }
  return {
    kind: 'review',
    reason: value.reason,
    providerRequestId,
    executionId,
    usageId,
  }
}

function parseReleaseIntent(value: Record<string, unknown>): JmBudgetIntent | null {
  if (!validReleaseKind(value.releaseKind) || !validString(value.reason)) return null
  return { kind: 'release', releaseKind: value.releaseKind, reason: value.reason }
}

function parseIntentByKind(raw: Record<string, unknown>): JmBudgetIntent | null {
  if (raw.kind === 'platform') return parsePlatformIntent(raw)
  if (raw.kind === 'review') return parseReviewIntent(raw)
  if (raw.kind === 'release') return parseReleaseIntent(raw)
  return null
}

function storedBudgetIntent(raw: unknown): JmBudgetIntent | null {
  if (raw === undefined || raw === null) return null
  if (!isObject(raw)) throw new Error('JM 生成账务意图损坏')
  const intent = parseIntentByKind(raw)
  if (intent !== null) return intent
  throw new Error('JM 生成账务意图损坏')
}

function normalizeStoredRecord(record: JmGenerationRecord): JmGenerationRecord {
  const raw = record as JmGenerationRecord & {
    origin?: unknown
    reservedAmount?: unknown
    budgetIntent?: unknown
  }
  return {
    ...record,
    origin: storedOrigin(raw.origin),
    reservedAmount: storedReservedAmount(raw.reservedAmount),
    budgetIntent: storedBudgetIntent(raw.budgetIntent),
  }
}

function normalizeLegacyRecord(raw: unknown): unknown {
  if (!isObject(raw)) return raw
  if (raw.references !== undefined && raw.references !== null) return raw
  return { ...raw, references: [] }
}

export function storedGenerationState(raw: unknown): JmGenerationState | null {
  if (raw === null || raw === undefined) return null
  if (!isObject(raw)) throw new Error('JM 生成状态损坏')
  const prompts = raw.versionPrompts
  if (prompts !== undefined && (!isObject(prompts) || !Object.values(prompts).every(validString))) {
    throw new Error('JM 版本提示记录损坏')
  }
  const records = raw.records
  if (!Array.isArray(records)) throw new Error('JM 生成记录损坏')
  const normalized = records.map(normalizeLegacyRecord)
  if (!normalized.every(validRecord)) throw new Error('JM 生成记录损坏')
  return {
    stoppedAt: stoppedField(raw.stoppedAt, '停止状态'),
    stopReason: stoppedField(raw.stopReason, '停止原因'),
    ...(prompts === undefined ? {} : { versionPrompts: prompts as Record<string, string> }),
    records: normalized.map(normalizeStoredRecord),
  }
}
