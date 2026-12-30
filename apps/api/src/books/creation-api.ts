import { BookError } from './errors.ts'
import { normalizeCreationRequest } from './creation-request.ts'
import type { PairingChoice, PairingFile, PairingResult } from './batch-pairing.ts'
import type { CreationRequest } from './creation-types.ts'

const CONFIRM_KEYS = ['confirmationId', 'billingDigest', 'confirmed'] as const
const DIGEST_PATTERN = /^[0-9a-f]{64}$/u
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u
const BATCH_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u
const BATCH_KEYS = ['batchId', 'items', 'enroll', 'concurrency'] as const
const RETRY_KEYS = ['items'] as const
const ITEM_KEYS = [
  'draftId',
  'mode',
  'brief',
  'styleIds',
  'sourceExportId',
  'profileKey',
  'footageProjectId',
  'soundProfile',
  'soundOnline',
] as const
const MAX_BATCH_ITEMS = 30
const PAIR_KEYS = ['audios', 'scripts', 'inserts', 'choices'] as const
const PAIR_FILE_KEYS = ['id', 'name', 'byteSize'] as const
const PAIR_CHOICE_KEYS = ['audioId', 'scriptId', 'insertId'] as const
const PAIR_NAME_MAX = 255
const PAIR_FILE_LIMIT = 200

export type CreationConfirmBody = {
  confirmationId: string
  billingDigest: string
}

type CreationBatchItem = {
  draftId: string
  request: CreationRequest
}

export type CreationBatchBody = {
  batchId: string
  concurrency?: number
  items: CreationBatchItem[]
  enroll: boolean
}

export type CreationBatchRetryBody = {
  items?: number[]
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

function parseConcurrency(concurrency: unknown): Pick<CreationBatchBody, 'concurrency'> {
  if (concurrency === undefined) return {}
  if (typeof concurrency !== 'number' || !Number.isSafeInteger(concurrency) || concurrency < 1)
    throw new BookError('INVALID_BOOK_INPUT', '同时制作数量须为正整数。')
  return { concurrency }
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
  if (raw.enroll !== undefined && typeof raw.enroll !== 'boolean') throw invalidInput()
  const items = raw.items.map((item, index) => parseBatchItem(item, raw.batchId as string, index))
  return {
    batchId: raw.batchId,
    items,
    ...parseConcurrency(raw.concurrency),
    enroll: raw.enroll ?? true,
  }
}

function parseRetryItems(raw: unknown): number[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_BATCH_ITEMS) throw invalidInput()
  const indexes = raw.map((entry) => {
    if (typeof entry !== 'number' || !Number.isInteger(entry) || entry < 1 || entry > MAX_BATCH_ITEMS) {
      throw invalidInput()
    }
    return entry
  })
  if (new Set(indexes).size !== indexes.length) throw invalidInput()
  return indexes
}

export function parseCreationBatchRetryBody(raw: unknown): CreationBatchRetryBody {
  if (raw === undefined || raw === null) return {}
  if (!isRecord(raw)) throw invalidInput()
  assertKeys(raw, RETRY_KEYS)
  const items = parseRetryItems(raw.items)
  return items === undefined ? {} : { items }
}

export type CreationPairBody = {
  audios: PairingFile[]
  scripts: PairingFile[]
  inserts: PairingFile[]
  choices: PairingChoice[]
}

