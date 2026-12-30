'use client'

import styles from './DeliveryArchive.module.css'
import { useEffect, useState } from 'react'
import type { DeliveryWorkbenchConfig, DeliveryWorkbenchKind } from '../../lib/delivery-model.ts'
import {
  useFileSelection,
  useUploadMeta,
  useUploadSubmission,
  type FileSelection,
  type UploadMeta,
} from '../../lib/delivery-upload-state.ts'
import type { DeliveryArchiveView } from '../../lib/delivery-model.ts'

function DeliveryFormInputs({
  meta,
  selection,
  disabled,
  busy,
}: {
  meta: UploadMeta
  selection: FileSelection
  disabled: boolean
  busy: boolean
}) {
  return (
    <div className={styles.formGrid}>
      <label className="os-field">
        <span>归档日期（UTC）</span>
        <input
          className="os-input"
          data-testid="delivery-date-input"
          type="date"
          value={meta.archiveDate}
          onChange={(event) => meta.setArchiveDate(event.target.value)}
          required
          disabled={disabled || busy}
        />
      </label>
      <label className="os-field">
        <span>归档标识（可选）</span>
        <input
          className="os-input"
          data-testid="delivery-key-input"
          type="text"
          value={meta.archiveKey}
          placeholder="例如 daily-2026-12-24"
          onChange={(event) => meta.setArchiveKey(event.target.value)}
          disabled={disabled || busy}
        />
      </label>
      <label className={`os-field ${styles.fileField}`}>
        <span>选择作品文件</span>
        <input
          className="os-input"
          data-testid="delivery-file-input"
          type="file"
          multiple
          onChange={selection.addFiles}
          disabled={disabled || busy}
        />
      </label>
    </div>
  )
}

function FileKindRow({
  entry,
  index,
  config,
  onKindChange,
  onRemove,
}: {
  entry: FileSelection['selected'][number]
  index: number
  config: DeliveryWorkbenchConfig
  onKindChange: (id: number, kind: FileSelection['selected'][number]['kind']) => void
  onRemove: (id: number) => void
}) {
  return (
    <li className={styles.fileRow} data-testid="delivery-file-row">
      <span className={styles.fileName}>
        {entry.file.name}
        <small>{Math.ceil(entry.file.size / 1024)} KB</small>
      </span>
      <select
        className={`os-input ${styles.kindSelect}`}
        aria-label={`文件 ${entry.file.name} 的交付类型`}
        data-testid={`delivery-kind-${index}`}
        value={entry.kind}
        onChange={(event) =>
          onKindChange(entry.id, event.target.value as FileSelection['selected'][number]['kind'])
        }
      >
        {config.kinds.map((option) => (
          <option key={option.kind} value={option.kind}>
            {option.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="os-button os-button--ghost os-button--small"
        onClick={() => onRemove(entry.id)}
      >
        移除
      </button>
    </li>
  )
}

function DeliveryFileList({
  config,
  selection,
}: {
  config: DeliveryWorkbenchConfig
  selection: FileSelection
}) {
  if (selection.selected.length === 0) return null
  return (
    <ul className={styles.fileList} data-testid="delivery-file-list">
      {selection.selected.map((entry, index) => (
        <FileKindRow
          key={entry.id}
          entry={entry}
          index={index}
          config={config}
          onKindChange={selection.setKind}
          onRemove={selection.remove}
        />
      ))}
    </ul>
  )
}

function DeliveryFormFooter({ error, disabled, busy }: { error: string; disabled: boolean; busy: boolean }) {
  return (
    <>
      {error ? (
        <p className="os-form-message os-form-message--error" role="alert" data-testid="delivery-form-error">
          {error}
        </p>
      ) : null}
      <div className={styles.formActions}>
        <button
          type="submit"
          className="os-button os-button--primary"
          data-testid="delivery-submit"
          disabled={disabled || busy}
        >
          {busy ? '正在归档并校验…' : '归档到云端并生成清单'}
        </button>
      </div>
    </>
  )
}

type DeliveryUploadProps = {
  basePath: string
  workbench: DeliveryWorkbenchKind
  config: DeliveryWorkbenchConfig
  disabled: boolean
  onCreated: (archive: DeliveryArchiveView, reused: boolean) => void
}

export function DeliveryUploadForm(props: DeliveryUploadProps) {
  return <ProjectUploadForm key={props.basePath} {...props} />
}

function ProjectUploadForm({ basePath, workbench, config, disabled, onCreated }: DeliveryUploadProps) {
  // 服务端已显示表单时，客户端可能尚未接管日期、标识及文件选择。
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const meta = useUploadMeta()
  const selection = useFileSelection(config)
  const { error, busy, submit } = useUploadSubmission({
    basePath,
    workbench,
    archiveDate: meta.archiveDate,
    archiveKey: meta.archiveKey,
    selection,
    onCreated,
  })
  return (
    <form className={styles.form} data-testid="delivery-form" onSubmit={(event) => void submit(event)}>
      <DeliveryFormInputs meta={meta} selection={selection} disabled={disabled || !ready} busy={busy} />
      <DeliveryFileList config={config} selection={selection} />
      <DeliveryFormFooter error={error} disabled={disabled || !ready} busy={busy} />
    </form>
  )
}
