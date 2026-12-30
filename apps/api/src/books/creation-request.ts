import { BookError } from './errors.ts'
import { validateCreationBrief } from './creation-free.ts'
import { CREATION_MODES, MAX_CREATION_STYLES } from './creation-styles.ts'
import type { CreationMode, CreationRequest } from './creation-types.ts'

const ALLOWED_KEYS = [
  'mode',
  'footageProjectId',
  'soundProfile',
  'soundOnline',
  'brief',
  'styleIds',
  'sourceExportId',
  'profileKey',
  'batchId',
  'batchIndex',
] as const
const KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u
const BATCH_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u
const MODE_IDS = new Set<string>(CREATION_MODES.map((mode) => mode.id))

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalidInput(): BookError {
  return new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
}

function parseMode(record: Record<string, unknown>): CreationMode {
  if (typeof record.mode !== 'string' || !MODE_IDS.has(record.mode)) {
    throw new BookError('BOOK_CREATION_MODE_INVALID', '请选择图书创作模式。')
  }
  return record.mode as CreationMode
}

function parseStyleIds(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_CREATION_STYLES) {
    throw new BookError('BOOK_CREATION_STYLE_INVALID', '请从可用风格中选择 1 至 30 个不同风格。')
  }
  const valid = raw.every((entry) => typeof entry === 'string' && entry.length > 0 && entry.length <= 64)
  if (!valid || new Set(raw).size !== raw.length) {
    throw new BookError('BOOK_CREATION_STYLE_INVALID', '请从可用风格中选择 1 至 30 个不同风格。')
  }
  return [...(raw as string[])]
}

function parseKey(raw: unknown, code: 'BOOK_CREATION_SOURCE_INVALID' | 'INVALID_BOOK_INPUT'): string {
  if (typeof raw !== 'string' || !KEY_PATTERN.test(raw)) {
    if (code === 'BOOK_CREATION_SOURCE_INVALID') {
      throw new BookError(code, '请选择本书的历史成片。')
    }
    throw invalidInput()
  }
  return raw
}

function parseBatch(record: Record<string, unknown>): { batchId?: string; batchIndex?: number } {
  const hasId = record.batchId !== undefined
  const hasIndex = record.batchIndex !== undefined
  if (hasId !== hasIndex) throw invalidInput()
  if (!hasId) return {}
  if (typeof record.batchId !== 'string' || !BATCH_ID_PATTERN.test(record.batchId)) {
    throw invalidInput()
  }
  const index = record.batchIndex
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 1 || index > 999) {
    throw invalidInput()
  }
  return { batchId: record.batchId, batchIndex: index }
}

const MODE_FORBIDDEN_KEYS: Record<CreationMode, readonly string[]> = {
  smart: ['brief', 'styleIds', 'sourceExportId', 'profileKey'],
  random: ['brief', 'styleIds', 'sourceExportId', 'profileKey'],
  pick: ['brief', 'sourceExportId', 'profileKey'],
  follow: ['brief', 'styleIds', 'profileKey'],
  free: ['styleIds', 'sourceExportId'],
}

function assertModeFields(mode: CreationMode, record: Record<string, unknown>): void {
  const forbidden = MODE_FORBIDDEN_KEYS[mode]
  if (forbidden.some((key) => record[key] !== undefined)) throw invalidInput()
}

function originalOf(record: Record<string, unknown>, mode: CreationMode): Record<string, unknown> {
  const original: Record<string, unknown> = { mode }
  if (typeof record.brief === 'string') original.brief = record.brief
  if (Array.isArray(record.styleIds)) original.styleIds = [...(record.styleIds as unknown[])]
  for (const key of [
    'sourceExportId',
    'profileKey',
    'batchId',
    'batchIndex',
    'footageProjectId',
    'soundProfile',
    'soundOnline',
  ] as const) {
    if (record[key] !== undefined) original[key] = record[key]
  }
  return original
}

export function normalizeCreationRequest(raw: unknown): CreationRequest {
  if (!isRecord(raw)) throw invalidInput()
  if (Object.keys(raw).some((key) => !(ALLOWED_KEYS as readonly string[]).includes(key))) {
    throw invalidInput()
  }
  const mode = parseMode(raw)
  assertModeFields(mode, raw)
  if (raw.footageProjectId !== undefined) {
    if (mode === 'free') throw invalidInput()
    parseKey(raw.footageProjectId, 'INVALID_BOOK_INPUT')
  }
  assertSound(raw)
  const batch = parseBatch(raw)
  const request: CreationRequest = { mode, original: originalOf(raw, mode), ...batch }
  if (mode === 'pick') request.styleIds = parseStyleIds(raw.styleIds)
  if (mode === 'follow') request.sourceExportId = parseKey(raw.sourceExportId, 'BOOK_CREATION_SOURCE_INVALID')
  if (mode === 'free') {
    request.brief = validateCreationBrief(raw.brief)
    if (raw.profileKey !== undefined) request.profileKey = parseKey(raw.profileKey, 'INVALID_BOOK_INPUT')
  }
  return request
}

function assertSound(raw: Record<string, unknown>) {
  const profile = raw.soundProfile
  if (profile !== undefined && profile !== 'natural' && profile !== 'soft' && profile !== 'off')
    throw invalidInput()
  if (
    raw.soundOnline !== undefined &&
    (typeof raw.soundOnline !== 'boolean' || profile === undefined || (profile === 'off' && raw.soundOnline))
  )
    throw invalidInput()
}
