import type { ComparisonChange, ComparisonIgnored, LibraryItem, LibraryJobStatus } from './library-types.ts'

const CHANGE_LABELS: Readonly<Record<ComparisonChange, string>> = {
  added: '新增',
  changed: '变更',
  unchanged: '未变',
  removed: '已移除',
}

const IGNORED_LABELS: Readonly<Record<ComparisonIgnored['reason'], string>> = {
  hidden: '隐藏文件不读取',
  unsupported: '不支持的格式',
  oversize: '超过 300MB',
  empty: '空文件',
}

const JOB_LABELS: Readonly<Record<LibraryJobStatus, string>> = {
  pending: '预留中',
  committed: '已提交',
  cancelled: '已取消',
  expired: '已过期',
}

export function changeLabel(change: ComparisonChange): string {
  return CHANGE_LABELS[change]
}

export function ignoredLabel(reason: ComparisonIgnored['reason']): string {
  return IGNORED_LABELS[reason]
}

export function jobStatusLabel(status: LibraryJobStatus): string {
  return JOB_LABELS[status]
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function itemDetail(item: LibraryItem): string {
  const parts: string[] = [formatBytes(item.size)]
  if (item.width !== null && item.height !== null) parts.push(`${item.width}×${item.height}`)
  if (item.durationMs !== null) parts.push(`${(item.durationMs / 1000).toFixed(2)} 秒`)
  if (item.bookId) parts.push(`图书 ${item.bookId}`)
  return parts.join(' · ')
}

export function guessCategory(path: string): string {
  const lower = path.toLowerCase()
  if (lower.includes('翻书') || lower.includes('flip')) return 'flip'
  if (lower.includes('内页') || lower.includes('page')) return 'page'
  if (lower.includes('封面') || lower.includes('cover')) return 'cover'
  return 'hook'
}
