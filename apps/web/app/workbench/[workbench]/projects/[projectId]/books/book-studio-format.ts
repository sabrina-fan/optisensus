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

function summaryFromDetail(detail: StudioBookDetail): StudioBookSummary {
  return {
    id: detail.id,
    title: detail.title,
    author: detail.author,
    version: detail.version,
    pageCount: detail.pageCount,
    coverPage: 1,
  }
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
