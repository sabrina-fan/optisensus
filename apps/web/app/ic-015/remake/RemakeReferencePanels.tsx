'use client'

import type { ChangeEvent, RefObject } from 'react'
import type { RemakeReference } from '../../../lib/remake-types.ts'
import type { BusyKind, StatusLine } from './remake-workspace-model.ts'
import fileStyles from './RemakeFileControl.module.css'
import referenceStyles from './RemakeReference.module.css'
import styles from './Remake.module.css'

function importDisabled(canWrite: boolean, busy: BusyKind, projectId: string): boolean {
  return !canWrite || busy !== null || projectId === ''
}

function VideoIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="4" width="20" height="16" rx="3" />
      <path d="M10 9l5 3-5 3z" />
    </svg>
  )
}

function ReferenceImportControls({
  canWrite,
  busy,
  projectId,
  selectedFile,
  fileInputRef,
  onFileChange,
  onImport,
}: {
  canWrite: boolean
  busy: BusyKind
  projectId: string
  selectedFile: File | null
  fileInputRef: RefObject<HTMLInputElement | null>
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onImport: () => void
}) {
  const disabled = importDisabled(canWrite, busy, projectId)
  return (
    <div className={styles.importControls}>
      <label className={fileStyles.picker}>
        <VideoIcon />
        选择参考片
        <input
          ref={fileInputRef}
          aria-describedby="remake-selection"
          data-testid="remake-file-input"
          type="file"
          accept="video/*,.mp4,.mov,.m4v,.webm"
          onChange={onFileChange}
          disabled={disabled}
        />
      </label>
      <span id="remake-selection" className={styles.muted} aria-live="polite">
        {selectedFile?.name ?? '尚未选择文件'}
      </span>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="remake-import-button"
        onClick={onImport}
        disabled={disabled || selectedFile === null}
      >
        {busy === 'import' ? '正在上传并导入…' : '上传并导入'}
      </button>
    </div>
  )
}

function ReferenceImportHints({
  canWrite,
  projectsLoading,
  projectId,
}: {
  canWrite: boolean
  projectsLoading: boolean
  projectId: string
}) {
  return (
    <>
      {!canWrite ? <p className={styles.hint}>当前角色只读，不能导入参考片或发起取帧。</p> : null}
      {!projectsLoading && projectId === '' ? (
        <p className={styles.hint}>请先在无限画布中创建项目，再导入参考片。</p>
      ) : null}
    </>
  )
}

function ImportStatusLine({ importStatus }: { importStatus: StatusLine }) {
  return (
    <p
      className={styles.status}
      data-testid="remake-import-status"
      data-state={importStatus.state}
      data-code={importStatus.code ?? ''}
      role={importStatus.state === 'error' ? 'alert' : undefined}
      aria-live="polite"
    >
      {importStatus.message}
    </p>
  )
}

export function ReferenceImportPanel({
  canWrite,
  busy,
  projectId,
  projectsLoading,
  selectedFile,
  fileInputRef,
  importStatus,
  onFileChange,
  onImport,
}: {
  canWrite: boolean
  busy: BusyKind
  projectId: string
  projectsLoading: boolean
  selectedFile: File | null
  fileInputRef: RefObject<HTMLInputElement | null>
  importStatus: StatusLine
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onImport: () => void
}) {
  return (
    <section className={styles.panel} data-testid="remake-import-panel">
      <div className={styles.panelHeader}>
        <h2>导入参考片</h2>
      </div>
      <p className={styles.hint}>选择本地视频。上传后会核对源版本和结束位置，通过后保存参考片。</p>
      <ReferenceImportControls
        canWrite={canWrite}
        busy={busy}
        projectId={projectId}
        selectedFile={selectedFile}
        fileInputRef={fileInputRef}
        onFileChange={onFileChange}
        onImport={onImport}
      />
      <ReferenceImportHints canWrite={canWrite} projectsLoading={projectsLoading} projectId={projectId} />
      <ImportStatusLine importStatus={importStatus} />
    </section>
  )
}

function ReferenceListItem({
  reference,
  selected,
  busy,
  onSelect,
}: {
  reference: RemakeReference
  selected: boolean
  busy: BusyKind
  onSelect: (referenceId: string) => void
}) {
  return (
    <li>
      <button
        type="button"
        className={
          selected
            ? `${referenceStyles.itemButton} ${referenceStyles.itemButtonActive}`
            : referenceStyles.itemButton
        }
        data-testid="remake-reference-item"
        data-reference-id={reference.id}
        data-source-version-id={reference.sourceVersionId}
        data-source-object-version={reference.sourceObjectVersion}
        data-source-sha256={reference.sha256}
        aria-pressed={selected}
        data-selected={String(selected)}
        onClick={() => onSelect(reference.id)}
        disabled={busy !== null}
      >
        <span className={referenceStyles.itemName}>{reference.fileName}</span>
        <span className={referenceStyles.itemMeta}>
          {`${reference.probe.width}×${reference.probe.height} · ${reference.durationSeconds ?? '—'} 秒`}
        </span>
        <span
          className={`${referenceStyles.itemMeta} ${styles.mono}`}
        >{`源版本 ${reference.sourceVersionId}`}</span>
      </button>
    </li>
  )
}

function ReferenceListBody({
  references,
  loading,
  error,
  selectedReferenceId,
  busy,
  onSelect,
}: {
  references: readonly RemakeReference[]
  loading: boolean
  error: string | null
  selectedReferenceId: string | null
  busy: BusyKind
  onSelect: (referenceId: string) => void
}) {
  if (loading) {
    return (
      <p className={styles.muted} data-testid="remake-references-loading">
        正在加载参考片…
      </p>
    )
  }
  if (error) {
    return (
      <p className={styles.errorText} role="alert" data-testid="remake-references-error">
        {error}
      </p>
    )
  }
  if (references.length === 0) {
    return (
      <p className={styles.empty} data-testid="remake-empty">
        当前项目暂无参考片，可先导入视频。
      </p>
    )
  }
  return (
    <ul className={referenceStyles.itemList}>
      {references.map((reference) => (
        <ReferenceListItem
          key={reference.id}
          reference={reference}
          selected={reference.id === selectedReferenceId}
          busy={busy}
          onSelect={onSelect}
        />
      ))}
    </ul>
  )
}

export function ReferenceListPanel({
  references,
  loading,
  error,
  selectedReferenceId,
  busy,
  onSelect,
}: {
  references: readonly RemakeReference[]
  loading: boolean
  error: string | null
  selectedReferenceId: string | null
  busy: BusyKind
  onSelect: (referenceId: string) => void
}) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>参考片列表</h2>
        <span className={styles.muted}>{references.length} 个</span>
      </div>
      <ReferenceListBody
        references={references}
        loading={loading}
        error={error}
        selectedReferenceId={selectedReferenceId}
        busy={busy}
        onSelect={onSelect}
      />
    </section>
  )
}
