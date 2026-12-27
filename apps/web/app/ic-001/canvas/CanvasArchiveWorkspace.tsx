'use client'

import { AppShell, type ShellWorkspaceGroup } from '@optisensus/ui'
import { WORKBENCH_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { WorkbenchShell } from '../../workbench/WorkbenchShell.tsx'
import { workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import { useState } from 'react'
import { BoardDeriveScope } from './BoardDerive.tsx'
import { CanvasBoard } from './CanvasBoard.tsx'
import type { BusyState, CanvasProjectOption, CanvasWorkspaceOption } from './canvas-archive-model.ts'
import { useCanvasWorkspace, type CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { CanvasCollection } from './use-canvas-collection.ts'
import type { CanvasEditor } from './use-canvas-editor.ts'
import type { CanvasExport } from './use-canvas-export.ts'
import type { CanvasFrame } from './use-canvas-frame.ts'
import type { CanvasImport } from './use-canvas-import.ts'
import { CanvasArchiveHeader, CanvasToolbar } from './CanvasArchiveToolbar.tsx'
import { ArchiveImportPanel, CanvasListPanel } from './CanvasArchiveSidebar.tsx'
import { CanvasDetailArea } from './CanvasArchiveDetail.tsx'
import { BundleShelf } from './BundleShelf.tsx'
import styles from './CanvasArchive.module.css'

export type CanvasArchiveWorkspaceProps = {
  workspaces: readonly CanvasWorkspaceOption[]
  workspaceId: string
  navigation?: readonly ShellWorkspaceGroup[] | undefined
  canvasId?: string | undefined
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
  workspaceId: string
  projects: readonly CanvasProjectOption[]
  onDepthSettled: () => void | Promise<void>
  canWrite: boolean
  busy: BusyState
  collection: CanvasCollection
  editor: CanvasEditor
  exported: CanvasExport
  frame: CanvasFrame
}) {
  const { canWrite, busy, collection, editor, exported, frame } = props
  return (
    <section id="canvas-project-tools" tabIndex={-1} aria-label="节点工具" className={styles.mainColumn}>
      <CanvasDetailArea
        detailLoading={collection.detailLoading}
        canvas={collection.canvas}
        workspaceId={props.workspaceId}
        projects={props.projects}
        onDepthSettled={props.onDepthSettled}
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

const emptyProjects: readonly CanvasProjectOption[] = []

function CanvasWorkspaceBody(props: CanvasArchiveWorkspaceProps & { controller: CanvasWorkspaceController }) {
  const { workspaceId, controller } = props
  const [dirty, changed] = useState(false)
  const active = controller.collection.canvas
  const content = (
    <div
      className={styles.page}
      data-testid="canvas-archive-workbench"
      data-workspace-id={workspaceId}
      data-can-write={String(controller.canWrite)}
    >
      <BoardDeriveScope controller={controller} dirty={dirty}>
        {active && (
          <CanvasBoard
            key={active.id + ':' + active.version}
            canvas={active}
            state={controller}
            changed={changed}
          />
        )}
        <CanvasLibrary {...props} dirty={dirty} />
      </BoardDeriveScope>
    </div>
  )
  if (props.navigation)
    return (
      <WorkbenchShell
        navigation={props.navigation}
        activeKey={workbenchNavigationKey(workspaceId, 'ic')}
        mainClassName={styles.shell}
        signOutConfirmation={dirty ? '画布有未保存的修改。放弃修改并退出登录？' : undefined}
      >
        {content}
      </WorkbenchShell>
    )
  return (
    <AppShell brand={WORKBENCH_BRAND} offlineCopy={SHELL_OFFLINE_COPY} mainClassName={styles.shell}>
      {content}
    </AppShell>
  )
}

export function CanvasArchiveWorkspace(props: CanvasArchiveWorkspaceProps) {
  const controller = useCanvasWorkspace({
    workspaceId: props.workspaceId,
    canvasId: props.canvasId,
    workspaces: props.workspaces,
  })
  return <CanvasWorkspaceBody {...props} controller={controller} />
}

function CanvasLibrary(
  props: CanvasArchiveWorkspaceProps & { controller: CanvasWorkspaceController; dirty: boolean },
) {
  const { workspaces, workspaceId, onWorkspaceChange, controller, dirty } = props
  const { collection, imported, editor, exported, frame } = controller
  const projects = workspaces.find((w) => w.id === workspaceId)?.projects ?? emptyProjects
  return (
    <div id="canvas-library" tabIndex={-1} aria-label="画布库" role="region" inert={dirty}>
      <CanvasArchiveHeader />
      {props.canvasId && !collection.canvas && (
        <a className={styles.button} href={'/ic-001/canvas?workspaceId=' + encodeURIComponent(workspaceId)}>
          返回画布库
        </a>
      )}
      <CanvasToolbar
        workspaces={workspaces}
        workspaceId={workspaceId}
        onWorkspaceChange={onWorkspaceChange}
        state={controller}
      />
      <BundleShelf
        workspace={workspaceId}
        projects={projects}
        disabled={!controller.canWrite || controller.busy !== null}
        copy={imported.copyBundle}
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
          workspaceId={workspaceId}
          projects={projects}
          onDepthSettled={controller.reloadCanvas}
          canWrite={controller.canWrite}
          busy={controller.busy}
          collection={collection}
          editor={editor}
          exported={exported}
          frame={frame}
        />
      </div>
    </div>
  )
}
