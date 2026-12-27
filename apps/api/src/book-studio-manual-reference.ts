import type { AccessResult } from './access-policy.js'
import { parseBookVideo } from './book-studio-draft-rules.js'
import { currentVideo } from './book-studio-reference-access.js'
import type { BookStudioRoute, BookStudioRuntime } from './book-studio-runtime.js'
import { BookError } from './books/errors.js'
import { formatCnTimestamp } from './books/schedule.js'
import { randomHexId, STUDIO_CATEGORIES } from './books/studio-constants.js'
import type { StudioReference, StudioState } from './books/studio-types.js'
import { isRecord } from './mp-005-contract.js'

const editable = new Set([
  'account',
  'caption',
  'query',
  'url',
  'likes',
  'shares',
  'sales',
  'observedAt',
  'category',
  'note',
  'referenceVideo',
])

function invalid(): never {
  throw new BookError('INVALID_BOOK_INPUT', '请核对参考账号、文案和关联视频。')
}

function text(value: unknown, limit: number, fallback = ''): string {
  if (value === undefined) return fallback
  const raw = typeof value === 'number' && Number.isFinite(value) ? String(value) : value
  if (typeof raw !== 'string' || raw.includes('\0') || /\p{Surrogate}/u.test(raw)) invalid()
  return Array.from(raw).slice(0, limit).join('')
}

function required(value: unknown, limit: number): string {
  if (typeof value !== 'string' || !value.trim()) invalid()
  return text(value.trim(), limit)
}

function parseReference(body: unknown, now: Date): StudioReference {
  if (!isRecord(body) || Object.keys(body).some((key) => !editable.has(key))) invalid()
  const category = body.category === undefined ? 'mixed' : STUDIO_CATEGORIES.find((c) => c === body.category)
  if (!category) invalid()
  const video = parseBookVideo(body.referenceVideo ?? null)
  const created = formatCnTimestamp(now)
  return {
    id: randomHexId(),
    account: required(body.account, 120),
    caption: required(body.caption, 2000),
    query: text(body.query, 150),
    url: text(body.url, 2000),
    likes: text(body.likes, 30),
    shares: text(body.shares, 30),
    sales: text(body.sales, 60, '未核实'),
    observedAt: text(body.observedAt, 80) || created,
    category,
    note: text(body.note, 2000),
    source: '手动登记 · 待核实',
    video: video?.assetId ?? null,
    created,
    ...(video ? { referenceVideo: video } : {}),
  }
}

function register(state: StudioState, entry: StudioReference): StudioState {
  const rows = state.references ?? []
  const same = rows.find((row) => row.account === entry.account && row.caption === entry.caption)
  // 不允许手动改写带有核查轮次的历史资料。
  if (same?.researchRun) invalid()
  const updated = same ? { ...entry, id: same.id } : entry
  return { ...state, references: [...rows.filter((row) => row.id !== updated.id), updated] }
}

export async function registerReferenceOperation(
  runtime: BookStudioRuntime,
  route: BookStudioRoute,
  bookId: string,
  body: unknown,
): Promise<AccessResult> {
  return runtime.withScope(route, 'book_studio_reference', true, async (scope) => {
    runtime.requireBookId(bookId)
    const now = new Date()
    const entry = parseReference(body, now)
    const store = await runtime.database.store()
    const loaded = await runtime.loaded(store, scope, bookId)
    if (loaded.detail.book.busy) throw new BookError('BOOK_DRAFT_REVISION_CONFLICT', '正在处理，请稍后添加。')
    if (entry.referenceVideo) await currentVideo(runtime, scope, entry.referenceVideo)
    const saved = await runtime.saveChanges(store, scope, loaded, now, (state) => register(state, entry))
    runtime.audit(scope, 'book_studio_reference', bookId, { referenceId: saved.state.references?.at(-1)?.id })
    return runtime.respond(scope, saved)
  })
}
