'use client'

import { useCallback, useState } from 'react'
import { CanvasStage } from '../../../ic-005/director-lab/CanvasDirectors.tsx'
import { DirectorStatusPage } from '../../../ic-005/director-lab/DirectorStatusPage.tsx'
import type { WriteBlock } from '../../../ic-005/director-lab/director-save.ts'
import type { DirectorStatusAction } from '../../../ic-005/director-lab/DirectorStatusPage.tsx'
import {
  atCanvasAddress,
  recoveryActions,
  useDraftResume,
  useRecoveryEnvironment,
  useSkipLinkFocus,
  useStatusFocusRestore,
} from './recovery.ts'

function LoadingStatus({ brandHref }: { brandHref: string }) {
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

type StatusProps = { actions: readonly DirectorStatusAction[]; brandHref: string }

function UnavailableStatus({ actions, brandHref }: StatusProps) {
  return (
    <DirectorStatusPage
      kind="unavailable"
      testId="director-offline-unavailable"
      title="本地草稿暂时无法恢复"
      prompt="草稿可能正被其他窗口打开，或本地记录已损坏。原记录已保留。"
      detail="请关闭占用该草稿的窗口后重新检查；若仍失败，请联网返回画布核对账号和权限。"
      actions={actions}
      brandHref={brandHref}
    />
  )
}

function EmptyStatus({ actions, brandHref }: StatusProps) {
  return (
    <DirectorStatusPage
      kind="empty"
      testId="director-offline-empty"
      title="没有可恢复的本地草稿"
      prompt="请联网后刷新画布，核对账号和草稿权限。"
      actions={actions}
      brandHref={brandHref}
    />
  )
}

export default function DirectorRecovery() {
  const [blocked, setBlocked] = useState<WriteBlock | null>(null)
  const { entry, loading, failed, resume, clear } = useDraftResume()
  const { online, canvasAddress, returnHref, brandHref } = useRecoveryEnvironment()
  const restoreStatusFocus = useStatusFocusRestore(loading, entry)
  useSkipLinkFocus()

  const retry = useCallback(() => {
    if (navigator.onLine && atCanvasAddress()) {
      location.reload()
      return
    }
    restoreStatusFocus()
    setBlocked(null)
    resume()
  }, [restoreStatusFocus, resume])

  function close() {
    restoreStatusFocus()
    clear()
    if (navigator.onLine) location.reload()
  }

  if (loading) return <LoadingStatus brandHref={brandHref} />
  const actions = recoveryActions({ online, canvasAddress, returnHref, retry })
  if (failed) return <UnavailableStatus actions={actions} brandHref={brandHref} />
  if (!entry) return <EmptyStatus actions={actions} brandHref={brandHref} />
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
