'use client'

import { PromptStart } from './PromptStart.tsx'
import { CanvasManifest, HistoryImportLink } from '../../ic-001/canvas/CanvasManifest.tsx'
import { CanvasBatch } from '../../ic-001/canvas/CanvasBatch.tsx'
import { ArchiveImportPanel } from '../../ic-001/canvas/CanvasArchiveSidebar.tsx'
import { useCanvasImport } from '../../ic-001/canvas/use-canvas-import.ts'
import type { BusyState } from '../../ic-001/canvas/canvas-archive-model.ts'
import { useState } from 'react'
import { manageCanvas } from '../../../lib/canvas-archive-client.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { UpdatedTime } from '../[workbench]/StudioEntries.tsx'
import { workspaceTools } from '../[workbench]/project-links.ts'
import { CanvasLayoutPreview } from './CanvasLayoutPreview.tsx'
import { useRecentCanvases } from './useRecentCanvases.ts'
import styles from './library.module.css'

function NewCanvas({ workspaceId }: { workspaceId: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function create() {
    if (busy) return
    setBusy(true)
    setError('')
    const result = await manageCanvas(workspaceId, { kind: 'create' })
    if (!result.ok) {
      setError(result.error.message)
      setBusy(false)
      return
    }
    window.location.assign(
      '/ic-001/canvas?' + new URLSearchParams({ workspaceId, canvasId: result.value.id }),
    )
  }
  return (
    <>
      <button
        type="button"
        className="os-button os-button--primary"
        disabled={busy}
        onClick={() => void create()}
      >
        {busy ? '正在创建…' : '新建画布'}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  )
}

export function IcStart({ detail }: { detail: WorkbenchDetail }) {
  const workspaceId = detail.workspace.id
  const catalog = useRecentCanvases(workspaceId)
  return (
    <section className={styles.library} aria-label="我的画布">
      <nav aria-label="画布创作">
        {workspaceTools('ic', workspaceId).map(({ href, label, primary }) =>
          primary ? (
            <a key={href} data-testid="ic-start" href={href}>
              {detail.canWrite ? '打开画布项目' : '查看画布项目'}
            </a>
          ) : (
            <a key={href} href={href}>
              {label}
            </a>
          ),
        )}
        {detail.canWrite && Array.isArray(catalog.recent) && <NewCanvas workspaceId={workspaceId} />}
      </nav>
      {detail.canWrite && Array.isArray(catalog.recent) && <PromptStart workspaceId={workspaceId} />}
      <section aria-label="最近画布">
        <h2>我的画布</h2>
        <CanvasList key={workspaceId} {...catalog} detail={detail} />
      </section>
    </section>
  )
}

function CanvasList({
  recent,
  reload,
  detail,
}: ReturnType<typeof useRecentCanvases> & { detail: WorkbenchDetail }) {
  const workspaceId = detail.workspace.id
  const [busy, setBusy] = useState<BusyState>(null)
  const imported = useCanvasImport({
    workspaceId,
    canWrite: detail.canWrite,
    busy,
    setBusy,
    onImported: reload,
    onListed: () => {},
    setActionState: () => {},
  })
  const disabled = busy !== null || recent === 'loading'
  const manifest = detail.canWrite && (
    <CanvasManifest workspaceId={workspaceId} disabled={disabled} onImported={reload} />
  )
  if (recent === 'loading')
    return (
      <>
        {manifest}
        <p role="status">正在读取画布…</p>
      </>
    )
  if (recent === 'denied') return <p role="status">无权查看画布</p>
  if (recent === 'error')
    return (
      <p role="alert">
        暂时无法读取画布。
        <button type="button" onClick={reload}>
          重试
        </button>
      </p>
    )

  return (
    <>
      {manifest}
      {detail.canWrite && <ArchiveActions workspaceId={workspaceId} busy={busy} imported={imported} />}
      {!recent.length && <p>暂无画布</p>}
      <CanvasBatch onFinish={reload} detail={detail} canvases={recent} disabled={disabled}>
        {(canvas) => (
          <a href={'/ic-001/canvas?' + new URLSearchParams({ workspaceId, canvasId: canvas.id })}>
            <CanvasLayoutPreview canvas={canvas} />
            <div className={styles.caption}>
              <strong>{canvas.name}</strong>
              <small>版本 {canvas.version}</small>
              <UpdatedTime value={canvas.updatedAt} />
            </div>
            <span>打开</span>
          </a>
        )}
      </CanvasBatch>
    </>
  )
}

function ArchiveActions({
  workspaceId,
  busy,
  imported,
}: {
  workspaceId: string
  busy: BusyState
  imported: ReturnType<typeof useCanvasImport>
}) {
  return (
    <>
      <HistoryImportLink workspaceId={workspaceId} />
      <details>
        <summary>导入 ZIP 归档</summary>
        <ArchiveImportPanel
          canWrite
          busy={busy}
          {...imported}
          onFileChange={imported.handleFileChange}
          onImport={imported.handleImport}
        />
      </details>
    </>
  )
}
