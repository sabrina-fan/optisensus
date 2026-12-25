'use client'

import { useCallback, useState } from 'react'
import { openCanvas } from '../../../lib/canvas-archive-client.ts'
import type { CanvasWorkspaceOption, BusyState } from './canvas-archive-model.ts'
import { useCanvasCollection } from './use-canvas-collection.ts'
import { useCanvasEditor } from './use-canvas-editor.ts'
import { useCanvasExport } from './use-canvas-export.ts'
import { useCanvasFrame } from './use-canvas-frame.ts'
import { useCanvasImport } from './use-canvas-import.ts'

type WorkspaceCollection = {
  refresh: () => Promise<void>
  selectCanvas: (canvasId: string) => Promise<void>
}

async function refreshCollection(
  busy: BusyState,
  setBusy: (value: BusyState) => void,
  collection: WorkspaceCollection,
): Promise<void> {
  if (busy !== null) return
  setBusy('refresh')
  try {
    await collection.refresh()
  } finally {
    setBusy(null)
  }
}

async function selectCollection(
  busy: BusyState,
  collection: WorkspaceCollection,
  canvasId: string,
): Promise<void> {
  if (busy !== null) return
  await collection.selectCanvas(canvasId)
}

type Collection = ReturnType<typeof useCanvasCollection>

function useCanvasReload(
  workspaceId: string,
  canvasId: string | null,
  collection: Collection,
): () => Promise<void> {
  const { applyCanvas, mergeSummary, setActionState } = collection
  return useCallback(async (): Promise<void> => {
    if (canvasId === null) return
    const opened = await openCanvas(workspaceId, canvasId)
    if (opened.ok) {
      applyCanvas(opened.value)
      mergeSummary(opened.value)
      return
    }
    setActionState({ state: 'error', message: `画布刷新失败：${opened.error.message}` })
  }, [workspaceId, canvasId, applyCanvas, mergeSummary, setActionState])
}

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
  const frame = useCanvasFrame({
    workspaceId,
    canvas: collection.canvas,
    canWrite,
    busy,
    setBusy,
    applyCanvas: collection.applyCanvas,
    mergeSummary: collection.mergeSummary,
    setActionState: collection.setActionState,
  })

  const handleRefresh = (): Promise<void> => refreshCollection(busy, setBusy, collection)
  const handleSelect = (canvasId: string): Promise<void> => selectCollection(busy, collection, canvasId)
  const reloadCanvas = useCanvasReload(workspaceId, collection.canvas?.id ?? null, collection)

  return {
    busy,
    activeWorkspace,
    canWrite,
    collection,
    imported,
    editor,
    exported,
    frame,
    handleRefresh,
    handleSelect,
    reloadCanvas,
  }
}

export type CanvasWorkspaceController = ReturnType<typeof useCanvasWorkspace>
