'use client'

import { AppShell, type ShellWorkspaceGroup } from '@optisensus/ui'
import { WORKBENCH_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { WorkbenchShell } from '../../workbench/WorkbenchShell.tsx'
import { workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import { DirectorEntry, type OpenDirector } from '../../ic-005/director-lab/CanvasDirectors.tsx'
import { useEffect, useLayoutEffect, useState, useRef, type RefObject } from 'react'
import { BoardDeriveScope } from './BoardDerive.tsx'
import { CanvasStudio } from './CanvasStudio.tsx'
import { CanvasSources } from './BoardTools.tsx'
import { CanvasBoard } from './CanvasBoard.tsx'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { CanvasProjectOption, CanvasWorkspaceOption } from './canvas-archive-model.ts'
import type { CanvasImport } from './use-canvas-import.ts'
import { useCanvasWorkspace, type CanvasWorkspaceController } from './use-canvas-workspace.ts'
import { CanvasArchiveHeader, CanvasToolbar } from './CanvasArchiveToolbar.tsx'
import { CanvasManagement } from './CanvasManagement.tsx'
import { CanvasArchiveSidebar } from './CanvasArchiveSidebar.tsx'
import { CanvasArchiveActionBoundary, useCanvasActionGate } from './CanvasArchiveControl.tsx'
import { CanvasDetailArea } from './CanvasArchiveDetail.tsx'
import { ShelfDirector } from './CanvasArchiveDirector.tsx'
import { BundleShelf, useBundleCatalog } from './BundleShelf.tsx'
import styles from './CanvasArchive.module.css'

type CanvasArchiveWorkspaceProps = {
  workspaces: readonly CanvasWorkspaceOption[]
  workspaceId: string
  navigation?: readonly ShellWorkspaceGroup[] | undefined
  canvasId?: string | undefined
  onWorkspaceChange: (workspaceId: string) => void
}

type WorkspaceBodyProps = CanvasArchiveWorkspaceProps & {
  controller: CanvasWorkspaceController
  libraryRef: RefObject<HTMLDivElement | null>
  onSelect: (canvasId: string) => void | Promise<void>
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
  props: WorkspaceBodyProps & {
    dirty: boolean
    browsing: boolean
    catalog: ReturnType<typeof useBundleCatalog>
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

function editingHref({ navigation, workspaceId }: CanvasArchiveWorkspaceProps) {
  const group = navigation?.find((item) => item.id === workspaceId)
  return group?.workbenches.find((item) => item.key === workbenchNavigationKey(workspaceId, 'cy'))?.href
}

function CanvasWorkspaceSurface({
  props,
  controller,
  director,
  catalog,
  dirty,
  changed,
  layers,
  setLayers,
  active,
  browsing,
}: {
  props: WorkspaceBodyProps
  controller: CanvasWorkspaceController
  director: RefObject<OpenDirector | null>
  catalog: ReturnType<typeof useBundleCatalog>
  dirty: boolean
  changed: (dirty: boolean) => void
  layers: HTMLDivElement | null
  setLayers: (layers: HTMLDivElement | null) => void
  active: CanvasProject | null
  browsing: boolean
}) {
  const { workspaceId } = props
  return (
    <div
      className={active ? styles.workspace : styles.start}
      data-testid="canvas-archive-workbench"
      data-catalogue={browsing}
      data-workspace-id={workspaceId}
      data-can-write={String(controller.canWrite)}
    >
      <BoardDeriveScope controller={controller} dirty={dirty}>
        <DirectorEntry.Provider value={director}>
          <CanvasStudio
            activeId={active?.id}
            sidePanel={active?.document.sidePanel}
            startInLibrary={!props.canvasId}
            dirty={dirty}
            layerSlot={setLayers}
            library={<CanvasPanels {...props} catalog={catalog} dirty={dirty} browsing={browsing} />}
          >
            {active && (
              <CanvasSources key={workspaceId + ':' + active.id} state={controller}>
                <CanvasBoard
                  key={active.id + ':' + active.version}
                  canvas={active}
                  cyHref={editingHref(props)}
                  state={controller}
                  changed={changed}
                  layers={layers}
                />
              </CanvasSources>
            )}
          </CanvasStudio>
        </DirectorEntry.Provider>
      </BoardDeriveScope>
    </div>
  )
}

function CanvasWorkspaceBody(props: WorkspaceBodyProps) {
  const { workspaceId, controller } = props
  const director = useRef<OpenDirector | null>(null)
  const catalog = useBundleCatalog(workspaceId)
  const [dirty, changed] = useState(false)
  const active = controller.collection.canvas
  const browsing = !active && controller.collection.canvases.length > 0
  const [layers, setLayers] = useState<HTMLDivElement | null>(null)
  const content = (
    <CanvasWorkspaceSurface
      props={props}
      controller={controller}
      director={director}
      catalog={catalog}
      dirty={dirty}
      changed={changed}
      layers={layers}
      setLayers={setLayers}
      active={active}
      browsing={browsing}
    />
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
  return (
    <CanvasArchiveActionBoundary>
      <CanvasWorkspaceRuntime {...props} />
    </CanvasArchiveActionBoundary>
  )
}

function CanvasWorkspaceRuntime(props: CanvasArchiveWorkspaceProps) {
  const controller = useCanvasWorkspace(props)
  const actionGate = useCanvasActionGate()
  const { canvas, canvases } = controller.collection
  const current = canvas?.id
  const first = canvases[0]?.id
  const libraryRef = useRef<HTMLDivElement | null>(null)
  const pendingScroll = useRef<{ canvasId: string; top: number } | null>(null)
  const selecting = useRef<{ canvasId: string; token: number } | null>(null)
  const selectedId = controller.collection.selectedId
  const detailLoading = controller.collection.detailLoading

  function handleSelect(canvasId: string) {
    if (controller.busy !== null || (detailLoading && selectedId === canvasId)) return
    if (selecting.current?.canvasId === canvasId) return
    const token = actionGate.beginSelection()
    if (token === null) return
    selecting.current = { canvasId, token }
    const scroller = libraryRef.current?.closest<HTMLElement>('[aria-label="画布浏览与工具"]')
    if (scroller) pendingScroll.current = { canvasId, top: scroller.scrollTop }
    return (async () => {
      try {
        await controller.handleSelect(canvasId)
      } finally {
        if (selecting.current?.token === token) selecting.current = null
        actionGate.endSelection(token)
      }
    })()
  }

  useLayoutEffect(() => {
    const pending = pendingScroll.current
    if (!pending || detailLoading) return
    if (selectedId !== pending.canvasId) {
      pendingScroll.current = null
      return
    }
    if (current === pending.canvasId) {
      const scroller = libraryRef.current?.closest<HTMLElement>('[aria-label="画布浏览与工具"]')
      if (scroller) scroller.scrollTop = pending.top
    }
    pendingScroll.current = null
  }, [current, selectedId, detailLoading])

  useEffect(() => {
    // A legacy workspace URL opens its first draft. Preserve a deliberate switch on refresh.
    if (props.canvasId || !current) return
    const url = new URL(window.location.href)
    if (!url.searchParams.has('workspaceId')) return
    if (current === first && !url.searchParams.has('canvasId')) return
    url.searchParams.set('canvasId', current)
    window.history.replaceState(window.history.state, '', url)
  }, [props.canvasId, current, first])
  return (
    <CanvasWorkspaceBody {...props} controller={controller} libraryRef={libraryRef} onSelect={handleSelect} />
  )
}

function useBundleCopy(imported: CanvasImport) {
  const actionGate = useCanvasActionGate()
  return async function copyBundle(load: () => Promise<File>) {
    if (!actionGate.beginAction()) return
    try {
      await imported.copyBundle(load)
    } finally {
      actionGate.endAction()
    }
  }
}

function CanvasLibrary(
  props: CanvasArchiveWorkspaceProps & {
    controller: CanvasWorkspaceController
    dirty: boolean
    catalog: ReturnType<typeof useBundleCatalog>
    projects: readonly CanvasProjectOption[]
    libraryRef: RefObject<HTMLDivElement | null>
    onSelect: (canvasId: string) => void | Promise<void>
  },
) {
  const { workspaces, workspaceId, onWorkspaceChange, controller, dirty, projects, libraryRef, onSelect } =
    props
  const { collection, imported } = controller
  const copyBundle = useBundleCopy(imported)

  return (
    <div
      ref={libraryRef}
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
        catalog={props.catalog}
        director={!dirty && <ShelfDirector controller={controller} catalog={props.catalog} />}
        workspace={workspaceId}
        projects={projects}
        disabled={!controller.canWrite || controller.busy !== null}
        copy={copyBundle}
      />
      {collection.listError ? (
        <p className={styles.errorBanner} role="alert" data-testid="canvas-list-error">
          {collection.listError}
        </p>
      ) : null}
      <CanvasArchiveSidebar
        detail={controller.activeWorkspace?.detail}
        canWrite={controller.canWrite}
        busy={controller.busy}
        collection={collection}
        imported={imported}
        onSelect={onSelect}
      />
    </div>
  )
}
