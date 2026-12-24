'use client'

import type { BusyState, CanvasWorkspaceOption } from './canvas-archive-model.ts'
import { useCanvasWorkspace, type CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { CanvasCollection } from './use-canvas-collection.ts'
import type { CanvasEditor } from './use-canvas-editor.ts'
import type { CanvasExport } from './use-canvas-export.ts'
import type { CanvasFrame } from './use-canvas-frame.ts'
import type { CanvasImport } from './use-canvas-import.ts'
import { CanvasArchiveHeader, CanvasToolbar } from './CanvasArchiveToolbar.tsx'
import { ArchiveImportPanel, CanvasListPanel } from './CanvasArchiveSidebar.tsx'
import { CanvasDetailArea } from './CanvasArchiveDetail.tsx'
import styles from './CanvasArchive.module.css'

export type CanvasArchiveWorkspaceProps = {
  workspaces: readonly CanvasWorkspaceOption[]
  workspaceId: string
  onWorkspaceChange: (workspaceId: string) => void
}

function CanvasSidebar(props: {
  canWrite: boolean
  busy: BusyState
  collection: CanvasCollection
  imported: CanvasImport
  onSelect: (canvasId: string) => void | Promise<void>
}) {
  const { canWrite, busy, collection, imported, onSelect } = props
  return (
    <aside className={styles.sidebar}>
      <CanvasListPanel
        canvases={collection.canvases}
        selectedId={collection.selectedId}
        listLoading={collection.listLoading}
        busy={busy}
        onSelect={onSelect}
      />
      <ArchiveImportPanel
        canWrite={canWrite}
        busy={busy}
        selectedFile={imported.selectedFile}
        fileInputRef={imported.fileInputRef}
        importStatus={imported.importStatus}
        onFileChange={imported.handleFileChange}
        onImport={imported.handleImport}
      />
    </aside>
  )
}

function CanvasMain(props: {
  canWrite: boolean
  busy: BusyState
  collection: CanvasCollection
  editor: CanvasEditor
  exported: CanvasExport
  frame: CanvasFrame
}) {
  const { canWrite, busy, collection, editor, exported, frame } = props
  return (
    <section className={styles.mainColumn}>
      <CanvasDetailArea
        detailLoading={collection.detailLoading}
        canvas={collection.canvas}
        canWrite={canWrite}
        busy={busy}
        actionState={collection.actionState}
        editor={editor}
        exported={exported}
        frame={frame}
      />
    </section>
  )
}

function CanvasWorkspaceBody(props: CanvasArchiveWorkspaceProps & { controller: CanvasWorkspaceController }) {
  const { workspaces, workspaceId, onWorkspaceChange, controller } = props
  const { collection, imported, editor, exported, frame } = controller
  return (
    <main
      className={styles.page}
      data-testid="canvas-archive-workbench"
      data-workspace-id={workspaceId}
      data-can-write={String(controller.canWrite)}
    >
      <CanvasArchiveHeader />
      <CanvasToolbar
        workspaces={workspaces}
        workspaceId={workspaceId}
        onWorkspaceChange={onWorkspaceChange}
        state={controller}
      />
      {collection.listError ? (
        <p className={styles.errorBanner} role="alert" data-testid="canvas-list-error">
          {collection.listError}
        </p>
      ) : null}
      <div className={styles.layout}>
        <CanvasSidebar
          canWrite={controller.canWrite}
          busy={controller.busy}
          collection={collection}
          imported={imported}
          onSelect={controller.handleSelect}
        />
        <CanvasMain
          canWrite={controller.canWrite}
          busy={controller.busy}
          collection={collection}
          editor={editor}
          exported={exported}
          frame={frame}
        />
      </div>
    </main>
  )
}

export function CanvasArchiveWorkspace(props: CanvasArchiveWorkspaceProps) {
  const controller = useCanvasWorkspace({
    workspaceId: props.workspaceId,
    workspaces: props.workspaces,
  })
  return (
    <CanvasWorkspaceBody
      workspaces={props.workspaces}
      workspaceId={props.workspaceId}
      onWorkspaceChange={props.onWorkspaceChange}
      controller={controller}
    />
  )
}
