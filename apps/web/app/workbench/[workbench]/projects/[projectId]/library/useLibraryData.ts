'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  deleteLibraryItem,
  listLibraryItems,
  DEFAULT_LIBRARY_OPTIONS,
} from '../../../../../../lib/library-client.ts'
import type { LibraryItem, LibraryOptions } from '../../../../../../lib/library-types.ts'

function messageOf(problem: unknown, fallback: string): string {
  return problem instanceof Error ? problem.message : fallback
}

export function useLibraryData(base: string) {
  const [items, setItems] = useState<LibraryItem[]>([])
  const [options, setOptions] = useState<LibraryOptions>(DEFAULT_LIBRARY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [busyItemId, setBusyItemId] = useState('')
  const [loadError, setLoadError] = useState('')

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const result = await listLibraryItems(base)
      setItems(result.items)
      setOptions(result.options)
      setLoadError('')
    } catch (problem) {
      setLoadError(messageOf(problem, '素材列表加载失败'))
    } finally {
      setLoading(false)
    }
  }, [base])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const remove = useCallback(
    async (itemId: string): Promise<void> => {
      setBusyItemId(itemId)
      setLoadError('')
      try {
        await deleteLibraryItem(base, itemId)
        await refresh()
      } catch (problem) {
        setLoadError(messageOf(problem, '删除素材失败'))
      } finally {
        setBusyItemId('')
      }
    },
    [base, refresh],
  )

  return { items, options, loading, busyItemId, loadError, refresh, remove }
}
