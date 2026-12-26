import { copy } from './prompt-copy.ts'
import { JmError } from './errors.ts'

export const JM_MAX_PROMPT_CHARS = 15_000
export const JM_PROMPT_TEXT_BUDGET = 14_500
const JM_PROMPT_DEDUPE_THRESHOLD = 10_000
export const JM_SEGMENT_MIN_SECONDS = 5
export const JM_SEGMENT_MAX_SECONDS = 30
export const JM_MAX_WARDROBE_LENGTH = 4_000

const PROTECTED_START = '\ue000STUDIO_PROTECTED_'
const PROTECTED_END = '\ue001'
const SHOT_TABLE_MARKER = /全片约\d+个完整镜头/u
const QUOTE_OPEN: Readonly<Record<string, string>> = { '“': '”', '「': '」', '『': '』' }

const RULE_SHORTENERS: readonly (readonly [string, string])[] = [
  [copy.realism, copy.shortRealism],
  [copy.balance, copy.shortBalance],
  [copy.voice, copy.shortVoice],
  [copy.friendly, copy.shortFriendly],
]

export function utf16Length(text: string): number {
  let codeUnits = 0
  for (let index = 0; index < text.length; index += 1) {
    codeUnits += 1
  }
  return codeUnits
}

export function codePointLength(text: string): number {
  let count = 0
  for (const _char of text) {
    void _char
    count += 1
  }
  return count
}

export function normalizePromptText(text: string): string {
  return text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim()
}

export function validatePromptBudget(text: string): number {
  const count = utf16Length(text)
  if (count > JM_PROMPT_TEXT_BUDGET) {
    throw new JmError(
      'JM_PROMPT_TOO_LONG',
      `提示词仍有${count}字符，超过安全提交长度${JM_PROMPT_TEXT_BUDGET}（即梦上限${JM_MAX_PROMPT_CHARS}）；请精简自定义内容，台词和镜头未截断，未上传或扣积分`,
    )
  }
  return count
}

export function validateSegmentDuration(value: unknown, index: number): number {
  const valid =
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= JM_SEGMENT_MIN_SECONDS &&
    value <= JM_SEGMENT_MAX_SECONDS
  if (!valid) {
    throw new JmError(
      'JM_SEGMENTS_INVALID',
      `第${index}段须有台词，时长为${JM_SEGMENT_MIN_SECONDS}—${JM_SEGMENT_MAX_SECONDS}整秒`,
    )
  }
  return value
}

function splitUnits(text: string): string[] {
  const result: string[] = []
  const stack: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string
    const closing = QUOTE_OPEN[ch]
    if (closing !== undefined) stack.push(closing)
    else if (stack.length > 0 && ch === stack[stack.length - 1]) stack.pop()
    if ((ch === '。' || ch === '；' || ch === '\n') && stack.length === 0) {
      result.push(text.slice(start, i + 1))
      start = i + 1
    }
  }
  if (start < text.length) result.push(text.slice(start))
  return result
}

function protectStrings(text: string, protectedTexts: readonly string[]) {
  const unique = [...new Set(protectedTexts.filter((value) => value.length > 0))].sort(
    (left, right) => codePointLength(right) - codePointLength(left),
  )
  const saved: [string, string][] = []
  let current = text
  for (const value of unique) {
    if (!current.includes(value)) continue
    const token = `${PROTECTED_START}${saved.length}${PROTECTED_END}`
    if (current.includes(token)) {
      throw new JmError('JM_PROMPT_INVALID', '提示词包含保留标记，请修改该标记文字')
    }
    saved.push([token, value])
    current = current.replaceAll(value, token)
  }
  return { current, saved }
}

function shortenBoilerplate(text: string): string {
  let result = text
  for (const [original, shortened] of RULE_SHORTENERS) {
    result = result.replaceAll(original, shortened)
  }
  return result
}

function dedupeRepeatedUnits(text: string): string {
  if (codePointLength(text) <= JM_PROMPT_DEDUPE_THRESHOLD) return text
  const marker = SHOT_TABLE_MARKER.exec(text)
  const cut = marker ? marker.index : text.length
  const prefix = text.slice(0, cut)
  const suffix = text.slice(cut)
  const seen = new Set<string>()
  const kept: string[] = []
  for (const unit of splitUnits(prefix)) {
    const key = unit.trim()
    if (codePointLength(key) < 16 || !seen.has(key)) kept.push(unit)
    seen.add(key)
  }
  return `${kept.join('')}${suffix}`
}

export function compactPrompt(text: string, protectedTexts: readonly string[] = []): string {
  const { current, saved } = protectStrings(text, protectedTexts)
  let next = dedupeRepeatedUnits(shortenBoilerplate(current))
  for (const [token, value] of [...saved].reverse()) {
    next = next.replaceAll(token, () => value)
  }
  return next
}
