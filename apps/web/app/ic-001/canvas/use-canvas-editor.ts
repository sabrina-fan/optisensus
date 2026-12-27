'use client'

import { useEffect, useState } from 'react'
import { renameCanvas, saveCanvasDocument } from '../../../lib/canvas-archive-client.ts'
import type {
  CanvasBackgroundMode,
  CanvasDocument,
  CanvasPersonalImport,
  CanvasProject,
} from '../../../lib/canvas-archive-types.ts'
import type { ActionState, BusyState } from './canvas-archive-model.ts'

type EditorOptions = {
  workspaceId: string
  canvas: CanvasProject | null
  canWrite: boolean
  busy: BusyState
  setBusy: (value: BusyState) => void
  applyCanvas: (project: CanvasProject) => void
  mergeSummary: (project: CanvasProject) => void
  setActionState: (state: ActionState) => void
}

async function renameProject(options: EditorOptions, nameDraft: string): Promise<void> {
  const { workspaceId, canvas, canWrite, busy, setBusy, applyCanvas, mergeSummary, setActionState } = options
  if (!canvas || !canWrite || busy !== null) return
  const nextName = nameDraft.trim()
  if (nextName.length === 0) {
    setActionState({ state: 'error', message: '画布名称不能为空' })
    return
  }
  setBusy('rename')
  try {
    const result = await renameCanvas(workspaceId, canvas.id, canvas.version, nextName)
    if (!result.ok) {
      setActionState({ state: 'error', message: result.error.message })
      return
    }
    applyCanvas(result.value)
    mergeSummary(result.value)
    setActionState({
      state: 'success',
      message: `已重命名为「${result.value.name}」，当前版本 v${result.value.version}`,
    })
  } finally {
    setBusy(null)
  }
}

async function saveProject(
  options: EditorOptions,
  viewportKDraft: string,
  backgroundDraft: CanvasBackgroundMode,
  board?: CanvasDocument,
  imports?: readonly CanvasPersonalImport[],
): Promise<void> {
  const { workspaceId, canvas, canWrite, busy, setBusy, applyCanvas, mergeSummary, setActionState } = options
  if (!canvas || !canWrite || busy !== null) return
  const nextK = Number(viewportKDraft)
  if (!Number.isFinite(nextK) || nextK <= 0) {
    setActionState({ state: 'error', message: '视口缩放必须为正数' })
    return
  }
  setBusy('save')
  try {
    const nextDocument: CanvasDocument = board ?? {
      ...canvas.document,
      backgroundMode: backgroundDraft,
      viewport: { ...canvas.document.viewport, k: nextK },
    }
    const result = await saveCanvasDocument(workspaceId, canvas.id, canvas.version, nextDocument, imports)
    if (!result.ok) {
      setActionState({ state: 'error', message: result.error.message })
      return
    }
    applyCanvas(result.value)
    mergeSummary(result.value)
    setActionState({
      state: 'success',
      message: `已保存画布文档，当前版本 v${result.value.version}`,
    })
  } finally {
    setBusy(null)
  }
}

export function useCanvasEditor(options: EditorOptions) {
  const { canvas } = options
  const [nameDraft, setNameDraft] = useState('')
  const [viewportKDraft, setViewportKDraft] = useState('1')
  const [backgroundDraft, setBackgroundDraft] = useState<CanvasBackgroundMode>('lines')

  useEffect(() => {
    if (!canvas) return
    setNameDraft(canvas.name)
    setViewportKDraft(String(canvas.document.viewport.k))
    setBackgroundDraft(canvas.document.backgroundMode)
  }, [canvas])

  return {
    nameDraft,
    setNameDraft,
    viewportKDraft,
    setViewportKDraft,
    backgroundDraft,
    setBackgroundDraft,
    handleRename: () => renameProject(options, nameDraft),
    saveBoard: (board: CanvasDocument, imports?: readonly CanvasPersonalImport[]) =>
      saveProject(options, String(board.viewport.k), board.backgroundMode, board, imports),
    handleSave: () => saveProject(options, viewportKDraft, backgroundDraft),
  }
}

export type CanvasEditor = ReturnType<typeof useCanvasEditor>
