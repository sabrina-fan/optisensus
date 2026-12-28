'use client'

import { useEffect, useState } from 'react'
import { CanvasStage } from '../../../ic-005/director-lab/CanvasDirectors.tsx'
import { resumeDraft } from '../../../ic-005/director-lab/director-draft.ts'
import type { WriteBlock } from '../../../ic-005/director-lab/director-save.ts'

export default function DirectorRecovery() {
  const [entry, setEntry] = useState<Awaited<ReturnType<typeof resumeDraft>>>()
  const [loading, setLoading] = useState(true)
  const [blocked, setBlocked] = useState<WriteBlock | null>(null)
  useEffect(() => {
    let live = true
    let release: (() => void) | undefined
    void resumeDraft()
      .then((result) => {
        if (!live) return result?.draft.release()
        release = result?.draft.release
        setEntry(result)
      })
      .catch(() => {})
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
      release?.()
    }
  }, [])
  function close() {
    entry?.draft.release()
    setEntry(undefined)
    if (navigator.onLine) location.reload()
  }
  if (loading) return <p>正在检查本地草稿…</p>
  if (!entry) return <p>请联网后刷新画布，核对账号和草稿权限。</p>
  return (
    <CanvasStage
      {...entry}
      blocked={blocked}
      onClose={close}
      onBlock={(code) => {
        setBlocked(code)
        if (code === 403) close()
      }}
    />
  )
}
