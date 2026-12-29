'use client'

import { useEffect, useMemo, useState } from 'react'
import { listCanvases, type CanvasProjectSummary } from '../../../lib/canvas-archive-client.ts'

type Recent = 'loading' | 'error' | 'denied' | CanvasProjectSummary[]

async function activeCanvases(workspaceId: string): Promise<Recent> {
  const result = await listCanvases(workspaceId, { includeLayout: true })
  if (!result.ok) return [401, 403, 404].includes(result.error.status) ? 'denied' : 'error'
  return result.value
    .filter((item) => item.status === 'active' && item.deletedAt === null)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

// 同空间换账号时，调用方以用户 ID 为 key 隔离会话。
export function useRecentCanvases(workspaceId: string) {
  const [attempt, retry] = useState(0)
  const request = useMemo(() => ({ workspaceId, attempt }), [workspaceId, attempt])
  const [result, setResult] = useState<{ request: typeof request; recent: Recent }>()
  useEffect(() => {
    if (!request.workspaceId) return
    let active = true
    queueMicrotask(() => {
      if (!active) return
      void activeCanvases(request.workspaceId).then((recent) => {
        if (active) setResult({ request, recent })
      })
    })
    return () => {
      active = false
    }
  }, [request])

  const recent: Recent = !workspaceId ? 'denied' : result?.request === request ? result.recent : 'loading'
  function reload() {
    if (recent !== 'denied' && recent !== 'loading') retry((n) => n + 1)
  }
  return { recent, reload }
}
