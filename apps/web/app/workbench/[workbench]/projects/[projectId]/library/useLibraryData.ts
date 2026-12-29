'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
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

type ValueSetter<T> = Dispatch<SetStateAction<T>>

type LibraryOwnership = {
  generation: { current: number }
  mounted: { current: boolean }
  baseRef: { current: string }
  removalSequence: { current: number }
  removing: { current: Map<string, number> }
}

type LibraryRequestContext = LibraryOwnership & {
  base: string
  setItems: ValueSetter<LibraryItem[]>
  setOptions: ValueSetter<LibraryOptions>
  setLoadError: ValueSetter<string>
  setLoading: ValueSetter<boolean>
}

type LibraryRemovalContext = LibraryRequestContext & {
  setBusyItemIds: ValueSetter<ReadonlySet<string>>
  refresh: () => Promise<void>
}

function useLibraryOwnership(base: string, reset: () => void): LibraryOwnership {
  const generation = useRef(0)
  const mounted = useRef(true)
  const baseRef = useRef(base)
  const lastBase = useRef(base)
  const removalSequence = useRef(0)
  const removing = useRef(new Map<string, number>())
  baseRef.current = base
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      generation.current += 1
    }
  }, [])
  useEffect(() => {
    if (lastBase.current === base) return
    lastBase.current = base
    removing.current.clear()
    reset()
  }, [base, reset])
  return { generation, mounted, baseRef, removalSequence, removing }
}

async function refreshLibraryData(context: LibraryRequestContext): Promise<void> {
  const current = ++context.generation.current
  const expectedBase = context.base
  const currentRequest = (): boolean =>
    context.mounted.current &&
    context.baseRef.current === expectedBase &&
    current === context.generation.current
  try {
    const result = await listLibraryItems(context.base)
    if (!currentRequest() || document.hidden) return
    context.setItems(result.items)
    context.setOptions(result.options)
    context.setLoadError('')
  } catch (problem) {
    if (!currentRequest()) return
    context.setItems([])
    context.setLoadError(messageOf(problem, '素材列表加载失败'))
  } finally {
    if (currentRequest()) context.setLoading(false)
  }
}

function clearBusyItem(setBusyItemIds: ValueSetter<ReadonlySet<string>>, itemId: string): void {
  setBusyItemIds((previous) => {
    if (!previous.has(itemId)) return previous
    const next = new Set(previous)
    next.delete(itemId)
    return next
  })
}

async function removeLibraryItem(context: LibraryRemovalContext, itemId: string): Promise<void> {
  const expectedBase = context.base
  const currentRequest = (): boolean => context.mounted.current && context.baseRef.current === expectedBase
  const removalKey = `${expectedBase}\0${itemId}`
  if (!currentRequest() || context.removing.current.has(removalKey)) return
  const token = (context.removalSequence.current += 1)
  context.removing.current.set(removalKey, token)
  context.setBusyItemIds((previous) => new Set(previous).add(itemId))
  context.setLoadError('')
  try {
    await deleteLibraryItem(context.base, itemId)
    if (!currentRequest()) return
    await context.refresh()
  } catch (problem) {
    if (!currentRequest()) return
    await context.refresh()
    if (currentRequest()) context.setLoadError(messageOf(problem, '删除素材失败'))
  } finally {
    if (context.removing.current.get(removalKey) === token) context.removing.current.delete(removalKey)
    if (currentRequest()) clearBusyItem(context.setBusyItemIds, itemId)
  }
}

export function useLibraryData(base: string) {
  const [items, setItems] = useState<LibraryItem[]>([])
  const [options, setOptions] = useState<LibraryOptions>(DEFAULT_LIBRARY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [busyItemIds, setBusyItemIds] = useState<ReadonlySet<string>>(() => new Set())
  const [loadError, setLoadError] = useState('')
  const reset = useCallback(() => {
    setItems([])
    setOptions(DEFAULT_LIBRARY_OPTIONS)
    setLoading(true)
    setBusyItemIds(new Set())
    setLoadError('')
  }, [])
  const { generation, mounted, baseRef, removalSequence, removing } = useLibraryOwnership(base, reset)

  const refresh = useCallback(async (): Promise<void> => {
    await refreshLibraryData({
      base,
      generation,
      mounted,
      baseRef,
      removalSequence,
      removing,
      setItems,
      setOptions,
      setLoadError,
      setLoading,
    })
  }, [base, baseRef, generation, mounted, removalSequence, removing])

  useLibraryVisibility(refresh, generation, setItems)

  const remove = useCallback(
    async (itemId: string): Promise<void> => {
      await removeLibraryItem(
        {
          base,
          generation,
          mounted,
          baseRef,
          removalSequence,
          removing,
          setItems,
          setOptions,
          setLoadError,
          setLoading,
          setBusyItemIds,
          refresh,
        },
        itemId,
      )
    },
    [base, baseRef, generation, mounted, refresh, removalSequence, removing],
  )

  return { items, options, loading, busyItemIds, loadError, refresh, remove }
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
