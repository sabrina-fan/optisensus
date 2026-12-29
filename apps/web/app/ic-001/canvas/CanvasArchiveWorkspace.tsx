'use client'

import { AppShell, type ShellWorkspaceGroup } from '@optisensus/ui'
import { WORKBENCH_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { WorkbenchShell } from '../../workbench/WorkbenchShell.tsx'
import { workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import { useEffect, useState } from 'react'
import { BoardDeriveScope } from './BoardDerive.tsx'
import { CanvasStudio } from './CanvasStudio.tsx'
import { CanvasBoard } from './CanvasBoard.tsx'
import type { BusyState, CanvasProjectOption, CanvasWorkspaceOption } from './canvas-archive-model.ts'
import { useCanvasWorkspace, type CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { CanvasCollection } from './use-canvas-collection.ts'
import type { CanvasImport } from './use-canvas-import.ts'
import { CanvasArchiveHeader, CanvasToolbar } from './CanvasArchiveToolbar.tsx'
import { CanvasManagement } from './CanvasManagement.tsx'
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

function CanvasMain({
  workspaceId,
  projects,
  controller,
}: {
  workspaceId: string
  projects: readonly CanvasProjectOption[]
  controller: CanvasWorkspaceController
}) {
  const { canWrite, busy, collection, editor, exported, frame } = controller
  return (
    <section
      id="canvas-project-tools"
      role="region"
      data-studio-section
      tabIndex={-1}
      aria-label="节点工具"
      className={styles.mainColumn}
    >
      <CanvasDetailArea
        detailLoading={collection.detailLoading}
        canvas={collection.canvas}
        workspaceId={workspaceId}
        projects={projects}
        onDepthSettled={controller.reloadCanvas}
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

function CanvasPanels(
  props: CanvasArchiveWorkspaceProps & {
    controller: CanvasWorkspaceController
    dirty: boolean
    browsing: boolean
  },
) {
  const { controller, dirty, workspaceId, browsing } = props
  const active = controller.collection.canvas
  const projects = controller.activeWorkspace?.projects ?? emptyProjects
  return (
    <>
      <CanvasLibrary {...props} dirty={dirty} projects={projects} />
      <div className={styles.content} inert={dirty}>
        {browsing && !controller.collection.detailLoading ? (
          <CanvasArchiveHeader />
        ) : (
          <CanvasMain workspaceId={workspaceId} projects={projects} controller={controller} />
        )}
        {!active && <CanvasManagement state={controller} />}
      </div>
    </>
  )
}

function CanvasWorkspaceBody(props: CanvasArchiveWorkspaceProps & { controller: CanvasWorkspaceController }) {
  const { workspaceId, controller } = props
  const [dirty, changed] = useState(false)
  const active = controller.collection.canvas
  const browsing = !active && controller.collection.canvases.length > 0
  const [layers, setLayers] = useState<HTMLDivElement | null>(null)
  const content = (
    <div
      className={active ? styles.workspace : styles.start}
      data-testid="canvas-archive-workbench"
      data-catalogue={browsing}
      data-workspace-id={workspaceId}
      data-can-write={String(controller.canWrite)}
    >
      <BoardDeriveScope controller={controller} dirty={dirty}>
        <CanvasStudio
          activeId={active?.id}
          dirty={dirty}
          layerSlot={setLayers}
          library={<CanvasPanels {...props} dirty={dirty} browsing={browsing} />}
        >
          {active && (
            <CanvasBoard
              key={active.id + ':' + active.version}
              canvas={active}
              state={controller}
              changed={changed}
              layers={layers}
            />
          )}
        </CanvasStudio>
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
    // An empty target requests the catalogue without opening its first entry.
    canvasId: props.canvasId ?? '',
    workspaces: props.workspaces,
  })
  useCanvasVisit(props.workspaceId, props.canvasId, controller.collection)
  return <CanvasWorkspaceBody {...props} controller={controller} />
}

function useCanvasVisit(workspace: string, requested: string | undefined, collection: CanvasCollection) {
  const { canvas, canvases, selectedId, selectCanvas, listLoading, actionState } = collection
  const current = canvas?.id
  const key = 'ic:recent-canvas:' + workspace
  useEffect(() => {
    if (!current) return
    if (!requested) {
      const url = new URL(window.location.href)
      url.searchParams.set('workspaceId', workspace)
      url.searchParams.set('canvasId', current)
      window.history.replaceState(window.history.state, '', url)
    }
    try {
      sessionStorage.setItem(key, current)
    } catch {
      /* Storage may be disabled. */
    }
  }, [current, key, workspace, requested])
  const canResume =
    !requested && !listLoading && !selectedId && actionState.state !== 'error' && canvases.length === 1
  useEffect(() => {
    if (!canResume) return
    const only = canvases[0]
    if (!only || only.status !== 'active' || only.deletedAt) return
    try {
      if (sessionStorage.getItem(key) === only.id) void selectCanvas(only.id)
    } catch {
      /* Keep the catalogue open without a known previous selection. */
    }
  }, [canResume, canvases, key, selectCanvas])
}

function CanvasLibrary(
  props: CanvasArchiveWorkspaceProps & {
    controller: CanvasWorkspaceController
    dirty: boolean
    projects: readonly CanvasProjectOption[]
  },
) {
  const { workspaces, workspaceId, onWorkspaceChange, controller, dirty, projects } = props
  const { collection, imported } = controller
  return (
    <div
      id="canvas-library"
      data-studio-section
      tabIndex={-1}
      aria-label="画布库"
      role="region"
      inert={dirty}
    >
      {(collection.canvas || !collection.canvases.length) && <CanvasArchiveHeader />}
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
      <CanvasSidebar
        canWrite={controller.canWrite}
        busy={controller.busy}
        collection={collection}
        imported={imported}
        onSelect={controller.handleSelect}
      />
    </div>
  )
}
