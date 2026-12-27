import { failPrompt } from './errors.ts'
import type { PromptCategorySourceKind } from './types.ts'

const identifierPattern = /^[A-Za-z0-9._:-]{1,128}$/u
const MAX_TAGS = 32
const MAX_TAG_LENGTH = 64

function invalid(label: string): never {
  return failPrompt('INVALID_PROMPT_INPUT', `${label}不合法`)
}

function hasControl(value: string, allowWhitespace = false): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) {
      if (allowWhitespace && (character === '\n' || character === '\r' || character === '\t')) {
        continue
      }
      return true
    }
  }
  return false
}

export function inputRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return invalid(label)
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return invalid(label)
  return value as Record<string, unknown>
}

export function assertAllowedKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  label: string,
): void {
  for (const key of Object.keys(record)) {
    if (!required.includes(key) && !optional.includes(key)) invalid(`${label}包含未知字段 ${key}`)
  }
  for (const key of required) {
    if (!Object.hasOwn(record, key)) invalid(`${label}缺少字段 ${key}`)
  }
}

export function hasOwnField(record: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(record, key)
}

export function categoryCodeValue(value: unknown): string {
  if (typeof value !== 'string') return invalid('分类编码')
  if (value.length < 1 || value.length > 64 || hasControl(value)) return invalid('分类编码')
  if (value === '全部' || value.toLowerCase() === 'all') return invalid('分类编码')
  for (const character of value) {
    if (/\s/u.test(character) || '/?#%'.includes(character)) return invalid('分类编码')
  }
  return value
}

export function categoryNameValue(value: unknown): string {
  if (typeof value !== 'string' || value.length > 100 || hasControl(value)) {
    return invalid('分类名称')
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) return invalid('分类名称')
  return trimmed
}

export function descriptionValue(value: unknown): string {
  if (typeof value !== 'string' || value.length > 1000 || hasControl(value)) {
    return invalid('分类说明')
  }
  return value.trim()
}

export function sourceKindValue(value: unknown): PromptCategorySourceKind {
  if (value === 'system' || value === 'custom' || value === 'external') return value
  return invalid('分类来源')
}

export function enabledValue(value: unknown): boolean {
  if (typeof value !== 'boolean') return invalid('分类启用状态')
  return value
}

function validUrlText(trimmed: string): boolean {
  if (trimmed.length === 0) return true
  if (trimmed.length > 2048 || hasControl(trimmed) || /\s/u.test(trimmed)) return false
  return trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/')
}

function urlValue(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return invalid(label)
  const trimmed = value.trim()
  if (!validUrlText(trimmed)) return invalid(label)
  return trimmed.length === 0 ? null : trimmed
}

export function coverUrlValue(value: unknown): string | null {
  return urlValue(value, '封面地址')
}

export function sourceUrlValue(value: unknown): string | null {
  return urlValue(value, '来源地址')
}

export function titleValue(value: unknown): string {
  if (typeof value !== 'string' || value.length > 400 || hasControl(value)) {
    return invalid('提示词标题')
  }
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 200) return invalid('提示词标题')
  return trimmed
}

export function promptTextValue(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 20000) {
    return invalid('提示词正文')
  }
  if (hasControl(value, true) || value.trim().length === 0) return invalid('提示词正文')
  return value
}

export function tagsValue(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_TAGS) return invalid('提示词标签')
  const result: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') return invalid('提示词标签')
    const trimmed = item.trim()
    if (trimmed.length === 0 || trimmed.length > MAX_TAG_LENGTH || hasControl(trimmed)) {
      return invalid('提示词标签')
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed)
      result.push(trimmed)
    }
  }
  return result
}

export function expectedVersionValue(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    return invalid('版本号')
  }
  return value
}

export function revisionValue(value: unknown, minLength: number): string {
  if (typeof value !== 'string' || value.length < minLength || value.length > 128) {
    return invalid('来源修订号')
  }
  if (hasControl(value)) return invalid('来源修订号')
  return value
}

export function baseRevisionValue(value: unknown): string {
  if (value === undefined || value === null) return ''
  return revisionValue(value, 0)
}

export function identifierParamValue(value: unknown, label: string): string {
  if (typeof value !== 'string' || !identifierPattern.test(value)) return invalid(label)
  return value
}

export function externalKeyValue(value: unknown): string {
  if (typeof value !== 'string' || !identifierPattern.test(value)) return invalid('外部条目标识')
  return value
}

export function keywordValue(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || hasControl(value) || value.length > 100) {
    return invalid('搜索关键字')
  }
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

export function optionalCategoryValue(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') return invalid('分类筛选')
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed === '全部' || trimmed.toLowerCase() === 'all') return undefined
  return categoryCodeValue(trimmed)
}

function queryItems(value: unknown): string[] {
  if (value === undefined) return []
  if (typeof value === 'string') return value.trim().length === 0 ? [] : [value]
  if (Array.isArray(value))
    return value.map((item) => {
      if (typeof item !== 'string') return invalid('查询列表')
      return item
    })
  return invalid('查询列表')
}

export function queryTags(value: unknown): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const item of queryItems(value)) {
    const parsed = tagsValue([item])
    for (const tag of parsed) {
      if (!seen.has(tag)) {
        seen.add(tag)
        result.push(tag)
      }
    }
  }
  if (result.length > MAX_TAGS) return invalid('标签筛选')
  return result
}

export function queryCategories(value: unknown): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const item of queryItems(value)) {
    const code = categoryCodeValue(item)
    if (!seen.has(code)) {
      seen.add(code)
      result.push(code)
    }
  }
  if (result.length > 64) return invalid('分类筛选')
  return result
}

function validQueryNumber(value: number, max: number): boolean {
  return Number.isSafeInteger(value) && value >= 1 && value <= max
}

export function positiveIntQuery(value: unknown, label: string, fallback: number, max: number): number {
  if (value === undefined) return fallback
  if (typeof value === 'number') return validQueryNumber(value, max) ? value : invalid(label)
  if (typeof value !== 'string' || !/^\d+$/u.test(value)) return invalid(label)
  const parsed = Number(value)
  return validQueryNumber(parsed, max) ? parsed : invalid(label)
}
