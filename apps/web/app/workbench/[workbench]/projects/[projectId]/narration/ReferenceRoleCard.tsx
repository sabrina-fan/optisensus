'use client'

import {
  referenceAcceptAttribute,
  referenceHistoryLabel,
  referenceResultSummary,
  referenceStatusLabel,
  referenceRoleLabel,
} from '../../../../../../lib/jm-reference-form.ts'
import type {
  ReferenceCropDraft,
  ReferenceMediaKind,
  ReferenceMutationResult,
  ReferenceRole,
  ReferenceTrimDraft,
  ReferenceView,
} from '../../../../../../lib/jm-reference-types.ts'
import { ReferenceCropFields } from './ReferenceCropFields.tsx'
import { processedSummary } from './reference-panel-format.ts'
import styles from './narration.module.css'

type RoleCardProps = {
  role: ReferenceRole
  view: ReferenceView | null
  lastResult: ReferenceMutationResult | undefined
  previewUrl: string | undefined
  error: string | null
  disabled: boolean
  previewDisabled: boolean
  crop: ReferenceCropDraft
  trim?: ReferenceTrimDraft | undefined
  file: File | undefined
  attachVersion: string
  onCropChange: (field: keyof ReferenceCropDraft, value: string) => void
  onTrimChange?: ((field: keyof ReferenceTrimDraft, value: string) => void) | undefined
  onFileChange: (file: File | undefined) => void
  onAttachVersionChange: (value: string) => void
  onUpload: () => void
  onAttach: () => void
  onRemove: () => void
  onPreview: () => void
}

function RoleCardHeader({ role, view }: { role: ReferenceRole; view: ReferenceView | null }) {
  const label = referenceRoleLabel(role)
  const statusClass = view?.status === 'removed' ? styles.dangerBadge : view ? styles.okBadge : styles.badge
  return (
    <div className={styles.subHead}>
      <h4>{role === 'scene_image' ? '场景选款图' : `${label}参考`}</h4>
      <span
        className={statusClass}
        data-testid={`jm-ref-${role}-status`}
        data-status={view?.status ?? 'unbound'}
        data-revision={view ? String(view.revision) : ''}
      >
        {referenceStatusLabel(view)}
      </span>
    </div>
  )
}

function RoleCardMetadata({ role, view }: { role: ReferenceRole; view: ReferenceView | null }) {
  const label = referenceRoleLabel(role)
  if (!view) {
    return <p className={styles.metaText}>尚未绑定{label}参考素材。</p>
  }
  return (
    <>
      <p
        className={styles.metaText}
        data-testid={`jm-ref-${role}-summary`}
        data-processed-version={view.processed.platformVersionId}
        data-kind={view.processed.kind}
      >
        {processedSummary(view.processed)}
      </p>
      <ol className={styles.compactList} data-testid={`jm-ref-${role}-history`}>
        {view.history.map((entry, index) => (
          <li
            key={`${entry.event}-${entry.revision}-${index}`}
            data-event={entry.event}
            data-stale={entry.staleSegmentIndexes.join(',')}
          >
            {referenceHistoryLabel(entry)} · {entry.at}
          </li>
        ))}
      </ol>
    </>
  )
}

function RoleCardFeedback(props: {
  role: ReferenceRole
  error: string | null
  lastResult: ReferenceMutationResult | undefined
}) {
  const { role, error, lastResult } = props
  return (
    <>
      {error ? (
        <p className={styles.noticeError} data-testid={`jm-ref-${role}-error`}>
          {error}
        </p>
      ) : null}
      {lastResult ? (
        <p
          className={styles.selectedLine}
          data-testid={`jm-ref-${role}-last-result`}
          data-changed={String(lastResult.changed)}
          data-replaced={String(lastResult.replaced)}
          data-stale={lastResult.staleSegmentIndexes.join(',')}
          data-blocked={lastResult.blockedSegmentIndexes.join(',')}
          data-unchanged={lastResult.unchangedSegmentIndexes.join(',')}
        >
          {referenceResultSummary(lastResult)}
        </p>
      ) : null}
    </>
  )
}

