'use client'

import { ActionButton, FormMessage } from '@optisensus/ui'
import { useEffect, useRef, type ChangeEvent } from 'react'
import type { LibraryOptions } from '../../../../../../lib/library-types.ts'
import { ComparisonTable } from './ComparisonTable.tsx'
import { selectedCountOf } from './local-selection-model.ts'
import styles from './library.module.css'
import { useLocalSelection } from './useLocalSelectionState.ts'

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
          placeholder="16 位十六进制"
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
  disabled,
  uploading,
  selectedCount,
  onUpload,
}: {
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
        disabled={disabled || selectedCount === 0}
        onClick={onUpload}
      />
    </div>
  )
}

function UploadControls({
  state,
  options,
}: {
  state: ReturnType<typeof useLocalSelection>
  options: LibraryOptions
}) {
  const selectedCount = selectedCountOf(state.comparison, state.selected)
  return (
    <>
      <UploadSettings
        options={options}
        purpose={state.purpose}
        bookId={state.bookId}
        onPurpose={state.setPurpose}
        onBookId={state.setBookId}
      />
      <UploadActions
        disabled={state.comparing || state.uploading}
        uploading={state.uploading}
        selectedCount={selectedCount}
        onUpload={() => {
          void state.uploadSelected()
        }}
      />
    </>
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
  const busy = state.comparing || state.uploading
  return (
    <section className={styles.panel} id="import-media" tabIndex={-1} data-testid="local-selection-panel">
      {!canWrite && (
        <div className={styles.panelHead}>
          <h2>本机比对</h2>
          <span className={styles.muted}>仅比对文件，不会上传。</span>
        </div>
      )}
      <div className={styles.importRow}>
        <LocalFilePickers
          onFiles={(files) => {
            void state.chooseFiles(files)
          }}
        />
        {canWrite && <UploadControls state={state} options={options} />}
      </div>
      {state.comparing && <span role="status">正在比对…</span>}
      <LocalFeedback error={state.error} notice={state.notice} />
      {state.comparison ? (
        <ComparisonTable
          canWrite={canWrite}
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
          MP4、MOV、M4V、WebM、PNG、JPG、JPEG、WebP · 单个文件上限 300 MB
        </p>
      )}
    </section>
  )
}
