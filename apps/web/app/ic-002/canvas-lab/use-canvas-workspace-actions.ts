import { useCallback, useRef } from 'react'
import type { SelectionClipboard } from './editing.ts'
import type { CanvasMediaImport, Point } from './model.ts'
import type { CanvasActionResult, CanvasWorkspaceCore } from './use-canvas-workspace-core.ts'
import {
  addWorkspaceMedia,
  addWorkspaceText,
  clearWorkspaceSelection,
  copyWorkspaceSelection,
  deleteWorkspaceSelection,
  groupWorkspaceSelection,
  pasteWorkspaceSelection,
  redoWorkspace,
  resetWorkspace,
  selectAllWorkspace,
  undoWorkspace,
} from './workspace-actions.ts'

export type CanvasWorkspaceActions = {
  undo: () => void
  redo: () => void
  selectAll: () => void
  clearSelection: () => void
  groupSelection: () => void
  deleteSelection: () => void
  addText: (text: string, center: Point) => CanvasActionResult
  addMedia: (items: readonly CanvasMediaImport[], center: Point) => CanvasActionResult
  copySelection: () => SelectionClipboard | null
  pasteSelection: (clipboard: SelectionClipboard, center: Point) => boolean
  reset: () => void
}

export function useCanvasWorkspaceActions(core: CanvasWorkspaceCore): CanvasWorkspaceActions {
  const coreRef = useRef(core)
  coreRef.current = core
  const undo = useCallback(() => undoWorkspace(coreRef.current), [])
  const redo = useCallback(() => redoWorkspace(coreRef.current), [])
  const selectAll = useCallback(() => selectAllWorkspace(coreRef.current), [])
  const clearSelection = useCallback(() => clearWorkspaceSelection(coreRef.current), [])
  const groupSelection = useCallback(() => groupWorkspaceSelection(coreRef.current), [])
  const deleteSelection = useCallback(() => deleteWorkspaceSelection(coreRef.current), [])
  const addText = useCallback(
    (text: string, center: Point) => addWorkspaceText(coreRef.current, text, center),
    [],
  )
  const addMedia = useCallback(
    (items: readonly CanvasMediaImport[], center: Point) => addWorkspaceMedia(coreRef.current, items, center),
    [],
  )
  const copySelection = useCallback(() => copyWorkspaceSelection(coreRef.current), [])
  const pasteSelection = useCallback(
    (clipboard: SelectionClipboard, center: Point) =>
      pasteWorkspaceSelection(coreRef.current, clipboard, center),
    [],
  )
  const reset = useCallback(() => resetWorkspace(coreRef.current), [])
  return {
    undo,
    redo,
    selectAll,
    clearSelection,
    groupSelection,
    deleteSelection,
    addText,
    addMedia,
    copySelection,
    pasteSelection,
    reset,
  }
}
