import { useCallback, useState } from 'react'
import type { CanvasInteractions, CanvasTool } from './use-canvas-interactions.ts'
import { useCanvasInteractions } from './use-canvas-interactions.ts'
import { useCanvasShortcuts } from './use-canvas-shortcuts.ts'
import { useCanvasClipboard, type CanvasClipboardController } from './use-canvas-clipboard.ts'
import { useCanvasViewportActions, type CanvasViewportActions } from './use-canvas-viewport-actions.ts'
import { useCanvasWorkspace, type CanvasWorkspace } from './use-canvas-workspace.ts'
import { useSpaceHeld } from './use-space-held.ts'

type CanvasLabSession = {
  workspace: CanvasWorkspace
  tool: CanvasTool
  setTool: (tool: CanvasTool) => void
  minimapOpen: boolean
  toggleMinimap: () => void
  shortcutsOpen: boolean
  toggleShortcuts: () => void
  interactions: CanvasInteractions
  resetWorkspace: () => void
  handleEscape: () => void
}

function useCanvasLabSession(): CanvasLabSession {
  const workspace = useCanvasWorkspace()
  const [tool, setTool] = useState<CanvasTool>('select')
  const [minimapOpen, setMinimapOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const spaceHeld = useSpaceHeld()
  const interactions = useCanvasInteractions({
    tool,
    spaceHeld,
    getDocument: workspace.getDocument,
    getSelection: workspace.getSelection,
    setSelection: workspace.setSelection,
    replaceDocument: workspace.replaceDocument,
    commitSnapshot: workspace.commitSnapshot,
  })
  const { reset, clearSelection } = workspace
  const resetWorkspace = useCallback(() => {
    reset()
    setTool('select')
    setMinimapOpen(false)
    setShortcutsOpen(false)
  }, [reset])
  const handleEscape = useCallback(() => {
    setShortcutsOpen(false)
    clearSelection()
  }, [clearSelection])
  const toggleMinimap = useCallback(() => setMinimapOpen((open) => !open), [])
  const toggleShortcuts = useCallback(() => setShortcutsOpen((open) => !open), [])
  return {
    workspace,
    tool,
    setTool,
    minimapOpen,
    toggleMinimap,
    shortcutsOpen,
    toggleShortcuts,
    interactions,
    resetWorkspace,
    handleEscape,
  }
}

type CanvasLabActions = {
  clipboard: CanvasClipboardController
  viewportActions: CanvasViewportActions
}

function useCanvasLabActions(session: CanvasLabSession): CanvasLabActions {
  const { workspace, interactions } = session
  const clipboard = useCanvasClipboard({
    surfaceRef: interactions.surfaceRef,
    getDocument: workspace.getDocument,
    copySelection: workspace.copySelection,
    pasteSelection: workspace.pasteSelection,
    addText: workspace.addText,
    addMedia: workspace.addMedia,
  })
  const viewportActions = useCanvasViewportActions({
    surfaceRef: interactions.surfaceRef,
    getDocument: workspace.getDocument,
    replaceDocument: workspace.replaceDocument,
  })
  useCanvasShortcuts({
    onUndo: workspace.undo,
    onRedo: workspace.redo,
    onSelectAll: workspace.selectAll,
    onGroup: workspace.groupSelection,
    onDelete: workspace.deleteSelection,
    onEscape: session.handleEscape,
    onCopy: clipboard.handleCopyEvent,
    onPaste: clipboard.handlePasteEvent,
  })
  return { clipboard, viewportActions }
}

export type CanvasLabController = CanvasLabSession & CanvasLabActions

export function useCanvasLabController(): CanvasLabController {
  const session = useCanvasLabSession()
  const actions = useCanvasLabActions(session)
  return { ...session, ...actions }
}
