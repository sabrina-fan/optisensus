'use client'

import { useCallback, useEffect, useState } from 'react'
import { CanvasStage } from '../../../ic-005/director-lab/CanvasDirectors.tsx'
import { DirectorStatusPage } from '../../../ic-005/director-lab/DirectorStatusPage.tsx'
import { resumeDraft } from '../../../ic-005/director-lab/director-draft.ts'
import type { WriteBlock } from '../../../ic-005/director-lab/director-save.ts'

function atCanvasAddress() {
  return typeof location !== 'undefined' && location.pathname === '/ic-001/canvas'
}

export default function DirectorRecovery() {
  const [entry, setEntry] = useState<Awaited<ReturnType<typeof resumeDraft>>>()
  const [loading, setLoading] = useState(true)
  const [blocked, setBlocked] = useState<WriteBlock | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [online, setOnline] = useState<boolean | null>(null)
  const [canvasAddress, setCanvasAddress] = useState(false)
  const [returnHref, setReturnHref] = useState('/ic-001/canvas')
  const [brandHref, setBrandHref] = useState('#director-status-title')

  useEffect(() => {
    let live = true
    let release: (() => void) | undefined
    setLoading(true)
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
  }, [attempt])

  useEffect(() => {
    function skip(event: MouseEvent) {
      if (!(event.target instanceof Element)) return
      const link = event.target.closest('a.os-skip-link')
      if (!link || link.getAttribute('href') !== '#os-main-content') return
      const main = document.getElementById('os-main-content')
      if (!main) return
      event.preventDefault()
      main.focus({ preventScroll: true })
      main.scrollIntoView({ block: 'start' })
    }
    document.addEventListener('click', skip, true)
    return () => document.removeEventListener('click', skip, true)
  }, [])

  useEffect(() => {
    function sync() {
      const nowOnline = navigator.onLine
      const atCanvas = atCanvasAddress()
      setOnline(nowOnline)
      setCanvasAddress(atCanvas)
      setReturnHref(atCanvas ? location.pathname + location.search + location.hash : '/ic-001/canvas')
      setBrandHref(nowOnline ? '/' : location.hash.length > 1 ? location.hash : '#director-status-title')
    }
    sync()
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
    }
  }, [])

  const retry = useCallback(() => {
    if (navigator.onLine && atCanvasAddress()) {
      location.reload()
      return
    }
    setEntry(undefined)
    setBlocked(null)
    setAttempt((value) => value + 1)
  }, [])

  function close() {
    entry?.draft.release()
    setEntry(undefined)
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
    const actions =
      online === true
        ? [
            {
              label: '重新检查',
              onClick: retry,
              tone: 'primary' as const,
              testId: 'director-offline-retry',
            },
            {
              label: canvasAddress ? '重新打开画布' : '返回画布项目管理',
              href: returnHref,
            },
          ]
        : [
            {
              label: '重新检查',
              onClick: retry,
              tone: 'primary' as const,
              testId: 'director-offline-retry',
            },
          ]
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
