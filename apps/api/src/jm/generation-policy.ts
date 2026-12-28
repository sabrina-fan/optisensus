import { isIdentifier } from '../access-policy.js'
import { checkAllowed, failure, hasControlCharacter, recordOf, type JmParsed } from './values.js'

const MAX_SAFE = Number.MAX_SAFE_INTEGER
const MAX_STOP_REASON_LENGTH = 256

function validPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_SAFE
}

function optionalExpectedVersion(value: unknown): JmParsed<number | undefined> {
  if (value === undefined) return { ok: true, value: undefined }
  if (!validPositiveInteger(value)) return failure()
  return { ok: true, value }
}

export type GenerationSubmitBodyInput = {
  expectedPriceVersion?: string
  segmentIndex: number
  expectedVersion?: number
  idempotencyKey: string
}

export function parseGenerationSubmitBody(body: unknown): JmParsed<GenerationSubmitBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, [
    'segmentIndex',
    'expectedVersion',
    'idempotencyKey',
    'expectedPriceVersion',
  ])
  if (!shape.ok) return failure(shape.tampered)
  const price = record.expectedPriceVersion
  if (!validPriceVersion(price)) return failure()
  if (!validPositiveInteger(record.segmentIndex)) return failure()
  if (!isIdentifier(record.idempotencyKey)) return failure()
  const expectedVersion = optionalExpectedVersion(record.expectedVersion)
  if (!expectedVersion.ok) return expectedVersion
  return {
    ok: true,
    value: {
      ...(price !== undefined && { expectedPriceVersion: price }),
      segmentIndex: record.segmentIndex,
      idempotencyKey: record.idempotencyKey,
      ...(expectedVersion.value === undefined ? {} : { expectedVersion: expectedVersion.value }),
    },
  }
}

export type RemakePreviewQueryInput = {
  segmentIndex: number
}

export function parseRemakePreviewQuery(query: unknown): JmParsed<RemakePreviewQueryInput> {
  const record = recordOf(query)
  if (!record) return failure()
  const shape = checkAllowed(record, ['segmentIndex'])
  if (!shape.ok) return failure(shape.tampered)
  const raw = record.segmentIndex
  if (typeof raw !== 'string' || !/^[1-9]\d*$/u.test(raw)) return failure()
  const value = Number(raw)
  if (!validPositiveInteger(value)) return failure()
  return { ok: true, value: { segmentIndex: value } }
}

const REMAKE_PREVIEW_SIGNATURE_PATTERN = /^[a-f0-9]{64}$/u

export type GenerationRemakeBodyInput = GenerationSubmitBodyInput & {
  previewSignature: string
}

export function parseGenerationRemakeBody(body: unknown): JmParsed<GenerationRemakeBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, [
    'segmentIndex',
    'expectedVersion',
    'idempotencyKey',
    'previewSignature',
  ])
  if (!shape.ok) return failure(shape.tampered)
  if (!validPositiveInteger(record.segmentIndex)) return failure()
  if (!isIdentifier(record.idempotencyKey)) return failure()
  if (
    typeof record.previewSignature !== 'string' ||
    !REMAKE_PREVIEW_SIGNATURE_PATTERN.test(record.previewSignature)
  ) {
    return failure()
  }
  const expectedVersion = optionalExpectedVersion(record.expectedVersion)
  if (!expectedVersion.ok) return expectedVersion
  return {
    ok: true,
    value: {
      segmentIndex: record.segmentIndex,
      idempotencyKey: record.idempotencyKey,
      previewSignature: record.previewSignature,
      ...(expectedVersion.value === undefined ? {} : { expectedVersion: expectedVersion.value }),
    },
  }
}

export type GenerationRefreshBodyInput = {
  attemptId?: string
  expectedVersion?: number
}

export function parseGenerationRefreshBody(body: unknown): JmParsed<GenerationRefreshBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['attemptId', 'expectedVersion'])
  if (!shape.ok) return failure(shape.tampered)
  if (record.attemptId !== undefined && !isIdentifier(record.attemptId)) return failure()
  const expectedVersion = optionalExpectedVersion(record.expectedVersion)
  if (!expectedVersion.ok) return expectedVersion
  return {
    ok: true,
    value: {
      ...(record.attemptId === undefined ? {} : { attemptId: record.attemptId }),
      ...(expectedVersion.value === undefined ? {} : { expectedVersion: expectedVersion.value }),
    },
  }
}

export type GenerationStopBodyInput = {
  reason?: string
  expectedVersion?: number
}

function parseStopReason(value: unknown): JmParsed<string | undefined> {
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'string' || hasControlCharacter(value)) return failure()
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_STOP_REASON_LENGTH) return failure()
  return { ok: true, value: trimmed }
}

export function parseGenerationStopBody(body: unknown): JmParsed<GenerationStopBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['reason', 'expectedVersion'])
  if (!shape.ok) return failure(shape.tampered)
  const reason = parseStopReason(record.reason)
  if (!reason.ok) return reason
  const expectedVersion = optionalExpectedVersion(record.expectedVersion)
  if (!expectedVersion.ok) return expectedVersion
  return {
    ok: true,
    value: {
      ...(reason.value === undefined ? {} : { reason: reason.value }),
      ...(expectedVersion.value === undefined ? {} : { expectedVersion: expectedVersion.value }),
    },
  }
}
function validPriceVersion(v: unknown): v is string | undefined {
  return v === undefined || (typeof v === 'string' && !!v.trim() && v.length <= 128)
}
