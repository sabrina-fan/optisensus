import type { ChangeEvent, RefObject } from 'react'
import type { CanvasProjectSummary } from '../../../lib/canvas-archive-types.ts'
import type { BusyState, ImportStatus } from './canvas-archive-model.ts'
import { ReportPanel, SuccessReportPanel } from './CanvasArchiveReport.tsx'
import styles from './CanvasArchive.module.css'

export function CanvasListPanel({
  canvases,
  selectedId,
  listLoading,
  busy,
  onSelect,
}: {
  canvases: CanvasProjectSummary[]
  selectedId: string | null
  listLoading: boolean
  busy: BusyState
  onSelect: (canvasId: string) => void | Promise<void>
}) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>画布列表</h2>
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
        <ul className={styles.canvasList}>
          {canvases.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={
                  item.id === selectedId
                    ? `${styles.canvasItem} ${styles.canvasItemActive}`
                    : styles.canvasItem
                }
                data-testid="canvas-item"
                data-canvas-id={item.id}
                data-version={String(item.version)}
                data-selected={String(item.id === selectedId)}
                onClick={() => void onSelect(item.id)}
                disabled={busy !== null}
              >
                <span className={styles.canvasName}>{item.name}</span>
                <span className={styles.mono}>v{item.version}</span>
              </button>
            </li>
          ))}
        </ul>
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
  return (
    <div className={styles.importControls}>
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
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="archive-import-button"
        onClick={() => void onImport()}
        disabled={!canWrite || selectedFile === null || busy !== null}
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
        {importStatus.message || '等待选择归档文件'}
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
        <h2>导入画布归档</h2>
      </div>
      <p className={styles.hint}>选择定制版 v3 ZIP 归档；通过校验后上传媒体并在当前工作空间创建画布。</p>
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
