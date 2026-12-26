import { FREE_SOUNDS } from './creation-free-prompt.ts'
import { REQUIRED_IMPORT_PREFIX } from '../render/ast-rules.ts'
import { checkFreeFragment } from '../render/ast-free.ts'
import { isRenderError } from '../render/errors.ts'
import { BookError } from './errors.ts'
import type { FreeFragmentCheck, FreeModelOutput, FreeDirection } from './creation-types.ts'

const FREE_BRIEF_MAX_CHARS = 500
const FREE_CODE_MIN_CHARS = 240
const FREE_CODE_MAX_CHARS = 66_000

const NAME_MAX_CHARS = 30
const CONCEPT_MAX_CHARS = 140

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) {
      return true
    }
  }
  return false
}

export function validateCreationBrief(raw: unknown = ''): string {
  if (raw === '') return ''
  if (typeof raw !== 'string' || hasControlCharacter(raw)) {
    throw new BookError('BOOK_CREATION_BRIEF_INVALID', '自由创作请填写不超过 500 字的创作要求。')
  }
  const trimmed = raw.trim()
  if (!trimmed || Array.from(raw).length > FREE_BRIEF_MAX_CHARS) {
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
    throw invalidOutput()
  }
}

function invalidOutput(): BookError {
  return new BookError('BOOK_AI_INVALID_OUTPUT', '未返回一份完整的 name、concept、code、beats JSON。')
}

function textField(value: unknown, maxChars: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().replace(/\s+/gu, ' ')
  return trimmed ? Array.from(trimmed).slice(0, maxChars).join('') : undefined
}

function objectOf(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidOutput()
  return value as Record<string, unknown>
}

function frameIn(value: unknown, end: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < end
}

function shotOf(value: unknown, lengths: number[]): FreeDirection['shots'][number] {
  const { scene, role, style, caption, at, hold } = objectOf(value)
  if (
    !frameIn(scene, lengths.length) ||
    typeof role !== 'string' ||
    typeof style !== 'string' ||
    typeof caption !== 'string'
  )
    throw invalidOutput()
  const frames = lengths[scene]!
  if (!frameIn(at, frames)) throw invalidOutput()
  if (!frameIn(hold, frames - at + 1)) throw invalidOutput()
  return { scene, role, style, caption, at, hold }
}

function isSound(value: unknown): value is string {
  return typeof value === 'string' && FREE_SOUNDS.includes(value)
}

function beatsOf(values: unknown[], lengths: number[]): FreeDirection['beats'] {
  const beats: FreeDirection['beats'] = []
  for (const value of values.slice(0, 2 * lengths.length + 8)) {
    if (!value || typeof value !== 'object') continue
    const { scene, frame, sound, action } = value as Record<string, unknown>
    const label = textField(action, 32)
    if (!frameIn(scene, lengths.length) || !frameIn(frame, lengths[scene]! - 1)) continue
    if (label && isSound(sound)) beats.push({ scene, frame, sound, action: label })
  }
  return lengths.flatMap((_, index) => spacedBeats(beats.filter((b) => b.scene === index)))
}
function spacedBeats(beats: FreeDirection['beats']) {
  beats.sort((a, b) => a.frame - b.frame)
  const first = beats[0]
  if (!first) return []
  const second = beats.find((beat) => beat.frame >= first.frame + 6)
  return second ? [first, second] : [first]
}

function directionOf(record: Record<string, unknown>, lengths: number[]): FreeDirection {
  const { shots, partner, heroBreak, beats } = record
  if (!Array.isArray(shots) || shots.length === 0 || shots.length > lengths.length || !Array.isArray(beats))
    throw invalidOutput()
  if (typeof partner !== 'string' || typeof heroBreak !== 'number' || !Number.isSafeInteger(heroBreak))
    throw invalidOutput()
  const parsed = shots.map((value) => shotOf(value, lengths))
  if (new Set(parsed.map((s) => s.scene)).size !== parsed.length) throw invalidOutput()
  return { partner, heroBreak, shots: parsed, beats: beatsOf(beats, lengths) }
}

export function parseFreeModelOutput(text: string, lengths?: number[]): FreeModelOutput {
  if (typeof text !== 'string') throw invalidOutput()
  const record = objectOf(parseJsonValue(text))
  const name = textField(record.name, NAME_MAX_CHARS)
  const concept = textField(record.concept, CONCEPT_MAX_CHARS)
  if (name === undefined || concept === undefined || typeof record.code !== 'string') throw invalidOutput()
  const code = record.code
    .trim()
    .replace(/^```(?:tsx|typescript|jsx)?\s*([\s\S]*?)```$/u, '$1')
    .trim()
  const codeLength = Array.from(code).length
  if (codeLength < FREE_CODE_MIN_CHARS || codeLength > FREE_CODE_MAX_CHARS)
    throw new BookError('BOOK_AI_INVALID_OUTPUT', '请输出完整精炼的 TSX 画面与字幕组件。')
  const validated = validateFreeFragmentBody(code)
  return {
    ...(lengths === undefined ? {} : { direction: directionOf(record, lengths) }),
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