function hasControlChar(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function parsePairingId(raw: unknown): string {
  if (typeof raw !== 'string' || !ID_PATTERN.test(raw)) throw invalidInput()
  return raw
}

function parsePairingName(raw: unknown): string {
  if (typeof raw !== 'string') throw invalidInput()
  if (raw.length < 1 || raw.length > PAIR_NAME_MAX) throw invalidInput()
  if (hasControlChar(raw)) throw invalidInput()
  return raw
}

function parsePairingByteSize(raw: unknown): number | undefined {
  if (raw === undefined) return undefined
  const valid = typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 && raw <= 1_000_000_000_000
  if (!valid) throw invalidInput()
  return raw
}

function parsePairingFile(raw: unknown): PairingFile {
  if (!isRecord(raw)) throw invalidInput()
  assertKeys(raw, PAIR_FILE_KEYS)
  const id = parsePairingId(raw.id)
  const name = parsePairingName(raw.name)
  const byteSize = parsePairingByteSize(raw.byteSize)
  return byteSize === undefined ? { id, name } : { id, name, byteSize }
}

function parsePairingFiles(raw: unknown, required: boolean): PairingFile[] {
  if (raw === undefined && !required) return []
  if (!Array.isArray(raw) || raw.length > PAIR_FILE_LIMIT) throw invalidInput()
  if (required && raw.length < 1) throw invalidInput()
  return raw.map(parsePairingFile)
}

function parsePairChoice(raw: unknown): PairingChoice {
  if (!isRecord(raw)) throw invalidInput()
  assertKeys(raw, PAIR_CHOICE_KEYS)
  if (typeof raw.audioId !== 'string' || !ID_PATTERN.test(raw.audioId)) throw invalidInput()
  const choice: PairingChoice = { audioId: raw.audioId }
  for (const key of ['scriptId', 'insertId'] as const) {
    const value = raw[key]
    if (value === undefined) continue
    if (value === null) {
      choice[key] = null
      continue
    }
    if (typeof value !== 'string' || !ID_PATTERN.test(value)) throw invalidInput()
    choice[key] = value
  }
  return choice
}

function parsePairChoices(raw: unknown): PairingChoice[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > PAIR_FILE_LIMIT) throw invalidInput()
  const choices = raw.map(parsePairChoice)
  if (new Set(choices.map((choice) => choice.audioId)).size !== choices.length) throw invalidInput()
  return choices
}

function assertChoiceTargetsExist(body: CreationPairBody): void {
  const inAudios = new Set(body.audios.map((file) => file.id))
  const inScripts = new Set(body.scripts.map((file) => file.id))
  const inInserts = new Set(body.inserts.map((file) => file.id))
  for (const choice of body.choices) {
    if (!inAudios.has(choice.audioId)) throw invalidInput()
    if (typeof choice.scriptId === 'string' && !inScripts.has(choice.scriptId)) throw invalidInput()
    if (typeof choice.insertId === 'string' && !inInserts.has(choice.insertId)) throw invalidInput()
  }
}

export function parseCreationPairBody(raw: unknown): CreationPairBody {
  if (!isRecord(raw)) throw invalidInput()
  assertKeys(raw, PAIR_KEYS)
  const body: CreationPairBody = {
    audios: parsePairingFiles(raw.audios, true),
    scripts: parsePairingFiles(raw.scripts, false),
    inserts: parsePairingFiles(raw.inserts, false),
    choices: parsePairChoices(raw.choices),
  }
  assertChoiceTargetsExist(body)
  return body
}

function admittedSideIds(result: PairingResult, kind: 'script' | 'insert'): Set<string> {
  const ids = new Set(result.unused[kind === 'script' ? 'scripts' : 'inserts'].map((file) => file.id))
  for (const row of result.rows) {
    const side = kind === 'script' ? row.script : row.insert
    if (side.fileId !== null) ids.add(side.fileId)
  }
  return ids
}

export function assertCreationPairTargets(body: CreationPairBody, result: PairingResult): void {
  const audioIds = new Set(result.rows.map((row) => row.audioId))
  const scriptIds = admittedSideIds(result, 'script')
  const insertIds = admittedSideIds(result, 'insert')
  for (const choice of body.choices) {
    if (!audioIds.has(choice.audioId)) throw invalidInput()
    if (typeof choice.scriptId === 'string' && !scriptIds.has(choice.scriptId)) throw invalidInput()
    if (typeof choice.insertId === 'string' && !insertIds.has(choice.insertId)) throw invalidInput()
  }
}
