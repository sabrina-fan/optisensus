import { REQUIRED_IMPORT_PREFIX } from '../render/ast-rules.ts'
import { checkFreeFragment } from '../render/ast-free.ts'
import { isRenderError } from '../render/errors.ts'
import { BookError } from './errors.ts'
import type { FreeFragmentCheck, FreeModelOutput } from './creation-types.ts'

export const FREE_BRIEF_MAX_CHARS = 500
export const FREE_CODE_MIN_CHARS = 240
export const FREE_CODE_MAX_CHARS = 66_000

const NAME_MAX_CHARS = 80
const CONCEPT_MAX_CHARS = 400

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) {
      return true
    }
  }
  return false
}

export function validateCreationBrief(raw: unknown): string {
  if (typeof raw !== 'string' || hasControlCharacter(raw)) {
    throw new BookError('BOOK_CREATION_BRIEF_INVALID', '自由创作请填写不超过 500 字的创作要求。')
  }
  const trimmed = raw.trim()
  const length = Array.from(trimmed).length
  if (length < 1 || length > FREE_BRIEF_MAX_CHARS) {
    throw new BookError('BOOK_CREATION_BRIEF_INVALID', '自由创作请填写不超过 500 字的创作要求。')
  }
  return trimmed
}

export function validateFreeFragmentBody(code: string): { source: string; check: FreeFragmentCheck } {
  if (typeof code !== 'string' || hasControlCharacter(code)) {
    throw new BookError('BOOK_CREATION_AST_REJECTED', 'TSX 片段未通过白名单校验。')
  }
  const source = `${REQUIRED_IMPORT_PREFIX}${code}`
  try {
    return { source, check: checkFreeFragment(source) }
  } catch (error) {
    if (isRenderError(error)) {
      throw new BookError('BOOK_CREATION_AST_REJECTED', `TSX 片段未通过白名单校验：${error.message}`)
    }
    throw new BookError('BOOK_CREATION_AST_REJECTED', 'TSX 片段未通过白名单校验。')
  }
}

function parseJsonValue(text: string): unknown {
  let body = text.trim()
  const fence = /^```(?:json)?\s*([\s\S]*?)```$/u.exec(body)
  if (fence?.[1] !== undefined) body = fence[1].trim()
  try {
    return JSON.parse(body)
  } catch {
    throw new BookError('BOOK_AI_INVALID_OUTPUT', '自由创作模型返回的格式不符合要求，请重试。')
  }
}

function invalidOutput(): BookError {
  return new BookError('BOOK_AI_INVALID_OUTPUT', '自由创作模型返回的格式不符合要求，请重试。')
}

function textField(value: unknown, maxChars: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  const length = Array.from(trimmed).length
  if (length < 1 || length > maxChars) return undefined
  return trimmed
}

export function parseFreeModelOutput(text: string): FreeModelOutput {
  if (typeof text !== 'string') throw invalidOutput()
  const parsed = parseJsonValue(text)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw invalidOutput()
  const record = parsed as Record<string, unknown>
  const name = textField(record.name, NAME_MAX_CHARS)
  const concept = textField(record.concept, CONCEPT_MAX_CHARS)
  const code = record.code
  if (name === undefined || concept === undefined || typeof code !== 'string') throw invalidOutput()
  const codeLength = Array.from(code).length
  if (codeLength < FREE_CODE_MIN_CHARS || codeLength > FREE_CODE_MAX_CHARS) throw invalidOutput()
  const validated = validateFreeFragmentBody(code)
  return {
    name,
    concept,
    code,
    source: validated.source,
    check: {
      ...validated.check,
      exports: [...validated.check.exports],
    },
  }
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (typeof value !== 'object' || value === null) return value
  const record = value as Record<string, unknown>
  const output: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) {
    if (record[key] !== undefined) output[key] = canonicalValue(record[key])
  }
  return output
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value))
}
