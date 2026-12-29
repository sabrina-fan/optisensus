'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { resumeDraft } from '../../../ic-005/director-lab/director-draft.ts'
import type { DirectorStatusAction } from '../../../ic-005/director-lab/DirectorStatusPage.tsx'

type DraftEntry = Awaited<ReturnType<typeof resumeDraft>>

export function atCanvasAddress() {
  return typeof location !== 'undefined' && location.pathname === '/ic-001/canvas'
}

export function useDraftResume() {
  const [entry, setEntry] = useState<DraftEntry>()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    let release: (() => void) | undefined
    setLoading(true)
    setFailed(false)
    void resumeDraft()
      .then((result) => {
        if (!live) return result?.draft.release()
        release = result?.draft.release
        setEntry(result)
      })
      .catch(() => {
        if (live) setFailed(true)
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
      release?.()
    }
  }, [attempt])

  const resume = useCallback(() => {
    setEntry(undefined)
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])

  const clear = useCallback(() => {
    entry?.draft.release()
    setEntry(undefined)
    setFailed(false)
  }, [entry])

  return { entry, loading, failed, resume, clear }
}

export function useStatusFocusRestore(loading: boolean, entry: DraftEntry | undefined) {
  const restore = useRef(false)
  useEffect(() => {
    if (loading || !restore.current) return
    restore.current = false
    if (!entry)
      document.querySelector<HTMLElement>('[data-testid="director-offline-retry"]')?.focus({
        preventScroll: true,
      })
  }, [entry, loading])
  return useCallback(() => {
    restore.current = true
  }, [])
}

export function useRecoveryEnvironment() {
  const [online, setOnline] = useState<boolean | null>(null)
  const [canvasAddress, setCanvasAddress] = useState(false)
  const [returnHref, setReturnHref] = useState('/ic-001/canvas')
  const [brandHref, setBrandHref] = useState('#director-status-title')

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

  return { online, canvasAddress, returnHref, brandHref }
}

export function useSkipLinkFocus() {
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
}

type RecoveryActionOptions = {
  online: boolean | null
  canvasAddress: boolean
  returnHref: string
  retry: () => void
}

export function recoveryActions({
  online,
  canvasAddress,
  returnHref,
  retry,
}: RecoveryActionOptions): DirectorStatusAction[] {
  const check = {
    label: '重新检查',
    onClick: retry,
    tone: 'primary' as const,
    testId: 'director-offline-retry',
  }
  if (online !== true) return [check]
  return [
    check,
    {
      label: canvasAddress ? '重新打开画布' : '返回画布项目管理',
      href: returnHref,
    },
  ]
}
