'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  deleteLibraryItem,
  listLibraryItems,
  DEFAULT_LIBRARY_OPTIONS,
} from '../../../../../../lib/library-client.ts'
import type { LibraryItem, LibraryOptions } from '../../../../../../lib/library-types.ts'

function messageOf(problem: unknown, fallback: string): string {
  return problem instanceof Error && !/[:/?=&]|token|signature|credential/iu.test(problem.message)
    ? problem.message
    : fallback
}

export function useLibraryData(base: string) {
  const [items, setItems] = useState<LibraryItem[]>([])
  const [options, setOptions] = useState<LibraryOptions>(DEFAULT_LIBRARY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [busyItemId, setBusyItemId] = useState('')
  const [loadError, setLoadError] = useState('')

  const generation = useRef(0)
  const refresh = useCallback(async (): Promise<void> => {
    const current = ++generation.current
    try {
      const result = await listLibraryItems(base)
      if (current !== generation.current || document.hidden) return
      setItems(result.items)
      setOptions(result.options)
      setLoadError('')
    } catch (problem) {
      if (current !== generation.current) return
      setItems([])
      setLoadError(messageOf(problem, '素材列表加载失败'))
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [base])

  useLibraryVisibility(refresh, generation, setItems)

  const remove = useCallback(
    async (itemId: string): Promise<void> => {
      setBusyItemId(itemId)
      setLoadError('')
      try {
        await deleteLibraryItem(base, itemId)
        await refresh()
      } catch (problem) {
        await refresh()
        setLoadError(messageOf(problem, '删除素材失败'))
      } finally {
        setBusyItemId('')
      }
    },
    [base, refresh],
  )

  return { items, options, loading, busyItemId, loadError, refresh, remove }
}

function useLibraryVisibility(
  refresh: () => Promise<void>,
  generation: { current: number },
  setItems: (items: LibraryItem[]) => void,
) {
  useEffect(() => {
    function cancelPending() {
      generation.current++
    }
    function invalidate() {
      cancelPending()
      setItems([])
    }
    function resume() {
      if (document.hidden) invalidate()
      else void refresh()
    }
    resume()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pagehide', invalidate)
    return () => {
      cancelPending()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pagehide', invalidate)
    }
  }, [refresh, generation, setItems])
}
