'use client'

import { useCallback, useState } from 'react'
import { CanvasStage } from '../../../ic-005/director-lab/CanvasDirectors.tsx'
import { DirectorStatusPage } from '../../../ic-005/director-lab/DirectorStatusPage.tsx'
import type { WriteBlock } from '../../../ic-005/director-lab/director-save.ts'
import {
  atCanvasAddress,
  recoveryActions,
  useDraftResume,
  useRecoveryEnvironment,
  useSkipLinkFocus,
} from './recovery.ts'

export default function DirectorRecovery() {
  const [blocked, setBlocked] = useState<WriteBlock | null>(null)
  const { entry, loading, resume, clear } = useDraftResume()
  const { online, canvasAddress, returnHref, brandHref } = useRecoveryEnvironment()
  useSkipLinkFocus()

  const retry = useCallback(() => {
    if (navigator.onLine && atCanvasAddress()) {
      location.reload()
      return
    }
    setBlocked(null)
    resume()
  }, [resume])

  function close() {
    clear()
    if (navigator.onLine) location.reload()
  }

  if (loading) {
    return (
      <DirectorStatusPage
        kind="loading"
        testId="director-offline-loading"
        title="正在检查本地草稿…"
        detail="只读取当前账号在同一画布的本地记录。"
        brandHref={brandHref}
      />
    )
  }
  if (!entry) {
    return (
      <DirectorStatusPage
        kind="empty"
        testId="director-offline-empty"
        title="没有可恢复的本地草稿"
        prompt="请联网后刷新画布，核对账号和草稿权限。"
        actions={recoveryActions({ online, canvasAddress, returnHref, retry })}
        brandHref={brandHref}
      />
    )
  }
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
