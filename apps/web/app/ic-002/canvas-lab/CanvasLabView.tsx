'use client'

import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
import { ClipboardPanel } from './ClipboardPanel.tsx'
import { CanvasLabFooter, CanvasLabHeader } from './CanvasLabChrome.tsx'
import { CanvasSurface } from './CanvasSurface.tsx'
import { CanvasToolbar } from './CanvasToolbar.tsx'
import { ShortcutHints } from './ShortcutHints.tsx'
import { metadataString, type CanvasLabDocument } from './model.ts'
import type { CanvasLabController } from './use-canvas-lab-controller.ts'
import styles from './CanvasLab.module.css'

function canGroupSelection(document: CanvasLabDocument, selection: ReadonlySet<string>): boolean {
  const selectedNodes = document.nodes.filter((node) => selection.has(node.id))
  const eligible =
    selectedNodes.length >= 2 &&
    selectedNodes.every((node) => node.type !== 'group' && metadataString(node, 'groupId') === undefined)
  return eligible
}

export function CanvasLabView({ controller }: { controller: CanvasLabController }) {
  const { workspace, interactions, clipboard, viewportActions } = controller
  const { document, selection, canUndo, canRedo, status } = workspace
  return (
    <main className={styles.lab} data-testid="canvas-lab" data-ready={workspace.hydrated ? 'true' : 'false'}>
      <WorkspaceLayout
        variant="canvas"
        label="节点画布"
        toolbar={
          <header className={styles.tools}>
            <CanvasLabHeader />
            <CanvasToolbar
              document={document}
              selectionSize={selection.size}
              tool={controller.tool}
              canUndo={canUndo}
              canRedo={canRedo}
              canGroup={canGroupSelection(document, selection)}
              onToolChange={controller.setTool}
              onUndo={workspace.undo}
              onRedo={workspace.redo}
              onGroup={workspace.groupSelection}
              onDelete={workspace.deleteSelection}
              onReset={controller.resetWorkspace}
            />
          </header>
        }
        actions={
          <footer className={styles.feedback}>
            <ClipboardPanel
              status={clipboard.status}
              onReadClipboard={clipboard.readClipboard}
              onImportFile={clipboard.importFile}
              onManualSubmit={clipboard.submitManualText}
            />
            <CanvasLabFooter status={status} />
          </footer>
        }
      >
        {controller.shortcutsOpen ? <ShortcutHints /> : null}
        <CanvasSurface
          document={document}
          selection={selection}
          interactions={interactions}
          minimapOpen={controller.minimapOpen}
          onToggleMinimap={controller.toggleMinimap}
          onViewportChange={viewportActions.handleViewportChange}
          onZoomScale={viewportActions.handleZoomScale}
          onResetViewport={viewportActions.handleResetViewport}
          onWheelZoom={viewportActions.handleWheelZoom}
          shortcutsOpen={controller.shortcutsOpen}
          onToggleShortcuts={controller.toggleShortcuts}
        />
      </WorkspaceLayout>
    </main>
  )
}
