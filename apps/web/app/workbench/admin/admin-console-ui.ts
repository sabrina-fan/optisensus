export type AdminNotice = { tone: 'ok' | 'error'; text: string }

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : '操作失败，请稍后重试'
}

export function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

export function shortId(value: string | null): string {
  if (!value) return '—'
  return value.length > 14 ? `${value.slice(0, 12)}…` : value
}
