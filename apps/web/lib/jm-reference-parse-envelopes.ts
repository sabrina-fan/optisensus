import { asRecord, type JsonRecord } from './identity-client.ts'
import { isNonEmptyText, isPositiveInt } from './narration-parse-primitives.ts'
import {
  parseBooleanFields,
  parseIndexListFields,
  parseNonEmptyTextFields,
  parsePositiveIntFields,
  parseReferenceRole,
} from './jm-reference-parse-primitives.ts'
import { parseReferenceMap, parseReferenceView } from './jm-reference-parse-media.ts'
import { parseFirstSegmentWardrobe } from './jm-reference-parse-wardrobe.ts'
import { parseAppearanceCopies } from './jm-reference-parse-appearance.ts'
import type {
  ReferenceMutationResult,
  ReferenceReconfirmResult,
  ReferenceState,
  ReferenceUploadGrant,
  ReferenceUploadTicket,
} from './jm-reference-types.ts'

const MUTATION_BOOL_FIELDS = ['changed', 'replaced'] as const
const MUTATION_INDEX_FIELDS = [
  'stale_segment_indexes',
  'blocked_segment_indexes',
  'unchanged_segment_indexes',
] as const
const UPLOAD_TEXT_FIELDS = [
  ['uploadId', 128],
  ['status', 64],
  ['fileName', 255],
  ['contentType', 128],
  ['expiresAt', 64],
  ['graceUntil', 64],
] as const
const UPLOAD_INT_FIELDS = ['byteSize', 'partSizeBytes', 'partCount'] as const

function parseStateHeader(
  body: JsonRecord,
): { taskId: string; taskVersion: number; appearanceCopies: unknown[] } | undefined {
  const taskId = body.task_id
  const taskVersion = body.task_version
  const appearanceCopies = body.appearance_copies
  if (
    body.status !== 'ok' ||
    !isNonEmptyText(taskId, 128) ||
    !isPositiveInt(taskVersion) ||
    !Array.isArray(appearanceCopies)
  ) {
    return undefined
  }
  return { taskId, taskVersion, appearanceCopies }
}

function parseStateCore(body: JsonRecord): ReferenceState | undefined {
  const header = parseStateHeader(body)
  if (!header || (body.locked !== undefined && typeof body.locked !== 'boolean')) return undefined
  const references = parseReferenceMap(body.references)
  const firstSegmentWardrobe = parseFirstSegmentWardrobe(body.first_segment_wardrobe)
  const pending = parseIndexListFields(body, ['pending_reconfirm_segment_indexes'] as const)
  if (!references || !firstSegmentWardrobe || !pending) return undefined
  const appearanceCopies = parseAppearanceCopies(header.appearanceCopies)
  if (!appearanceCopies) return undefined
  return {
    taskId: header.taskId,
    taskVersion: header.taskVersion,
    locked: body.locked === true,
    references,
    firstSegmentWardrobe,
    pendingReconfirmSegmentIndexes: pending.pending_reconfirm_segment_indexes,
    appearanceCopies,
  }
}

export function parseReferenceStateEnvelope(payload: unknown): ReferenceState | undefined {
  const body = asRecord(payload)
  if (!body) return undefined
  return parseStateCore(body)
}

function parseMutationHeader(
  body: JsonRecord,
): { changed: boolean; replaced: boolean; taskVersion: number } | undefined {
  const bools = parseBooleanFields(body, MUTATION_BOOL_FIELDS)
  const taskVersion = body.task_version
  if (body.status !== 'ok' || !bools || !isPositiveInt(taskVersion)) return undefined
  return { changed: bools.changed, replaced: bools.replaced, taskVersion }
}

export function parseReferenceMutationEnvelope(payload: unknown): ReferenceMutationResult | undefined {
  const body = asRecord(payload)
  if (!body) return undefined
  const header = parseMutationHeader(body)
  if (!header) return undefined
  const indexes = parseIndexListFields(body, MUTATION_INDEX_FIELDS)
  const reference = parseReferenceView(body.reference)
  const state = parseStateCore(body)
  if (!indexes || !reference || !state) return undefined
  return {
    changed: header.changed,
    replaced: header.replaced,
    taskVersion: header.taskVersion,
    staleSegmentIndexes: indexes.stale_segment_indexes,
    blockedSegmentIndexes: indexes.blocked_segment_indexes,
    unchangedSegmentIndexes: indexes.unchanged_segment_indexes,
    reference,
    state,
  }
}

export function parseReferenceReconfirmEnvelope(payload: unknown): ReferenceReconfirmResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const bools = parseBooleanFields(body, ['changed'] as const)
  const taskVersion = body.task_version
  const indexes = parseIndexListFields(body, [
    'confirmed_segment_indexes',
    'unchanged_segment_indexes',
  ] as const)
  const state = parseStateCore(body)
  if (!bools || !isPositiveInt(taskVersion) || !indexes || !state) return undefined
  return {
    changed: bools.changed,
    taskVersion,
    confirmedSegmentIndexes: indexes.confirmed_segment_indexes,
    unchangedSegmentIndexes: indexes.unchanged_segment_indexes,
    state,
  }
}

function parseUploadGrant(value: unknown): ReferenceUploadGrant | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const text = parseNonEmptyTextFields(record, [
    ['url', 2048],
    ['method', 16],
    ['expiresAt', 64],
  ] as const)
  if (!text) return undefined
  return { url: text.url, method: text.method, expiresAt: text.expiresAt }
}

function parseUploadedParts(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) return undefined
  const parts: Record<string, unknown>[] = []
  for (const entry of value) {
    const record = asRecord(entry)
    if (!record) return undefined
    parts.push({ ...record })
  }
  return parts
}

function parseUploadHeader(upload: JsonRecord) {
  const role = parseReferenceRole(upload.role)
  const text = parseNonEmptyTextFields(upload, UPLOAD_TEXT_FIELDS)
  const ints = parsePositiveIntFields(upload, UPLOAD_INT_FIELDS)
  if (!role || !text || !ints) return undefined
  return { role, text, ints }
}

function parseUploadGrantField(value: unknown): ReferenceUploadGrant | null | undefined {
  if (value === undefined || value === null) return null
  return parseUploadGrant(value)
}

export function parseReferenceUploadEnvelope(payload: unknown): ReferenceUploadTicket | undefined {
  const body = asRecord(payload)
  const upload = body?.status === 'ok' ? asRecord(body.upload) : undefined
  if (!upload) return undefined
  const header = parseUploadHeader(upload)
  if (!header) return undefined
  const uploadedParts = parseUploadedParts(upload.uploadedParts)
  const uploadGrant = parseUploadGrantField(upload.uploadGrant)
  if (!uploadedParts || uploadGrant === undefined) return undefined
  const base: ReferenceUploadTicket = {
    role: header.role,
    uploadId: header.text.uploadId,
    status: header.text.status,
    fileName: header.text.fileName,
    contentType: header.text.contentType,
    byteSize: header.ints.byteSize,
    partSizeBytes: header.ints.partSizeBytes,
    partCount: header.ints.partCount,
    uploadedParts,
    expiresAt: header.text.expiresAt,
    graceUntil: header.text.graceUntil,
  }
  return uploadGrant === null ? base : { ...base, uploadGrant }
}
