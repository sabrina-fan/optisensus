'use client'

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { summaryOf } from './canvas-archive-model.ts'
import { type CanvasOperation, manageCanvas, openCanvas } from '../../../lib/canvas-archive-client.ts'
import type { CanvasWorkspaceOption, BusyState } from './canvas-archive-model.ts'
import { useCanvasCollection } from './use-canvas-collection.ts'
import { useCanvasEditor } from './use-canvas-editor.ts'
import { useCanvasExport } from './use-canvas-export.ts'
import { useCanvasFrame } from './use-canvas-frame.ts'
import { useCanvasImport } from './use-canvas-import.ts'

type Collection = ReturnType<typeof useCanvasCollection>

async function refreshCollection(
  busy: BusyState,
  setBusy: (value: BusyState) => void,
  collection: Collection,
): Promise<void> {
  if (busy !== null) return
  setBusy('refresh')
  try {
    await collection.refresh()
  } finally {
    setBusy(null)
  }
}

async function selectCollection(busy: BusyState, collection: Collection, canvasId: string): Promise<void> {
  if (busy !== null) return
  await collection.selectCanvas(canvasId, collection.mergeSummary)
}

function useCanvasReload(collection: Collection): () => Promise<void> {
  const { workspaceId, canvas, detailLoading, applyCanvas, mergeSummary, setActionState } = collection
  const active = useRef<{ canvas: CanvasProject; request: number } | null>(null)

  // 切换开始即失效。重开同一画布也属于新的选择，不能只比较画布 ID。
  useLayoutEffect(() => {
    if (!canvas || detailLoading) return
    active.current = { canvas, request: 0 }
    return () => {
      active.current = null
    }
  }, [workspaceId, canvas, detailLoading])

  return useCallback(async (): Promise<void> => {
    const selection = active.current
    if (!selection || selection.canvas !== canvas) return
    const request = ++selection.request
    const opened = await openCanvas(workspaceId, canvas.id)
    if (active.current !== selection || selection.request !== request) return
    if (opened.ok) {
      if (opened.value.id !== canvas.id || opened.value.version < canvas.version) return
      applyCanvas(opened.value)
      mergeSummary(opened.value)
      return
    }
    setActionState({ state: 'error', message: `画布刷新失败：${opened.error.message}` })
  }, [workspaceId, canvas, applyCanvas, mergeSummary, setActionState])
}

async function runManagement(
  collection: Collection,
  action: CanvasOperation,
  setBusy: (value: BusyState) => void,
) {
  setBusy('manage')
  try {
    const result = await manageCanvas(collection.workspaceId, action)
    if (!result.ok) {
      collection.setActionState({ state: 'error', message: result.error.message })
      return
    }
    const project = result.value
    if (!('document' in project)) {
      collection.resetCanvas()
      collection.replaceSummaries((items) => items.filter((item) => item.id !== project.id))
      return
    }
    collection.replaceSummaries((items) => [summaryOf(project), ...items])
    collection.applyCanvas(project)
    collection.setActionState({ state: 'success', message: '已创建「' + project.name + '」' })
  } finally {
    setBusy(null)
  }
}

type WorkspaceOptions = {
  workspaceId: string
  canvasId?: string | undefined
  workspaces: readonly CanvasWorkspaceOption[]
}

export function useCanvasWorkspace(options: WorkspaceOptions) {
  const { workspaceId, workspaces } = options
  const [busy, setBusy] = useState<BusyState>(null)
  const activeWorkspace = workspaces.find((item) => item.id === workspaceId)
  const canWrite = activeWorkspace?.canWrite ?? false
  const collection = useCanvasCollection(workspaceId, options.canvasId)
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
  const reloadCanvas = useCanvasReload(collection)

  return {
    busy,
    setDeriving: (value: boolean) => setBusy(value ? 'derive' : null),
    activeWorkspace,
    canWrite,
    collection,
    imported,
    editor,
    exported,
    frame,
    manage: (action: CanvasOperation) => {
      if (canWrite && busy === null && !collection.detailLoading && !collection.listLoading)
        void runManagement(collection, action, setBusy)
    },
    handleRefresh,
    handleSelect,
    reloadCanvas,
  }
}

export type CanvasWorkspaceController = ReturnType<typeof useCanvasWorkspace>
