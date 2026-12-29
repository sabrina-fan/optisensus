'use client'

import { AppShell, type ShellWorkspaceGroup } from '@optisensus/ui'
import { WORKBENCH_BRAND, SHELL_OFFLINE_COPY } from '../../../lib/shell-config.ts'
import { WorkbenchShell } from '../../workbench/WorkbenchShell.tsx'
import { workbenchNavigationKey } from '../../../lib/shell-navigation.ts'
import { DirectorEntry, type OpenDirector } from '../../ic-005/director-lab/CanvasDirectors.tsx'
import { useEffect, useState, useRef, type RefObject } from 'react'
import { BoardDeriveScope } from './BoardDerive.tsx'
import { CanvasStudio } from './CanvasStudio.tsx'
import { CanvasSources } from './BoardTools.tsx'
import { CanvasBoard } from './CanvasBoard.tsx'
import type { BusyState, CanvasProjectOption, CanvasWorkspaceOption } from './canvas-archive-model.ts'
import { useCanvasWorkspace, type CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { CanvasCollection } from './use-canvas-collection.ts'
import type { CanvasImport } from './use-canvas-import.ts'
import { CanvasArchiveHeader, CanvasToolbar } from './CanvasArchiveToolbar.tsx'
import { CanvasManagement } from './CanvasManagement.tsx'
import { ArchiveImportPanel, CanvasListPanel } from './CanvasArchiveSidebar.tsx'
import { CanvasDetailArea } from './CanvasArchiveDetail.tsx'
import { BundleShelf, useBundleCatalog } from './BundleShelf.tsx'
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

function CanvasWorkspaceBody(props: CanvasArchiveWorkspaceProps & { controller: CanvasWorkspaceController }) {
  const { workspaceId, controller } = props
  const director = useRef<OpenDirector | null>(null)
  const catalog = useBundleCatalog(workspaceId)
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
        <DirectorEntry.Provider value={director}>
          <CanvasStudio
            activeId={active?.id}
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
  const controller = useCanvasWorkspace(props)
  const { canvas, canvases } = controller.collection
  const current = canvas?.id
  const first = canvases[0]?.id
  useEffect(() => {
    // A legacy workspace URL opens its first draft. Preserve a deliberate switch on refresh.
    if (props.canvasId || !current) return
    const url = new URL(window.location.href)
    if (!url.searchParams.has('workspaceId')) return
    if (current === first && !url.searchParams.has('canvasId')) return
    url.searchParams.set('canvasId', current)
    window.history.replaceState(window.history.state, '', url)
  }, [props.canvasId, current, first])
  return <CanvasWorkspaceBody {...props} controller={controller} />
}

type DirectorProps = {
  controller: CanvasWorkspaceController
  focusAfterCreate: RefObject<boolean>
}

function ShelfDirector({
  controller,
  catalog,
}: {
  controller: CanvasWorkspaceController
  catalog: ReturnType<typeof useBundleCatalog>
}) {
  const { focusAfterCreate, canWrite: allowed } = catalog
  const { collection, canWrite, busy } = controller
  const { canvases, listLoading, detailLoading, listError } = collection
  if (!canWrite || !allowed) return <p>进入导演台需要画布编辑权限。</p>
  if (listLoading || detailLoading || busy !== null) return <p role="status">正在准备画布…</p>
  if (listError) return <p>画布列表加载失败，请先刷新列表。</p>
  if (!collection.canvas && !canvases.length)
    return <CreateForDirector controller={controller} focusAfterCreate={focusAfterCreate} />
  const canvas = currentCanvas(collection)
  if (!canvas) return <SelectForDirector />
  return <DirectorLink controller={controller} canvas={canvas} focusAfterCreate={focusAfterCreate} />
}

function CreateForDirector({ controller, focusAfterCreate }: DirectorProps) {
  const { collection } = controller
  return (
    <div>
      {collection.actionState.state === 'error' ? (
        <p role="alert">{collection.actionState.message}</p>
      ) : (
        <p>新建画布后即可进入导演台。</p>
      )}
      <button
        type="button"
        className="os-button os-button--secondary"
        onClick={() => {
          focusAfterCreate.current = true
          controller.manage({ kind: 'create' })
        }}
      >
        新建空白画布
      </button>
    </div>
  )
}
function SelectForDirector() {
  return (
    <div>
      <p>请从作品列表选择可编辑的画布。</p>
      <button
        type="button"
        className="os-button os-button--secondary"
        onClick={(event) => {
          const library = event.currentTarget.closest('#canvas-library')
          library?.querySelector<HTMLButtonElement>('button[data-canvas-id]')?.focus()
        }}
      >
        选择画布
      </button>
    </div>
  )
}
function DirectorLink({
  controller,
  canvas,
  focusAfterCreate,
}: DirectorProps & { canvas: NonNullable<CanvasCollection['canvas']> }) {
  const { editor, imported, collection } = controller
  const keepDraft =
    editor.nameDraft !== canvas.name ||
    editor.backgroundDraft !== canvas.document.backgroundMode ||
    editor.viewportKDraft !== String(canvas.document.viewport.k) ||
    !!imported.selectedFile
  const query = new URLSearchParams({ workspaceId: collection.workspaceId, canvasId: canvas.id })
  return (
    <div>
      <p>当前画布「{canvas.name}」</p>
      <a
        className="os-button os-button--secondary"
        ref={(el) => {
          if (el && focusAfterCreate.current) {
            focusAfterCreate.current = false
            el.focus()
          }
        }}
        href={'/ic-005/director-lab?' + query}
        target={keepDraft ? '_blank' : undefined}
        rel="noopener"
      >
        查看导演台{keepDraft ? '（新标签页）' : ''}
      </a>
    </div>
  )
}

function currentCanvas({ canvases, canvas, selectedId, actionState }: CanvasCollection) {
  if (actionState.state === 'error' || !canvas || selectedId !== canvas.id) return
  if (canvas.status !== 'active' || canvas.deletedAt !== null) return
  const listed = canvases.find((item) => item.id === canvas.id)
  return listed?.status === 'active' && listed.deletedAt === null ? canvas : undefined
}

function CanvasLibrary(
  props: CanvasArchiveWorkspaceProps & {
    controller: CanvasWorkspaceController
    dirty: boolean
    catalog: ReturnType<typeof useBundleCatalog>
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
        catalog={props.catalog}
        director={!dirty && <ShelfDirector controller={controller} catalog={props.catalog} />}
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
