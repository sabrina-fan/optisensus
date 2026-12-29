'use client'

import { useRouter } from 'next/navigation.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { parseAdminSection, type AdminSectionId } from './admin-sections.ts'
import type { AdminNotice } from './admin-console-ui.ts'

export type AdminFocusRequest = { id: AdminSectionId; nonce: number }

export function useAdminSectionController({
  initialSection,
  initialExplicit,
}: {
  initialSection: AdminSectionId
  initialExplicit: boolean
}) {
  const router = useRouter()
  const [active, setActive] = useState<AdminSectionId>(initialSection)
  const [visited, setVisited] = useState<AdminSectionId[]>(() => [initialSection])
  const [tokens, setTokens] = useState<Partial<Record<AdminSectionId, number>>>({})
  const [notice, setNotice] = useState<AdminNotice | null>(null)
  const focusNonce = useRef(initialExplicit ? 1 : 0)
  const [focusRequest, setFocusRequest] = useState<AdminFocusRequest | null>(
    initialExplicit ? { id: initialSection, nonce: 1 } : null,
  )

  const selectSection = useCallback((id: AdminSectionId) => {
    setActive(id)
    setVisited((current) => (current.includes(id) ? current : [...current, id]))
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (url.searchParams.get('section') === id) return
    url.searchParams.set('section', id)
    window.history.pushState(window.history.state, '', url.toString())
  }, [])

  const bump = useCallback((id: AdminSectionId) => {
    setTokens((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }))
  }, [])

  const refreshActive = useCallback(() => {
    bump(active)
    setNotice({ tone: 'ok', text: '已刷新当前分区数据' })
  }, [active, bump])

  const handleSaved = useCallback(() => {
    bump('logs')
    router.refresh()
  }, [bump, router])

  useEffect(() => {
    function handlePopState(): void {
      const parsed = parseAdminSection(new URLSearchParams(window.location.search).get('section'))
      setActive(parsed.id)
      setVisited((current) => (current.includes(parsed.id) ? current : [...current, parsed.id]))
      focusNonce.current += 1
      setFocusRequest({ id: parsed.id, nonce: focusNonce.current })
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  return {
    active,
    visited,
    tokens,
    notice,
    focusRequest,
    selectSection,
    refreshActive,
    handleSaved,
  }
}
