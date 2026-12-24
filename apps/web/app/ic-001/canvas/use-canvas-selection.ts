'use client'

import { useCallback, useState } from 'react'
import { openCanvas } from '../../../lib/canvas-archive-client.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { IDLE_ACTION, type ActionState } from './canvas-archive-model.ts'

export function useCanvasSelection(workspaceId: string) {
  const [canvas, setCanvas] = useState<CanvasProject | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [actionState, setActionState] = useState<ActionState>(IDLE_ACTION)

  const applyCanvas = useCallback((project: CanvasProject) => {
    setCanvas(project)
    setSelectedId(project.id)
  }, [])

  async function selectCanvas(canvasId: string) {
    const previousId = canvas?.id ?? null
    setSelectedId(canvasId)
    setDetailLoading(true)
    setActionState(IDLE_ACTION)
    const opened = await openCanvas(workspaceId, canvasId)
    setDetailLoading(false)
    if (opened.ok) {
      applyCanvas(opened.value)
      return
    }
    setSelectedId(previousId)
    setActionState({ state: 'error', message: opened.error.message })
  }

  const resetCanvas = useCallback(() => {
    setCanvas(null)
    setSelectedId(null)
    setActionState(IDLE_ACTION)
  }, [])

  return {
    canvas,
    selectedId,
    detailLoading,
    actionState,
    setSelectedId,
    setDetailLoading,
    setActionState,
    applyCanvas,
    resetCanvas,
    selectCanvas,
  }
}

export type CanvasSelection = ReturnType<typeof useCanvasSelection>
