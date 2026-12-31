import { CanvasManifest, HistoryImportLink } from './CanvasManifest.tsx'
import { CanvasBatch } from './CanvasBatch.tsx'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import type { ChangeEvent, RefObject } from 'react'
import type { CanvasCollection } from './use-canvas-collection.ts'
import type { CanvasImport } from './use-canvas-import.ts'
import type { BusyState, ImportStatus } from './canvas-archive-model.ts'
import { useCanvasActionButton } from './CanvasArchiveControl.tsx'
import { ReportPanel, SuccessReportPanel } from './CanvasArchiveReport.tsx'
import styles from './CanvasArchive.module.css'

function CanvasListPanel({
  onFinish,
  detail,
  collection,
  busy,
  onSelect,
}: {
  detail: WorkbenchDetail | undefined
  onFinish: (removed: Set<string>) => void
  collection: CanvasCollection
  busy: BusyState
  onSelect: (canvasId: string) => void | Promise<void>
}) {
  const { canvases, selectedId, listLoading, detailLoading } = collection
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>作品</h2>
        <span className={styles.muted}>{canvases.length} 个</span>
      </div>
      {listLoading ? (
        <p className={styles.muted} data-testid="canvas-list-loading">
          正在加载画布列表…
        </p>
      ) : canvases.length === 0 ? (
        <p className={styles.empty} data-testid="canvas-empty">
          当前工作空间暂无画布。
        </p>
      ) : (
        <CanvasBatch
          onFinish={onFinish}
          detail={detail}
          canvases={canvases}
          disabled={busy !== null || detailLoading}
          className={styles.canvasList}
        >
          {(item) => (
            <button
              type="button"
              className={
                item.id === selectedId ? `${styles.canvasItem} ${styles.canvasItemActive}` : styles.canvasItem
              }
              data-testid="canvas-item"
              data-canvas-id={item.id}
              data-version={String(item.version)}
              aria-current={item.id === selectedId ? 'true' : undefined}
              data-selected={String(item.id === selectedId)}
              onClick={() => void onSelect(item.id)}
              disabled={busy !== null}
            >
              <span className={styles.canvasName}>{item.name}</span>
              <time dateTime={item.updatedAt}>{item.updatedAt.slice(0, 10)}</time>
              <span className={styles.mono}>v{item.version}</span>
            </button>
          )}
        </CanvasBatch>
      )}
    </section>
  )
}

function ImportControls({
  canWrite,
  busy,
  selectedFile,
  fileInputRef,
  onFileChange,
  onImport,
}: {
  canWrite: boolean
  busy: BusyState
  selectedFile: File | null
  fileInputRef: RefObject<HTMLInputElement | null>
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onImport: () => void | Promise<void>
}) {
  const disabled = !canWrite || selectedFile === null || busy !== null
  const importAction = useCanvasActionButton(onImport, disabled)
  return (
    <div className={styles.importControls}>
      <label className={styles.zipPicker}>
        <span>选择 ZIP 文件</span>
        <input
          ref={fileInputRef}
          className={styles.fileInput}
          data-testid="archive-file-input"
          aria-label="选择画布归档文件（ZIP）"
          type="file"
          accept=".zip,application/zip"
          onChange={onFileChange}
          disabled={!canWrite || busy !== null}
        />
      </label>
      {selectedFile && (
        <span className={styles.filename} title={selectedFile.name}>
          {selectedFile.name}
        </span>
      )}
      <button
        ref={importAction.buttonRef}
        type="button"
        className={styles.primaryButton}
        data-testid="archive-import-button"
        onClick={importAction.onClick}
        disabled={disabled}
      >
        {busy === 'import' ? '正在导入…' : '导入归档'}
      </button>
    </div>
  )
}

function ImportStatusBlock({ canWrite, importStatus }: { canWrite: boolean; importStatus: ImportStatus }) {
  const report = importStatus.report
  return (
    <>
      {!canWrite ? <p className={styles.hint}>当前角色只读，不能导入或编辑画布，仅可查看与导出。</p> : null}
      <p className={styles.status} data-testid="archive-import-status" data-state={importStatus.state}>
        {importStatus.message}
      </p>
      {importStatus.state === 'success' && report ? <SuccessReportPanel report={report} /> : null}
      {importStatus.state === 'error' && report ? (
        <ReportPanel report={report} message={importStatus.message} fileName={importStatus.fileName} />
      ) : null}
    </>
  )
}

export function ArchiveImportPanel({
  canWrite,
  busy,
  selectedFile,
  fileInputRef,
  importStatus,
  onFileChange,
  onImport,
}: {
  canWrite: boolean
  busy: BusyState
  selectedFile: File | null
  fileInputRef: RefObject<HTMLInputElement | null>
  importStatus: ImportStatus
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onImport: () => void | Promise<void>
}) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>导入画布</h2>
        <span className={styles.muted}>v3 ZIP · 新建副本</span>
      </div>
      <ImportControls
        canWrite={canWrite}
        busy={busy}
        selectedFile={selectedFile}
        fileInputRef={fileInputRef}
        onFileChange={onFileChange}
        onImport={onImport}
      />
      <ImportStatusBlock canWrite={canWrite} importStatus={importStatus} />
    </section>
  )
}

export function CanvasArchiveSidebar({
  detail,
  canWrite,
  busy,
  collection,
  imported,
  onSelect,
}: {
  canWrite: boolean
  busy: BusyState
  detail: WorkbenchDetail | undefined
  collection: CanvasCollection
  imported: CanvasImport
  onSelect: (canvasId: string) => void | Promise<void>
}) {
  return (
    <aside className={styles.sidebar}>
      <CanvasListPanel
        onFinish={(removed) => finishRemoval(collection, removed)}
        detail={detail}
        collection={collection}
        busy={busy}
        onSelect={onSelect}
      />
      {canWrite && (
        <div className={styles.panel}>
          {detail && <HistoryImportLink workspaceId={detail.workspace.id} />}
          <CanvasManifest
            key={collection.workspaceId}
            workspaceId={collection.workspaceId}
            disabled={busy !== null || collection.listLoading}
            onImported={(copy) =>
              collection.replaceSummaries((items) => [copy, ...items.filter((item) => item.id !== copy.id)])
            }
          />
        </div>
      )}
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

function finishRemoval(collection: CanvasCollection, removed: Set<string>) {
  collection.replaceSummaries((items) => items.filter((item) => !removed.has(item.id)))
  if (collection.selectedId && removed.has(collection.selectedId)) {
    collection.resetCanvas()
    const url = new URL(window.location.href)
    url.searchParams.delete('canvasId')
    window.history.replaceState(window.history.state, '', url)
  }
  void collection.refresh()
}
