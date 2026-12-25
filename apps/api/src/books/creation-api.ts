import { BookError } from './errors.ts'
import { normalizeCreationRequest } from './creation-request.ts'
import type { CreationRequest } from './creation-types.ts'

const CONFIRM_KEYS = ['confirmationId', 'billingDigest', 'confirmed'] as const
const DIGEST_PATTERN = /^[0-9a-f]{64}$/u
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u
const BATCH_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u
const BATCH_KEYS = ['batchId', 'items'] as const
const ITEM_KEYS = ['draftId', 'mode', 'brief', 'styleIds', 'sourceExportId', 'profileKey'] as const
const MAX_BATCH_ITEMS = 30

export type CreationConfirmBody = {
  confirmationId: string
  billingDigest: string
}

export type CreationBatchItem = {
  draftId: string
  request: CreationRequest
}

export type CreationBatchBody = {
  batchId: string
  items: CreationBatchItem[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalidInput(): BookError {
  return new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
}

function confirmationRequired(): BookError {
  return new BookError('BOOK_CREATION_CONFIRMATION_REQUIRED', '自由创作需要先确认模型与计费条件。')
}

function confirmationInvalid(): BookError {
  return new BookError('BOOK_CREATION_CONFIRMATION_INVALID', '自由创作确认已失效，请重新确认模型与计费条件。')
}

function assertKeys(record: Record<string, unknown>, allowed: readonly string[]): void {
  if (Object.keys(record).some((key) => !allowed.includes(key))) throw invalidInput()
}

export function parseCreationConfirmBody(raw: unknown): CreationConfirmBody {
  if (!isRecord(raw)) throw confirmationRequired()
  assertKeys(raw, CONFIRM_KEYS)
  if (raw.confirmed !== true) throw confirmationRequired()
  if (raw.confirmationId === undefined || raw.confirmationId === null) throw confirmationRequired()
  if (typeof raw.confirmationId !== 'string' || !ID_PATTERN.test(raw.confirmationId)) {
    throw confirmationInvalid()
  }
  if (typeof raw.billingDigest !== 'string' || !DIGEST_PATTERN.test(raw.billingDigest)) {
    throw confirmationInvalid()
  }
  return { confirmationId: raw.confirmationId, billingDigest: raw.billingDigest }
}

function parseBatchItem(raw: unknown, batchId: string, index: number): CreationBatchItem {
  if (!isRecord(raw)) throw invalidInput()
  assertKeys(raw, ITEM_KEYS)
  if (typeof raw.draftId !== 'string' || raw.draftId.length < 1 || raw.draftId.length > 64) {
    throw invalidInput()
  }
  const requestRaw: Record<string, unknown> = {}
  for (const key of ITEM_KEYS) {
    if (key !== 'draftId' && raw[key] !== undefined) requestRaw[key] = raw[key]
  }
  const request = normalizeCreationRequest({
    ...requestRaw,
    batchId,
    batchIndex: index + 1,
  })
  return { draftId: raw.draftId, request }
}

export function parseCreationBatchBody(raw: unknown): CreationBatchBody {
  if (!isRecord(raw)) throw invalidInput()
  assertKeys(raw, BATCH_KEYS)
  if (typeof raw.batchId !== 'string' || !BATCH_ID_PATTERN.test(raw.batchId)) {
    throw invalidInput()
  }
  if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > MAX_BATCH_ITEMS) {
    throw invalidInput()
  }
  const items = raw.items.map((item, index) => parseBatchItem(item, raw.batchId as string, index))
  return { batchId: raw.batchId, items }
}
