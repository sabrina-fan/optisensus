import type { SelectionClipboard } from './editing.ts'
import type { CanvasLabDocument, CanvasLabSnapshot, CanvasMediaImport, Point } from './model.ts'
import { useCanvasPersistence } from './use-canvas-persistence.ts'
import { useCanvasWorkspaceActions, type CanvasWorkspaceActions } from './use-canvas-workspace-actions.ts'
import {
  useCanvasWorkspaceCore,
  type CanvasActionResult,
  type CanvasLabStatus,
} from './use-canvas-workspace-core.ts'

export type CanvasWorkspace = CanvasWorkspaceActions & {
  document: CanvasLabDocument
  hydrated: boolean
  selection: ReadonlySet<string>
  canUndo: boolean
  canRedo: boolean
  status: CanvasLabStatus
  getDocument: () => CanvasLabDocument
  getSelection: () => ReadonlySet<string>
  setSelection: (next: ReadonlySet<string>) => void
  replaceDocument: (next: CanvasLabDocument) => void
  commitSnapshot: (previous: CanvasLabSnapshot, next: CanvasLabDocument) => void
  addText: (text: string, center: Point) => CanvasActionResult
  addMedia: (items: readonly CanvasMediaImport[], center: Point) => CanvasActionResult
  copySelection: () => SelectionClipboard | null
  pasteSelection: (clipboard: SelectionClipboard, center: Point) => boolean
}

export function useCanvasWorkspace(): CanvasWorkspace {
  const core = useCanvasWorkspaceCore()
  useCanvasPersistence(core)
  const actions = useCanvasWorkspaceActions(core)
  return {
    document: core.document,
    hydrated: core.hydrated,
    selection: core.selection,
    canUndo: core.history.past.length > 0,
    canRedo: core.history.future.length > 0,
    status: core.status,
    getDocument: core.getDocument,
    getSelection: core.getSelection,
    setSelection: core.setSelection,
    replaceDocument: core.replaceDocument,
    commitSnapshot: core.commitSnapshot,
    ...actions,
  }
}
