'use client'

import { useEffect } from 'react'
import { listCanvases, openCanvas } from '../../../lib/canvas-archive-client.ts'
import { useCanvasList } from './use-canvas-list.ts'
import { useCanvasSelection } from './use-canvas-selection.ts'

export function useCanvasCollection(workspaceId: string) {
  const selection = useCanvasSelection(workspaceId)
  const list = useCanvasList(workspaceId, selection)
  const { setListLoading, setListError, replaceSummaries } = list
  const { applyCanvas, setSelectedId, setDetailLoading, setActionState } = selection

  useEffect(() => {
    let active = true
    setListLoading(true)
    setListError(null)
    async function load() {
      const listed = await listCanvases(workspaceId)
      if (!active) return
      setListLoading(false)
      if (!listed.ok) {
        setListError(listed.error.message)
        return
      }
      replaceSummaries(listed.value)
      const first = listed.value[0]
      if (!first) return
      setSelectedId(first.id)
      setDetailLoading(true)
      const opened = await openCanvas(workspaceId, first.id)
      if (!active) return
      setDetailLoading(false)
      if (opened.ok) applyCanvas(opened.value)
      else setActionState({ state: 'error', message: opened.error.message })
    }
    void load()
    return () => {
      active = false
    }
  }, [
    workspaceId,
    applyCanvas,
    setListLoading,
    setListError,
    replaceSummaries,
    setSelectedId,
    setDetailLoading,
    setActionState,
  ])

  return { ...selection, ...list, workspaceId }
}

export type CanvasCollection = ReturnType<typeof useCanvasCollection>
