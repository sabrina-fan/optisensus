'use client'

import { useCallback, useState } from 'react'
import { listCanvases, openCanvas } from '../../../lib/canvas-archive-client.ts'
import type { CanvasProject, CanvasProjectSummary } from '../../../lib/canvas-archive-types.ts'
import { summaryOf } from './canvas-archive-model.ts'
import type { CanvasSelection } from './use-canvas-selection.ts'

export function useCanvasList(workspaceId: string, selection: CanvasSelection) {
  const { canvas, selectedId, applyCanvas, setDetailLoading, setActionState, resetCanvas } = selection
  const [canvases, setCanvases] = useState<CanvasProjectSummary[]>([])
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)

  const mergeSummary = useCallback((project: CanvasProject) => {
    const nextSummary = summaryOf(project)
    setCanvases((current) => current.map((item) => (item.id === project.id ? nextSummary : item)))
  }, [])

  async function refresh() {
    setListError(null)
    setListLoading(true)
    try {
      const listed = await listCanvases(workspaceId)
      if (!listed.ok) {
        setListError(listed.error.message)
        return
      }
      setCanvases(listed.value)
      const currentId = canvas?.id ?? selectedId
      const current = listed.value.find((item) => item.id === currentId)
      if (current) {
        setDetailLoading(true)
        const opened = await openCanvas(workspaceId, current.id)
        setDetailLoading(false)
        if (opened.ok) applyCanvas(opened.value)
        else setActionState({ state: 'error', message: opened.error.message })
      } else if (canvas) {
        resetCanvas()
      }
    } finally {
      setListLoading(false)
    }
  }

  return {
    canvases,
    listLoading,
    listError,
    setListLoading,
    setListError,
    replaceSummaries: setCanvases,
    mergeSummary,
    refresh,
  }
}
