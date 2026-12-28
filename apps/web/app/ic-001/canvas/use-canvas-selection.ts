'use client'

import { useCallback, useRef, useState } from 'react'
import { openCanvas } from '../../../lib/canvas-archive-client.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { IDLE_ACTION, type ActionState } from './canvas-archive-model.ts'

export function useCanvasSelection(workspaceId: string) {
  const [canvas, setCanvas] = useState<CanvasProject | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [actionState, setActionState] = useState<ActionState>(IDLE_ACTION)

  const request = useRef(0)
  const current = useRef<string | null>(null)
  const applyCanvas = useCallback((project: CanvasProject) => {
    current.current = project.id
    setCanvas(project)
    setSelectedId(project.id)
  }, [])

  const selectCanvas = useCallback(
    async (canvasId: string, onSelected?: (project: CanvasProject) => void) => {
      const sequence = ++request.current
      setSelectedId(canvasId)
      setDetailLoading(true)
      setActionState(IDLE_ACTION)
      const opened = await openCanvas(workspaceId, canvasId)
      if (sequence !== request.current) return
      setDetailLoading(false)
      if (
        opened.ok &&
        opened.value.id === canvasId &&
        opened.value.status === 'active' &&
        opened.value.deletedAt === null
      ) {
        applyCanvas(opened.value)
        onSelected?.(opened.value)
        return
      }
      setSelectedId(current.current)
      setActionState({
        state: 'error',
        message: opened.ok ? '无法打开此画布，请重新选择。' : opened.error.message,
      })
    },
    [workspaceId, applyCanvas],
  )

  const resetCanvas = useCallback(() => {
    request.current++
    current.current = null
    setDetailLoading(false)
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