function RoleFileActions(props: {
  role: ReferenceRole
  disabled: boolean
  file: File | undefined
  onFileChange: (file: File | undefined) => void
  onUpload: () => void
}) {
  const { role, disabled, file, onFileChange, onUpload } = props
  const label = referenceRoleLabel(role)
  return (
    <div className={styles.actions}>
      <label className={styles.field}>
        <span>选择{label}参考文件</span>
        <input
          type="file"
          accept={referenceAcceptAttribute(role)}
          data-testid={`jm-ref-${role}-input`}
          disabled={disabled}
          onChange={(event) => {
            const selected = event.target.files?.[0]
            onFileChange(selected)
            event.target.value = ''
          }}
        />
      </label>
      {file ? (
        <span className={styles.metaText} data-testid={`jm-ref-${role}-file`}>
          {file.name} · {file.type || '未知类型'} · {file.size} 字节
        </span>
      ) : null}
      <button
        className={styles.ghostButton}
        type="button"
        data-testid={`jm-ref-${role}-upload`}
        disabled={disabled || !file}
        onClick={onUpload}
      >
        上传并绑定{label}参考
      </button>
    </div>
  )
}

function RoleBindActions(props: {
  role: ReferenceRole
  view: ReferenceView | null
  disabled: boolean
  previewDisabled: boolean
  attachVersion: string
  onAttachVersionChange: (value: string) => void
  onAttach: () => void
  onRemove: () => void
  onPreview: () => void
}) {
  const { role, view, disabled, attachVersion, onAttachVersionChange, onAttach, onRemove, onPreview } = props
  const label = referenceRoleLabel(role)
  const active = view !== null && view.status === 'active'
  return (
    <div className={styles.actions}>
      <label className={styles.field}>
        <span>或被授权资产版本 ID</span>
        <input
          className={styles.input}
          data-testid={`jm-ref-${role}-attach-version`}
          value={attachVersion}
          disabled={disabled}
          placeholder="平台资产版本"
          onChange={(event) => onAttachVersionChange(event.target.value)}
        />
      </label>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid={`jm-ref-${role}-attach`}
        disabled={disabled || attachVersion.trim().length === 0}
        onClick={onAttach}
      >
        绑定已有版本
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid={`jm-ref-${role}-remove`}
        disabled={disabled || !active}
        onClick={onRemove}
      >
        移除{label}参考
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid={`jm-ref-${role}-preview`}
        disabled={props.previewDisabled || !active}
        onClick={onPreview}
      >
        预览{label}参考
      </button>
    </div>
  )
}

function RolePreviewMedia(props: { role: ReferenceRole; kind: ReferenceMediaKind; previewUrl: string }) {
  const { role, kind, previewUrl } = props
  const label = referenceRoleLabel(role)
  if (kind === 'video') {
    return (
      <video
        className={styles.tailFrameImage}
        data-testid={`jm-ref-${role}-preview-media`}
        data-kind="video"
        src={previewUrl}
        controls
        muted
      />
    )
  }
  return (
    <img
      className={styles.tailFrameImage}
      data-testid={`jm-ref-${role}-preview-media`}
      data-kind="image"
      src={previewUrl}
      alt={`${label}参考预览`}
    />
  )
}

function RolePreview(props: {
  role: ReferenceRole
  view: ReferenceView | null
  previewUrl: string | undefined
}) {
  const { role, view, previewUrl } = props
  if (!view || !previewUrl) return null
  return <RolePreviewMedia role={role} kind={view.processed.kind} previewUrl={previewUrl} />
}

export function RoleCard(props: RoleCardProps) {
  const { role, view, lastResult, previewUrl, error, disabled, crop, trim, file, attachVersion } = props
  return (
    <div className={styles.promptSubCard} data-testid={`jm-ref-${role}-card`}>
      <RoleCardHeader role={role} view={view} />
      {role === 'scene_image' && (
        <p className={styles.metaText}>仅供选款，不作为场地参考，也不会发送给生成模型。</p>
      )}
      <RoleCardMetadata role={role} view={view} />
      <RoleCardFeedback role={role} error={error} lastResult={lastResult} />
      <ReferenceCropFields
        testIdPrefix={`jm-ref-${role}`}
        crop={crop}
        disabled={disabled}
        onCropChange={props.onCropChange}
        trim={trim}
        onTrimChange={props.onTrimChange}
      />
      <RoleFileActions
        role={role}
        disabled={disabled}
        file={file}
        onFileChange={props.onFileChange}
        onUpload={props.onUpload}
      />
      <RoleBindActions
        role={role}
        view={view}
        disabled={disabled}
        previewDisabled={props.previewDisabled}
        attachVersion={attachVersion}
        onAttachVersionChange={props.onAttachVersionChange}
        onAttach={props.onAttach}
        onRemove={props.onRemove}
        onPreview={props.onPreview}
      />
      <RolePreview role={role} view={view} previewUrl={previewUrl} />
    </div>
  )
}
