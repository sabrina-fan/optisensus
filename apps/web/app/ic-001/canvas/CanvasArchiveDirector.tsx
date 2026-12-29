'use client'

import type { RefObject } from 'react'
import type { CanvasCollection } from './use-canvas-collection.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'

type DirectorProps = {
  controller: CanvasWorkspaceController
  focusAfterCreate: RefObject<boolean>
}

type DirectorCatalog = {
  canWrite: boolean
  focusAfterCreate: RefObject<boolean>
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

export function ShelfDirector({
  controller,
  catalog,
}: {
  controller: CanvasWorkspaceController
  catalog: DirectorCatalog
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
