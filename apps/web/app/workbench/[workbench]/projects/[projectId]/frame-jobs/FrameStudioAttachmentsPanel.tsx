'use client'

import type { ClipboardEvent, RefObject } from 'react'
import {
  MAX_STUDIO_ATTACHMENTS,
  type StudioAttachment,
} from '../../../../../../lib/frame-studio-attachments.ts'
import styles from './frame-studio.module.css'
import type { SourceSelection } from './frame-studio-workspace-model.ts'

export type AttachmentsPanelProps = {
  attachments: readonly StudioAttachment[]
  previewUrls: Readonly<Record<string, string>>
  staticInputRef: RefObject<HTMLInputElement | null>
  pasteRef: RefObject<HTMLDivElement | null>
  onStaticFiles: (files: readonly File[]) => void
  onPaste: (event: ClipboardEvent<HTMLDivElement>) => void
  onRemove: (id: string) => void
  disabled: boolean
  currentSource: SourceSelection | null
}

function AttachmentControls({
  staticInputRef,
  pasteRef,
  onStaticFiles,
  onPaste,
  disabled,
  currentSource,
}: Pick<
  AttachmentsPanelProps,
  'staticInputRef' | 'pasteRef' | 'onStaticFiles' | 'onPaste' | 'disabled' | 'currentSource'
>) {
  return (
    <div className={styles.attachControls}>
      <label className={styles.field}>
        <span>静态图片 · PNG / JPEG / WebP</span>
        <span className={styles.pick}>
          选择图片
          <input
            ref={staticInputRef}
            data-testid="studio-static-file"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const files = event.target.files
              if (files && files.length > 0) onStaticFiles([...files])
              event.target.value = ''
            }}
            disabled={disabled || currentSource === null}
          />
        </span>
      </label>
      <div
        ref={pasteRef}
        className={styles.pasteArea}
        data-testid="studio-paste-area"
        tabIndex={0}
        onPaste={onPaste}
        aria-label="粘贴剪贴板中的静态图片"
      >
        点击此处后粘贴剪贴板中的静态图片（Ctrl/⌘+V）
      </div>
    </div>
  )
}

function AttachmentItem({
  entry,
  previewUrl,
  disabled,
  onRemove,
}: {
  entry: StudioAttachment
  previewUrl: string | undefined
  disabled: boolean
  onRemove: (id: string) => void
}) {
  return (
    <li
      className={styles.attachmentItem}
      data-testid="studio-attachment"
      data-id={entry.id}
      data-kind={entry.kind}
      data-sequence={entry.sequence}
      data-seconds={entry.seconds}
      data-version-id={entry.versionId}
      data-marker={entry.marker}
      data-label={entry.label}
      data-content-type={entry.contentType}
      data-byte-size={entry.byteSize}
      data-width={entry.width}
      data-height={entry.height}
    >
      {previewUrl ? (
        <img
          data-testid="studio-attachment-preview"
          className={styles.attachmentThumb}
          src={previewUrl}
          alt={`${entry.kind === 'current' ? '当前帧截图' : '静态附图'} ${entry.sequence}`}
        />
      ) : null}
      <div className={styles.attachmentBody}>
        <strong data-testid="studio-attachment-label">
          序 {entry.sequence} · {entry.label} · {entry.kind === 'current' ? '当前帧截图' : '静态附图'}
        </strong>
        <AttachmentDetails entry={entry} />
        <button
          type="button"
          className={styles.linkButton}
          data-testid="studio-remove-attachment"
          data-attachment-id={entry.id}
          disabled={disabled}
          onClick={() => onRemove(entry.id)}
        >
          移除并重排
        </button>
      </div>
    </li>
  )
}

function AttachmentsSummary({
  attachments,
  current,
}: {
  attachments: readonly StudioAttachment[]
  current: StudioAttachment | null
}) {
  return (
    <>
      {attachments.length === 0 ? (
        <p className={styles.note} data-testid="studio-attachment-empty">
          可以先添加参考图，再附上当前帧。
        </p>
      ) : null}
      {!current && (
        <p className={styles.warning} data-testid="studio-current-missing">
          提交前请附上当前帧。
        </p>
      )}
    </>
  )
}

export function AttachmentsPanel(props: AttachmentsPanelProps) {
  const current = props.attachments.find((entry) => entry.kind === 'current') ?? null
  return (
    <section className={styles.panel} data-testid="studio-attachments-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>本轮附图</h2>
          <p className={styles.note}>含当前帧最多 3 张，每张不超过 5 MB、2400 万像素。</p>
        </div>
        <strong
          data-testid="studio-attachment-count"
          data-count={props.attachments.length}
          data-limit={MAX_STUDIO_ATTACHMENTS}
        >
          {props.attachments.length} / {MAX_STUDIO_ATTACHMENTS}
        </strong>
      </div>
      <AttachmentControls
        staticInputRef={props.staticInputRef}
        pasteRef={props.pasteRef}
        onStaticFiles={props.onStaticFiles}
        onPaste={props.onPaste}
        disabled={props.disabled}
        currentSource={props.currentSource}
      />
      {props.attachments.length >= MAX_STUDIO_ATTACHMENTS ? (
        <p className={styles.warning} data-testid="studio-attachment-limit">
          图片已满 3 张：拒绝第四张；请先移除一张（移除后按剩余图片从 1 重排并同步更新标记）。
        </p>
      ) : null}
      <ul className={styles.attachmentList} data-testid="studio-attachment-list">
        {props.attachments.map((entry) => (
          <AttachmentItem
            key={entry.id}
            entry={entry}
            previewUrl={props.previewUrls[entry.id]}
            disabled={props.disabled}
            onRemove={props.onRemove}
          />
        ))}
      </ul>
      <AttachmentsSummary attachments={props.attachments} current={current} />
    </section>
  )
}

function AttachmentDetails({ entry }: { entry: StudioAttachment }) {
  return (
    <details>
      <summary>图片规格与标记</summary>
      <span className={styles.mono} data-testid="studio-attachment-detail">
        {entry.contentType} · {entry.byteSize} 字节 · {entry.width}×{entry.height} · {entry.versionId}
      </span>
      <div data-testid={entry.kind === 'current' ? 'studio-current-summary' : undefined}>
        <code data-testid="studio-attachment-marker">{entry.marker}</code>
      </div>
    </details>
  )
}
