'use client'

import { useEffect } from 'react'
import { listCanvases } from '../../../lib/canvas-archive-client.ts'
import { useCanvasList } from './use-canvas-list.ts'
import { useCanvasSelection } from './use-canvas-selection.ts'

export function useCanvasCollection(workspaceId: string, canvasId?: string) {
  const selection = useCanvasSelection(workspaceId)
  const list = useCanvasList(workspaceId, selection)
  const { setListLoading, setListError, replaceSummaries } = list
  const { selectCanvas, setActionState } = selection
  const activeId = selection.canvas?.id

  useEffect(() => {
    if (!canvasId || !activeId) return
    const url = new URL(window.location.href)
    if (url.searchParams.get('canvasId') === activeId) return
    url.searchParams.set('canvasId', activeId)
    window.history.replaceState(null, '', url)
  }, [canvasId, activeId])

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
      const target =
        canvasId === undefined
          ? listed.value[0]
          : listed.value.find(
              (item) => item.id === canvasId && item.status === 'active' && item.deletedAt === null,
            )
      if (target) await selectCanvas(target.id)
      else if (canvasId)
        setActionState({ state: 'error', message: '无法打开此画布。画布可能已删除，或你没有访问权限。' })
    }
    void load()
    return () => {
      active = false
    }
  }, [workspaceId, canvasId, selectCanvas, setActionState, setListLoading, setListError, replaceSummaries])

  return { ...selection, ...list, workspaceId }
}

export type CanvasCollection = ReturnType<typeof useCanvasCollection>
