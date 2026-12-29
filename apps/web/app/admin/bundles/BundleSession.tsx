'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { asRecord, readJsonRecord } from '../../../lib/identity-client.ts'
import { useWorkbenchSession } from '../../workbench/WorkbenchSessionProvider.tsx'

// 复用 Provider 在同一事件内合并的会话请求，额外核对身份展示接口未保留的平台角色。
async function isCurrentAdmin(actor: string) {
  const response = await fetch('/api/workbench', {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) return false
  const body = await readJsonRecord(response)
  const user = asRecord(body?.user)
  return body?.status === 'ok' && user?.id === actor && user.role === 'platform_admin'
}

const ready = { display: 'contents' }
const checking = { display: 'contents', visibility: 'hidden' } as const

export function BundleSession({ actor, children }: { actor: string; children: ReactNode }) {
  const session = useWorkbenchSession()
  const [allowed, setAllowed] = useState<boolean | null>(true)
  useEffect(() => {
    const listeners = new AbortController()
    const { signal } = listeners
    let scheduled = false
    let pending = false
    let repeat = false
    async function verify() {
      if (scheduled) return
      scheduled = true
      queueMicrotask(() => {
        scheduled = false
      })
      if (pending) {
        repeat = true
        return
      }
      pending = true
      setAllowed(null)
      do {
        repeat = false
        const valid = await isCurrentAdmin(actor).catch(() => false)
        if (signal.aborted) return
        if (!repeat) setAllowed(valid)
      } while (repeat)
      pending = false
    }
    window.addEventListener('focus', () => void verify(), { signal })
    window.addEventListener(
      'pageshow',
      (event) => {
        if (event.persisted) void verify()
      },
      { signal },
    )
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') void verify()
      },
      { signal },
    )
    return () => listeners.abort()
  }, [actor])
  if (allowed === false || session?.user?.id !== actor) {
    return (
      <main>
        <p role="alert">
          无法确认当前管理员身份。<a href="/admin/bundles">重新进入资料发布</a>
        </p>
      </main>
    )
  }
  return <div style={allowed === null ? checking : ready}>{children}</div>
}
