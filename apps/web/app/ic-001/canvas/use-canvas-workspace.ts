'use client'

import { useState } from 'react'
import type { CanvasWorkspaceOption, BusyState } from './canvas-archive-model.ts'
import { useCanvasCollection } from './use-canvas-collection.ts'
import { useCanvasEditor } from './use-canvas-editor.ts'
import { useCanvasExport } from './use-canvas-export.ts'
import { useCanvasImport } from './use-canvas-import.ts'

export function useCanvasWorkspace(options: {
  workspaceId: string
  workspaces: readonly CanvasWorkspaceOption[]
}) {
  const { workspaceId, workspaces } = options
  const [busy, setBusy] = useState<BusyState>(null)
  const activeWorkspace = workspaces.find((item) => item.id === workspaceId)
  const canWrite = activeWorkspace?.canWrite ?? false
  const collection = useCanvasCollection(workspaceId)
  const imported = useCanvasImport({
    workspaceId,
    canWrite,
    busy,
    setBusy,
    onImported: collection.applyCanvas,
    onListed: collection.replaceSummaries,
    setActionState: collection.setActionState,
  })
  const editor = useCanvasEditor({
    workspaceId,
    canvas: collection.canvas,
    canWrite,
    busy,
    setBusy,
    applyCanvas: collection.applyCanvas,
    mergeSummary: collection.mergeSummary,
    setActionState: collection.setActionState,
  })
  const exported = useCanvasExport({ workspaceId, canvas: collection.canvas, busy, setBusy })

  async function handleRefresh() {
    if (busy !== null) return
    setBusy('refresh')
    try {
      await collection.refresh()
    } finally {
      setBusy(null)
    }
  }

  async function handleSelect(canvasId: string) {
    if (busy !== null) return
    await collection.selectCanvas(canvasId)
  }

  return {
    busy,
    activeWorkspace,
    canWrite,
    collection,
    imported,
    editor,
    exported,
    handleRefresh,
    handleSelect,
  }
}

export type CanvasWorkspaceController = ReturnType<typeof useCanvasWorkspace>
