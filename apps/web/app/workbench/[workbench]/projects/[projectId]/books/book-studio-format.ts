import {
  STUDIO_CATEGORIES,
  type StudioBookDetail,
  type StudioBookSummary,
  type StudioDraft,
} from '../../../../../../lib/book-studio-client.ts'

export function categoryLabel(value: string): string {
  return STUDIO_CATEGORIES.find((entry) => entry.value === value)?.label ?? value
}

export function layoutLabel(option: number): string {
  if (option === 0) return '纸感编辑排版'
  if (option === 1) return '深色知识排版'
  if (option === 2) return '清爽图解排版'
  return `排版 ${option}`
}

export function stageLabel(stage: string): string {
  const labels: Record<string, string> = {
    script: '文案阶段',
    review: '待确认排版',
    done: '已成片',
  }
  return labels[stage] ?? stage
}

export function secondsOf(frame: number, fps: number): string {
  return `${(frame / Math.max(1, fps)).toFixed(2)}s`
}

export function errorText(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : '操作失败，请稍后重试'
}

function coverPageOf(value: number | undefined): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : 1
}

function summaryFromDetail(detail: StudioBookDetail): StudioBookSummary {
  const summary: StudioBookSummary = {
    id: detail.id,
    title: detail.title,
    author: detail.author,
    version: detail.version,
    pageCount: detail.pageCount,
    coverPage: coverPageOf(detail.coverPage),
  }
  if (detail.created.length > 0) summary.created = detail.created
  return summary
}

function shelfStamp(created: string | undefined): string | null {
  if (created === undefined || created.length === 0) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(created)
  if (match === null) return null
  return `${match[2]}-${match[3]} ${match[4]}:${match[5]}`
}

export function shelfBookLabel(entry: StudioBookSummary, books: readonly StudioBookSummary[]): string {
  const base = `${entry.title}（${entry.pageCount} 页）`
  const twins = books.filter((book) => book.title === entry.title && book.pageCount === entry.pageCount)
  if (twins.length < 2) return base
  const stamp = shelfStamp(entry.created)
  const stamped = stamp === null ? base : `${base} · ${stamp}`
  const sameStamp = twins.filter((book) => shelfStamp(book.created) === stamp)
  if (sameStamp.length > 1) return `${stamped} · ${entry.id.slice(-4)}`
  return stamped
}

// Newest first: count down so importing another copy preserves existing ordinals.
export function shelfCards(books: readonly StudioBookSummary[]) {
  const remaining = new Map<string, number>()
  const duplicate = new Set<string>()
  for (const { title } of books) {
    if (remaining.has(title)) duplicate.add(title)
    remaining.set(title, (remaining.get(title) ?? 0) + 1)
  }
  return books.map((entry) => {
    const ordinal = remaining.get(entry.title) ?? 1
    remaining.set(entry.title, ordinal - 1)
    const stamp = shelfStamp(entry.created)
    const distinction = duplicate.has(entry.title) ? `同名第 ${ordinal} 本` : ''
    const imported = distinction && stamp ? `导入 ${stamp}` : ''
    const label =
      [entry.title, distinction, imported].filter(Boolean).join(' · ') + `（${entry.pageCount} 页）`
    return { ...entry, distinction, imported, label }
  })
}

export function mergeBookSummary(
  current: StudioBookSummary[],
  detail: StudioBookDetail,
): StudioBookSummary[] {
  const summary = summaryFromDetail(detail)
  if (current.some((entry) => entry.id === detail.id)) {
    return current.map((entry) => (entry.id === detail.id ? { ...entry, ...summary } : entry))
  }
  return [summary, ...current]
}

export function resolveStudioDraftId(
  current: string | null | undefined,
  detail: StudioBookDetail,
  preferredDraftId?: string | null,
): string | null {
  const preferred = preferredDraftId ?? current
  if (preferred && detail.drafts.some((entry) => entry.id === preferred)) return preferred
  if (detail.activeDraft && detail.drafts.some((entry) => entry.id === detail.activeDraft)) {
    return detail.activeDraft
  }
  return detail.drafts[0]?.id ?? null
}

export function isLayoutStale(draft: StudioDraft | null): boolean {
  if (draft === null) return false
  if (draft.alignmentNotice?.includes('原对齐结果已失效') === true) return true
  if (draft.locked === null) return false
  if (draft.locked.revision !== draft.revision) return true
  return draft.locked.audioHash !== draft.audio?.sha256
}

export function canPublishDraft(draft: StudioDraft | null): boolean {
  if (draft === null) return false
  if (draft.approved === null) return false
  if (draft.approved.revision !== draft.revision) return false
  if (draft.approved.layoutVersion !== draft.layoutVersion) return false
  return draft.layouts.some((layout) => layout.option === draft.approved?.option)
}

export function chosenLayoutOf(draft: StudioDraft | null, option: number | null) {
  return draft?.layouts.find((layout) => layout.option === option) ?? null
}
