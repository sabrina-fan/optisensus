'use client'

import { useSyncExternalStore, type ReactNode } from 'react'

export function StudioEntries({ children }: { children: ReactNode }) {
  return (
    <div
      onClick={(event) => {
        if (event.detail > 1 && event.target instanceof Element && event.target.closest('a[href]'))
          event.preventDefault()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.repeat && event.target instanceof HTMLAnchorElement)
          event.preventDefault()
      }}
    >
      {children}
    </div>
  )
}

const localDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
const subscribe = () => () => {}

// 服务端不知道浏览器时区。水合前保留明确的 UTC 标记。
export function UpdatedTime({ value }: { value: string }) {
  const timestamp = Date.parse(value)
  const label = useSyncExternalStore(
    subscribe,
    () => (Number.isFinite(timestamp) ? localDate.format(timestamp) : '—'),
    () =>
      Number.isFinite(timestamp)
        ? new Date(timestamp).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
        : '—',
  )
  return <time dateTime={value}>{label}</time>
}
