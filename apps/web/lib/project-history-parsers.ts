import type {
  ProjectHistoryAccess,
  ProjectHistoryDetail,
  ProjectHistoryDigestVerification,
  ProjectHistoryEntry,
  ProjectHistoryList,
  ProjectHistoryPurgeOutcomeView,
  ProjectHistoryPurgeResponse,
  ProjectHistoryRecycleOutcome,
  ProjectHistoryReference,
  ProjectHistoryReferenceOutcome,
  ProjectHistoryRestoreOutcome,
} from './project-history-types.ts'
import { completeFields, isRecord, oneOf, parseArray } from './edit-approval-parser-primitives.ts'

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function optionalText(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null
  return text(value)
}

function flag(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function integer(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined
}

function nonNegative(value: unknown): number | undefined {
  const parsed = integer(value)
  return parsed !== undefined && parsed >= 0 ? parsed : undefined
}

function positive(value: unknown): number | undefined {
  const parsed = integer(value)
  return parsed !== undefined && parsed >= 1 ? parsed : undefined
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function nullablePositive(value: unknown): number | null | undefined {
  return value === null ? null : positive(value)
}

function nullableOptionalNonNegative(value: unknown): number | null | undefined {
  if (value === undefined) return undefined
  return value === null ? null : nonNegative(value)
}

function queryText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

const SHA_PATTERN = /^[0-9a-f]{64}$/u

function parseEntry(value: unknown): ProjectHistoryEntry | undefined {
  if (!isRecord(value)) return undefined
  const fields = completeFields({
    historyId: text(value.historyId),
    versionNo: positive(value.versionNo),
    title: text(value.title),
    styleName: text(value.styleName),
    category: text(value.category),
    fileName: text(value.fileName),
    outputSha256: text(value.outputSha256),
    outputBytes: nonNegative(value.outputBytes),
    width: positive(value.width),
    height: positive(value.height),
    fps: positive(value.fps),
    frames: positive(value.frames),
    durationSeconds: finite(value.durationSeconds),
    sourceEditId: text(value.sourceEditId),
    sourceFlowVersion: positive(value.sourceFlowVersion),
    sourceApprovalId: optionalText(value.sourceApprovalId),
    renderId: text(value.renderId),
    deleted: flag(value.deleted),
    deletedAt: optionalText(value.deletedAt),
    expiresAt: optionalText(value.expiresAt),
    expired: flag(value.expired),
    restorable: flag(value.restorable),
    purged: flag(value.purged),
    purgedAt: optionalText(value.purgedAt),
    activeReferenceCount: nonNegative(value.activeReferenceCount),
    createdAt: text(value.createdAt),
    updatedAt: text(value.updatedAt),
  })
  if (!fields || !SHA_PATTERN.test(fields.outputSha256) || fields.durationSeconds < 0) {
    return undefined
  }
  return fields
}

function parseReference(value: unknown): ProjectHistoryReference | undefined {
  if (!isRecord(value)) return undefined
  const fields = completeFields({
    referenceId: text(value.referenceId),
    historyId: text(value.historyId),
    holderId: text(value.holderId),
    state: oneOf(value.state, ['active', 'released'] as const),
    createdByUserId: text(value.createdByUserId),
    createdAt: text(value.createdAt),
    releasedByUserId: optionalText(value.releasedByUserId),
    releasedAt: optionalText(value.releasedAt),
  })
  return fields
}

function parseDetail(value: unknown): ProjectHistoryDetail | undefined {
  if (!isRecord(value)) return undefined
  const entry = parseEntry(value)
  const references = parseArray(value.references, parseReference)
  if (!entry || !references) return undefined
  return { ...entry, references }
}

function parseDigestVerification(value: unknown): ProjectHistoryDigestVerification | null | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  return completeFields({
    originalSha256: text(value.originalSha256),
    verifiedSha256: text(value.verifiedSha256),
    originalBytes: nonNegative(value.originalBytes),
    verifiedBytes: nonNegative(value.verifiedBytes),
    matched: flag(value.matched),
  })
}

export function parseProjectHistoryListPayload(payload: unknown): ProjectHistoryList | undefined {
  if (!isRecord(payload) || payload.status !== 'ok' || !isRecord(payload.history)) return undefined
  const raw = payload.history
  const fields = completeFields({
    retentionDays: positive(raw.retentionDays),
    deleted: flag(raw.deleted),
    query: queryText(raw.query),
    version: nullablePositive(raw.version),
    total: nonNegative(raw.total),
    offset: nonNegative(raw.offset),
    nextOffset: nullableOptionalNonNegative(raw.nextOffset),
    entries: parseArray(raw.entries, parseEntry),
  })
  if (!fields) return undefined
  return fields
}

export function parseProjectHistoryDetailPayload(payload: unknown): ProjectHistoryDetail | undefined {
  if (!isRecord(payload) || payload.status !== 'ok') return undefined
  return parseDetail(payload.history)
}

function parseAccess(value: unknown): ProjectHistoryAccess | undefined {
  if (!isRecord(value)) return undefined
  const fields = completeFields({
    grantId: text(value.grantId),
    historyId: text(value.historyId),
    versionNo: positive(value.versionNo),
    purpose: oneOf(value.purpose, ['preview', 'download'] as const),
    url: text(value.url),
    apiPath: text(value.apiPath),
    method: text(value.method),
    expiresAt: text(value.expiresAt),
    expiresInSeconds: positive(value.expiresInSeconds),
    fileName: text(value.fileName),
    outputSha256: text(value.outputSha256),
    outputBytes: nonNegative(value.outputBytes),
    revokedAt: optionalText(value.revokedAt),
  })
  return fields
}

export function parseProjectHistoryAccessPayload(payload: unknown): ProjectHistoryAccess | undefined {
  if (!isRecord(payload) || payload.status !== 'ok') return undefined
  return parseAccess(payload.access)
}

export function parseProjectHistoryRecyclePayload(
  payload: unknown,
): ProjectHistoryRecycleOutcome | undefined {
  if (!isRecord(payload) || payload.status !== 'ok' || !isRecord(payload.recycle)) return undefined
  const history = parseDetail(payload.history)
  const recycle = payload.recycle
  const historyId = text(recycle.historyId)
  const deletedAt = text(recycle.deletedAt)
  const expiresAt = text(recycle.expiresAt)
  if (!history || !historyId || !deletedAt || !expiresAt) return undefined
  return { history, recycle: { historyId, deletedAt, expiresAt } }
}

export function parseProjectHistoryRestorePayload(
  payload: unknown,
): ProjectHistoryRestoreOutcome | undefined {
  if (!isRecord(payload) || payload.status !== 'ok') return undefined
  const restored = flag(payload.restored)
  const digestVerification = parseDigestVerification(payload.digestVerification)
  const history = parseDetail(payload.history)
  if (restored === undefined || digestVerification === undefined || !history) return undefined
  return { restored, digestVerification, history }
}

function parseProjectHistoryReferencePayload(value: unknown): ProjectHistoryReferenceOutcome | undefined {
  if (!isRecord(value)) return undefined
  const created = flag(value.created)
  const reference = parseReference(value.reference)
  const activeReferenceCount = nonNegative(value.activeReferenceCount)
  if (created === undefined || !reference || activeReferenceCount === undefined) return undefined
  return { created, reference, activeReferenceCount }
}

export function parseProjectHistoryReferenceResponse(
  payload: unknown,
): ProjectHistoryReferenceOutcome | undefined {
  if (!isRecord(payload) || payload.status !== 'ok') return undefined
  return parseProjectHistoryReferencePayload(payload)
}

function parsePurgeOutcome(value: unknown): ProjectHistoryPurgeOutcomeView | undefined {
  if (!isRecord(value)) return undefined
  return completeFields({
    historyId: text(value.historyId),
    versionNo: positive(value.versionNo),
    title: text(value.title),
    outcome: oneOf(value.outcome, ['purged', 'protected', 'failed'] as const),
    activeReferenceCount: nonNegative(value.activeReferenceCount),
    holdId: optionalText(value.holdId),
    reason: optionalText(value.reason),
  })
}

export function parseProjectHistoryPurgePayload(payload: unknown): ProjectHistoryPurgeResponse | undefined {
  if (!isRecord(payload) || payload.status !== 'ok') return undefined
  const fields = completeFields({
    now: text(payload.now),
    retentionDays: positive(payload.retentionDays),
    examined: nonNegative(payload.examined),
    purged: parseArray(payload.purged, parsePurgeOutcome),
    protectedEntries: parseArray(payload.protected, parsePurgeOutcome),
    failed: parseArray(payload.failed, parsePurgeOutcome),
    outcomes: parseArray(payload.outcomes, parsePurgeOutcome),
  })
  if (!fields) return undefined
  return {
    now: fields.now,
    retentionDays: fields.retentionDays,
    examined: fields.examined,
    purged: fields.purged,
    protected: fields.protectedEntries,
    failed: fields.failed,
    outcomes: fields.outcomes,
  }
}
