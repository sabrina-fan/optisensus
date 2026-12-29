'use client'

import { useLayoutEffect, useRef } from 'react'
import { formatIso } from '../../../../../../lib/edit-revision-model.ts'
import type {
  CompletedFrameJobSummary,
  ConflictResolution,
  DraftAttachmentItem,
  RevisionAnnotation,
  RevisionWorkspaceData,
} from '../../../../../../lib/edit-revision-types.ts'
import styles from './edit-revision.module.css'

export function FrameJobsSection({
  jobs,
  canWrite,
  busy,
  onAttach,
}: {
  jobs: CompletedFrameJobSummary[]
  canWrite: boolean
  busy: string | null
  onAttach: (job: CompletedFrameJobSummary) => void
}) {
  return (
    <div>
      <h3>历史取帧</h3>
      {jobs.length === 0 ? (
        <p className={styles.note}>暂无已完成的取帧任务。</p>
      ) : (
        <ul className={styles.list} data-testid="rev-frame-jobs-list">
          {jobs.map((job) => (
            <li
              key={job.jobId}
              className={styles.item}
              data-testid="rev-frame-job-item"
              data-job-id={job.jobId}
            >
              <div className={styles.itemHead}>
                <strong>{job.fileName}</strong>
                <span className={styles.tagHistorical}>历史截图 · 仅作定位</span>
              </div>
              <details className={styles.diagnostics}>
                <summary>{job.requestedSeconds} 秒 · 取帧信息</summary>
                <span className={styles.code}>
                  PTS {job.pts} · 版本 {job.sourceVersionId}
                </span>
              </details>
              <div className={styles.actions}>
                <button
                  type="button"
                  className="os-button os-button--ghost"
                  disabled={!canWrite || busy !== null}
                  onClick={() => onAttach(job)}
                  data-testid="rev-attach-frame-job"
                >
                  附到本轮批注
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function DraftAttachmentsBar({
  attachments,
  onRemove,
}: {
  attachments: DraftAttachmentItem[]
  onRemove: (attachmentId: string) => void
}) {
  if (attachments.length === 0) return null
  return (
    <div className={styles.chipList} data-testid="rev-draft-attachments">
      {attachments.map((att) => (
        <span
          key={att.id}
          className={styles.chip}
          data-testid="rev-draft-chip"
          data-seq={String(att.sequence)}
        >
          <span>{att.kind === 'static' ? '静图 · ' + att.fileName : att.label}</span>
          {att.kind !== 'static' && <span>{att.marker}</span>}
          {att.isHistorical ? <span className={styles.tagHistorical}>历史定位</span> : null}
          <button
            type="button"
            className="os-button os-button--ghost"
            onClick={() => onRemove(att.id)}
            data-testid="rev-draft-remove"
          >
            移除
          </button>
        </span>
      ))}
    </div>
  )
}

export function ConflictDialog({
  data,
  targetRevision,
  pending,
  onResolve,
  onCancel,
}: {
  data: RevisionWorkspaceData
  pending: boolean
  targetRevision: number
  onResolve: (choice: ConflictResolution) => void
  onCancel: () => void
}) {
  const cancel = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    cancel.current?.focus()
  }, [])
  return (
    <fieldset
      className={styles.conflictBox}
      data-testid="rev-conflict-dialog"
      aria-labelledby="cy-conflict-title"
      disabled={pending}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !pending) {
          event.preventDefault()
          onCancel()
        }
      }}
    >
      <strong id="cy-conflict-title">检测到目标修订冲突，请先选择版本</strong>
      <span className={styles.note}>
        当前活动修订已更新至 R{data.currentRevision.revision}（流程 v{data.edit.version}
        ），历史截图不会自动切换编辑目标。
      </span>
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--primary"
          onClick={() => onResolve('switch_to_current')}
          data-testid="rev-conflict-switch-current"
        >
          绑定到当前 R{data.currentRevision.revision}（截图标为历史定位）
        </button>
        <button
          type="button"
          className="os-button os-button--ghost"
          onClick={() => onResolve('keep_historical')}
          data-testid="rev-conflict-keep-historical"
        >
          保留为历史修订 R{targetRevision} 定位批注
        </button>
        <button ref={cancel} type="button" className="os-button os-button--ghost" onClick={onCancel}>
          取消
        </button>
      </div>
    </fieldset>
  )
}

function SavedAnnotationItem({
  ann,
  canWrite,
  busy,
  onRemove,
}: {
  ann: RevisionAnnotation
  canWrite: boolean
  busy: string | null
  onRemove: (annotationId: string, attachmentId: string) => void
}) {
  return (
    <li className={styles.item} data-testid="rev-saved-annotation" data-annotation-id={ann.id}>
      <div className={styles.itemHead}>
        <strong>
          目标 R{ann.targetRevision}（流程 v{ann.targetFlowVersion}）
        </strong>
        <div className={styles.actions}>
          {ann.historicalOnly ? <span className={styles.tagHistorical}>历史定位</span> : null}
          <span className={styles.tagMuted}>{formatIso(ann.createdAt)}</span>
        </div>
      </div>
      <p className={styles.annotationBody} data-testid="rev-saved-annotation-body">
        {ann.attachments.reduce(
          (text, image) => (image.kind === 'static' ? text.replace(image.marker, '') : text),
          ann.body,
        )}
      </p>
      <div className={styles.chipList}>
        {ann.attachments.map((att) => (
          <div
            key={att.id}
            className={styles.chip}
            data-testid="rev-saved-attachment"
            data-seq={String(att.sequence)}
            data-width={String(att.width)}
            data-height={String(att.height)}
          >
            <span>{att.kind === 'static' ? '静图 · ' + att.fileName : att.label}</span>
            {att.kind !== 'static' && (
              <details className={styles.diagnostics}>
                <summary>定位标记</summary>
                <span className={styles.code}>{att.marker}</span>
              </details>
            )}
            <button
              type="button"
              className="os-button os-button--ghost"
              disabled={!canWrite || busy !== null}
              onClick={() => onRemove(ann.id, att.id)}
              data-testid="rev-remove-saved-attachment"
            >
              移除附件
            </button>
          </div>
        ))}
      </div>
    </li>
  )
}

export function SavedAnnotationsList({
  annotations,
  canWrite,
  busy,
  onRemove,
}: {
  annotations: RevisionAnnotation[]
  canWrite: boolean
  busy: string | null
  onRemove: (annotationId: string, attachmentId: string) => void
}) {
  if (annotations.length === 0)
    return (
      <p className={styles.note} data-testid="rev-annotations-empty">
        尚无保存的批注。
      </p>
    )
  return (
    <ul className={styles.list} data-testid="rev-saved-annotations">
      {annotations.map((ann) => (
        <SavedAnnotationItem key={ann.id} ann={ann} canWrite={canWrite} busy={busy} onRemove={onRemove} />
      ))}
    </ul>
  )
}

export function PlayerSection({
  videoUrl,
  videoRef,
  canWrite,
  capturing,
  busy,
  onCapture,
}: {
  videoUrl: string | null
  videoRef: React.RefObject<HTMLVideoElement | null>
  canWrite: boolean
  capturing: boolean
  busy: string | null
  onCapture: () => void
}) {
  if (!videoUrl)
    return (
      <p className={styles.note} data-testid="rev-no-video">
        当前版本暂无可播放视频。可引用下方历史截图定位，或返回审批流程确认样片。
      </p>
    )
  return (
    <div className={styles.stack}>
      <video
        ref={videoRef}
        className={styles.video}
        src={videoUrl}
        controls
        playsInline
        preload="metadata"
        crossOrigin="anonymous"
        data-testid="rev-player-video"
      />
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={!canWrite || capturing || busy !== null}
          onClick={onCapture}
          data-testid="rev-capture-button"
        >
          {capturing ? '正在截取当前帧…' : '从播放器附图'}
        </button>
      </div>
    </div>
  )
}

export function TargetSelectors({
  data,
  targetRevision,
  targetFlowVersion,
  onChange,
}: {
  data: RevisionWorkspaceData
  targetRevision: number
  targetFlowVersion: number
  onChange: (rev: number, fv: number) => void
}) {
  return (
    <div className={styles.row}>
      <label className={styles.field}>
        <span>目标修订</span>
        <select
          value={`${targetRevision}:${targetFlowVersion}`}
          onChange={(e) => {
            const [r, f] = e.target.value.split(':').map(Number)
            onChange(r ?? 1, f ?? 1)
          }}
          data-testid="rev-target-revision-select"
        >
          {data.revisions.map((rev) => (
            <option key={rev.id} value={`${rev.revision}:${rev.flowVersion}`}>
              R{rev.revision}（流程 v{rev.flowVersion}）· {rev.recipe.title}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.field}>
        <span>当前编辑版本</span>
        <p className={styles.code} data-testid="rev-active-target">
          R{data.currentRevision.revision} · 流程 v{data.edit.version} · {data.currentRevision.assetFileName}
        </p>
      </div>
    </div>
  )
}
