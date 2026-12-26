import { randomHexId, STUDIO_CATEGORIES } from './studio-constants.ts'
import type { StudioCategory, StudioIdea } from './studio-types.ts'

const AI_OUTPUT_MESSAGE = 'AI 返回的稿件格式不符合要求，请重试。'

export function isCandidatePage(text: string): boolean {
  if (Array.from(text).length <= 240) return false
  return text.includes('实操步骤') || /第\s*[一二三四五六七八九十123456789]+\s*节/u.test(text)
}

function ideaTitleOf(text: string): string {
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed.length >= 7 && !trimmed.startsWith('第 ')) {
      return trimmed.slice(0, 44)
    }
  }
  const joined = text.split(/\s+/u).join('')
  return Array.from(joined).slice(0, 25).join('')
}

function ideaExcerptOf(text: string): string {
  const parts = text
    .split(/(?<=[。！？!?])/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 18 && part.length < 150 && !part.slice(0, 3).includes('第'))
  return parts.slice(0, 4).join('').slice(0, 350)
}

function localScriptOf(bookTitle: string, title: string, excerpt: string): string {
  return (
    `准备做这方面的内容，可以先想清楚一个问题：${title}。${excerpt}` +
    `《${bookTitle}》里有对应的讲解。你可以先点开商品详情看看目录，找到自己现在最需要解决的那一步。`
  )
}

export function localIdeas(
  bookTitle: string,
  pages: readonly { page: number; text: string }[],
  now = new Date(),
): StudioIdea[] {
  const candidates = pages.filter((page, index) => index >= 3 && isCandidatePage(page.text))
  if (candidates.length === 0) return []
  const step = Math.max(1, Math.floor(candidates.length / 6))
  const picked = candidates.filter((_, index) => index % step === 0).slice(0, 6)
  const categories: StudioCategory[] = ['code', 'mixed', 'live', 'pages']
  const date = now.toISOString().slice(0, 10)
  return picked.map((page, index) => {
    const title = ideaTitleOf(page.text)
    const excerpt = ideaExcerptOf(page.text)
    return {
      id: randomHexId(),
      date,
      created: now.toISOString(),
      generator: '根据书页生成的基础稿',
      salesVerified: false,
      title,
      category: categories[index % categories.length]!,
      script: localScriptOf(bookTitle, title, excerpt),
      pageRefs: [page.page],
      referenceIds: [],
      adaptation: '问题开场 → 书中方法 → 目录承接；基础稿需人工校读',
      tags: ['书中方法', '待校读'],
    }
  })
}

type AiIdeaInput = {
  title: string
  category: StudioCategory
  script: string
  pageRefs: number[]
  referenceIds: string[]
  adaptation?: string
  tags?: string[]
}

type AiIdeaValidation = { ok: true; value: AiIdeaInput[] } | { ok: false; message: string }

function extractJsonValue(raw: string): unknown {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch {
    return undefined
  }
}

function extractIdeaList(parsed: unknown): unknown[] | undefined {
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const ideas = (parsed as { ideas?: unknown }).ideas
  return Array.isArray(ideas) ? ideas : undefined
}

function parsePageRefs(raw: unknown, allowedPages: ReadonlySet<number>): number[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const valid = raw.every(
    (entry) => typeof entry === 'number' && Number.isSafeInteger(entry) && allowedPages.has(entry),
  )
  return valid ? raw : undefined
}

function parseReferenceIds(raw: unknown, allowedReferences: ReadonlySet<string>): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const valid = raw.every((entry) => typeof entry === 'string' && allowedReferences.has(entry))
  return valid ? [...new Set(raw as string[])] : undefined
}

function parseTitle(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const title = raw.trim()
  return title.length === 0 || title.length > 120 ? undefined : title
}

function parseCategory(raw: unknown): StudioCategory | undefined {
  if (typeof raw !== 'string') return undefined
  return STUDIO_CATEGORIES.includes(raw as StudioCategory) ? (raw as StudioCategory) : undefined
}

function parseScript(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const length = Array.from(raw).length
  return length < 80 || length > 2200 || !raw.trim() ? undefined : raw
}

function parseIdeaItem(
  item: unknown,
  allowedPages: ReadonlySet<number>,
  allowedReferences: ReadonlySet<string>,
): AiIdeaInput | undefined {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return undefined
  const record = item as Record<string, unknown>
  const title = parseTitle(record.title)
  if (title === undefined) return undefined
  const category = parseCategory(record.category)
  if (category === undefined) return undefined
  const script = parseScript(record.script)
  if (script === undefined) return undefined
  const pageRefs = parsePageRefs(record.pageRefs, allowedPages)
  if (pageRefs === undefined) return undefined
  const referenceIds = parseReferenceIds(record.referenceIds ?? [], allowedReferences)
  if (referenceIds === undefined) return undefined
  return withNotes({ title, category, script, pageRefs, referenceIds }, record)
}

function withNotes(idea: AiIdeaInput, record: Record<string, unknown>): AiIdeaInput | undefined {
  const { adaptation, tags } = record
  if (adaptation !== undefined && typeof adaptation !== 'string') return undefined
  if (tags !== undefined && (!Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string')))
    return undefined
  return {
    ...idea,
    ...(adaptation === undefined ? {} : { adaptation }),
    ...(tags === undefined ? {} : { tags }),
  }
}

export function validateAiIdeas(
  raw: string,
  allowedPages: ReadonlySet<number>,
  allowedReferences: ReadonlySet<string>,
): AiIdeaValidation {
  const list = extractIdeaList(extractJsonValue(raw))
  if (!list || list.length < 1 || list.length > 8) {
    return { ok: false, message: AI_OUTPUT_MESSAGE }
  }
  const result: AiIdeaInput[] = []
  for (const item of list) {
    const parsed = parseIdeaItem(item, allowedPages, allowedReferences)
    if (parsed === undefined) return { ok: false, message: AI_OUTPUT_MESSAGE }
    result.push(parsed)
  }
  return { ok: true, value: result }
}
