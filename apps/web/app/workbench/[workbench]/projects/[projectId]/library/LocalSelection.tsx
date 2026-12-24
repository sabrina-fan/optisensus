'use client'

import { ActionButton, FormMessage } from '@optisensus/ui'
import { useEffect, useRef, type ChangeEvent } from 'react'
import type { LibraryOptions } from '../../../../../../lib/library-types.ts'
import { ComparisonTable } from './ComparisonTable.tsx'
import { selectedCountOf } from './local-selection-model.ts'
import styles from './library.module.css'
import { useLocalSelection } from './useLocalSelectionState.ts'

function LocalSelectionHeader({ comparing }: { comparing: boolean }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>1. 选择本机文件或文件夹</h2>
        <p className={styles.panelNote}>
          在网页选择本机文件或整个文件夹，先按相对路径与 SHA-256
          比对项目素材集；只有勾选的新增或变更文件才会上传。
        </p>
      </div>
      {comparing ? <span className="count-badge">正在计算摘要并比对…</span> : null}
    </div>
  )
}

function LocalFilePickers({ onFiles }: { onFiles: (files: File[]) => void }) {
  const directoryRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const input = directoryRef.current
    if (!input) return
    input.setAttribute('webkitdirectory', '')
    input.setAttribute('directory', '')
  }, [])

  function choose(event: ChangeEvent<HTMLInputElement>): void {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    onFiles(files)
  }

  return (
    <div className={styles.toolbar}>
      <label className={styles.fileButton}>
        选择文件
        <input
          className={styles.fileInput}
          type="file"
          multiple
          data-testid="library-file-input"
          onChange={choose}
        />
      </label>
      <label className={styles.fileButton}>
        选择文件夹
        <input
          ref={directoryRef}
          className={styles.fileInput}
          type="file"
          multiple
          data-testid="library-folder-input"
          onChange={choose}
        />
      </label>
      <span className={styles.muted}>
        支持 mp4、mov、m4v、webm、png、jpg、jpeg、webp，单个文件不超过 300MB。
      </span>
    </div>
  )
}

function UploadSettings({
  options,
  purpose,
  bookId,
  onPurpose,
  onBookId,
}: {
  options: LibraryOptions
  purpose: string
  bookId: string
  onPurpose: (value: string) => void
  onBookId: (value: string) => void
}) {
  return (
    <div className={styles.fields}>
      <label className={styles.field}>
        上传用途
        <select
          data-testid="upload-purpose"
          value={purpose}
          onChange={(event) => onPurpose(event.target.value)}
        >
          {options.purposes.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        关联图书（可选）
        <input
          data-testid="upload-book-id"
          value={bookId}
          maxLength={16}
          placeholder="16 位十六进制，如 abcdef0123456789"
          onChange={(event) => onBookId(event.target.value)}
        />
      </label>
    </div>
  )
}

function LocalFeedback({ error, notice }: { error: string; notice: string }) {
  if (error) {
    return (
      <FormMessage kind="error" testId="local-error">
        {error}
      </FormMessage>
    )
  }
  if (notice) {
    return (
      <FormMessage kind="success" testId="local-notice">
        {notice}
      </FormMessage>
    )
  }
  return null
}

function UploadActions({
  canWrite,
  disabled,
  uploading,
  selectedCount,
  onUpload,
}: {
  canWrite: boolean
  disabled: boolean
  uploading: boolean
  selectedCount: number
  onUpload: () => void
}) {
  return (
    <div className={styles.actions}>
      <ActionButton
        label={`上传所选（${selectedCount}）`}
        variant="primary"
        testId="upload-selected"
        busy={uploading}
        busyLabel="正在上传…"
        disabled={!canWrite || disabled || selectedCount === 0}
        onClick={onUpload}
      />
      {canWrite ? null : <span className={styles.muted}>当前为只读权限，仅可查看与比对。</span>}
    </div>
  )
}

export function LocalSelection({
  base,
  options,
  canWrite,
  onItemsChanged,
}: {
  base: string
  options: LibraryOptions
  canWrite: boolean
  onItemsChanged: () => Promise<void>
}) {
  const state = useLocalSelection(base, onItemsChanged)
  const selectedCount = selectedCountOf(state.comparison, state.selected)
  const busy = state.comparing || state.uploading
  return (
    <section className={styles.panel} data-testid="local-selection-panel">
      <LocalSelectionHeader comparing={state.comparing} />
      <LocalFilePickers
        onFiles={(files) => {
          void state.chooseFiles(files)
        }}
      />
      <UploadSettings
        options={options}
        purpose={state.purpose}
        bookId={state.bookId}
        onPurpose={state.setPurpose}
        onBookId={state.setBookId}
      />
      <LocalFeedback error={state.error} notice={state.notice} />
      {state.comparison ? (
        <ComparisonTable
          comparison={state.comparison}
          options={options.categories}
          categories={state.categories}
          selected={state.selected}
          disabled={!canWrite || busy}
          onToggle={state.toggle}
          onCategory={state.setCategory}
        />
      ) : (
        <p className={styles.panelNote} data-testid="local-empty">
          尚未选择文件。选择后会显示新增、变更、未变、移除与忽略项。
        </p>
      )}
      <UploadActions
        canWrite={canWrite}
        disabled={busy}
        uploading={state.uploading}
        selectedCount={selectedCount}
        onUpload={() => {
          void state.uploadSelected()
        }}
      />
    </section>
  )
}
