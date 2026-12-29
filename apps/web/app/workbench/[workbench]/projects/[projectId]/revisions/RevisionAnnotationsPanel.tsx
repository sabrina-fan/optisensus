'use client'

import { useRef } from 'react'
import { removeDraftAttachment } from '../../../../../../lib/edit-revision-model.ts'
import type {
  ConflictResolution,
  DraftAttachmentItem,
  RevisionWorkspaceData,
} from '../../../../../../lib/edit-revision-types.ts'
import {
  ConflictDialog,
  DraftAttachmentsBar,
  FrameJobsSection,
  PlayerSection,
  SavedAnnotationsList,
  TargetSelectors,
} from './RevisionAnnotationsSections.tsx'
import { hasOriginalVision } from './RevisionPatchVision.tsx'
import { useAnnotationDraft } from './revision-annotation-draft.ts'
import styles from './edit-revision.module.css'

type Props = {
  workspaceId: string
  projectId: string
  data: RevisionWorkspaceData
  canWrite: boolean
  busy: string | null
  conflictPrompt: boolean
  onSaveAnnotation: (input: {
    body: string
    targetRevision: number
    targetFlowVersion: number
    conflictResolution?: ConflictResolution | null
    attachments: DraftAttachmentItem[]
  }) => Promise<boolean>
  onRemoveSavedAttachment: (annotationId: string, attachmentId: string) => void
  onCancelConflict: () => void
  onNotice: (message: string) => void
  onError: (message: string) => void
}

type AnnotationFields = { props: Props; s: ReturnType<typeof useAnnotationDraft> }

function AnnotationInput({ props, s }: AnnotationFields) {
  const { data, canWrite, busy } = props
  const allowStatic = canWrite && hasOriginalVision(data)
  return (
    <>
      {' '}
      <label className={styles.field}>
        <span>批注内容 · 附图自动记录时间与版本</span>
        <textarea
          rows={3}
          onPaste={(event) => {
            const file = event.clipboardData.files[0]
            if (allowStatic && !busy && file) {
              event.preventDefault()
              void s.capture(file)
            }
          }}
          value={s.draft.body}
          disabled={!canWrite}
          onChange={(e) => s.persist({ ...s.draft, body: e.target.value })}
          placeholder="这一帧有什么问题，希望怎么改？"
          data-testid="rev-annotation-input"
        />
      </label>
      {allowStatic && (
        <label className={styles.field}>
          <span>添加静图（也可粘贴至批注，PNG / JPEG，每张最多 5 MB）</span>
          <input
            type="file"
            accept="image/png,image/jpeg"
            disabled={busy !== null || s.draft.attachments.length >= 3}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void s.capture(file)
            }}
          />
        </label>
      )}
    </>
  )
}

function AnnotationFormBody({ props, s }: AnnotationFields) {
  const { data, canWrite, busy, conflictPrompt, onCancelConflict } = props
  const save = useRef<HTMLButtonElement>(null)
  const saveDisabled = !canWrite || busy !== null || s.draft.body.trim().length === 0
  return (
    <>
      <TargetSelectors
        data={data}
        targetRevision={s.draft.targetRevision}
        targetFlowVersion={s.draft.targetFlowVersion}
        onChange={(r, f) => s.persist({ ...s.draft, targetRevision: r, targetFlowVersion: f })}
      />
      <AnnotationInput props={props} s={s} />
      <DraftAttachmentsBar
        attachments={s.draft.attachments}
        onRemove={(id) => s.persist(removeDraftAttachment(s.draft, id))}
      />
      {conflictPrompt ? (
        <ConflictDialog
          data={data}
          targetRevision={s.draft.targetRevision}
          onResolve={(c) => void s.submit(c)}
          pending={busy !== null}
          onCancel={() => {
            onCancelConflict()
            save.current?.focus()
          }}
        />
      ) : null}
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--primary"
          ref={save}
          disabled={saveDisabled}
          onClick={() => void s.submit()}
          data-testid="rev-save-annotation-button"
        >
          {busy === 'annotation' ? '正在保存批注…' : '保存批注'}
        </button>
      </div>
    </>
  )
}

export function RevisionAnnotationsPanel(props: Props) {
  const { data, canWrite, busy, onRemoveSavedAttachment } = props
  const s = useAnnotationDraft(props)
  return (
    <section className={styles.panel} id="cy-annotate" tabIndex={-1} data-testid="rev-annotations-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>01 · 标记画面</p>
          <h2>取帧批注</h2>
        </div>
        <span className={styles.badge} data-testid="rev-annotation-count">
          {data.annotations.length} 条批注
        </span>
      </div>
      <PlayerSection
        videoUrl={data.edit.finalPlaybackUrl ?? data.edit.samplePlaybackUrl}
        videoRef={s.videoRef}
        canWrite={canWrite}
        capturing={s.capturing}
        busy={busy}
        onCapture={() => void s.capture()}
      />
      <fieldset className={styles.annotationFields} disabled={s.capturing}>
        <FrameJobsSection
          jobs={data.completedFrameJobs}
          canWrite={canWrite}
          busy={busy}
          onAttach={s.attachJob}
        />
        <AnnotationFormBody props={props} s={s} />
      </fieldset>
      <h3>已保存批注</h3>
      <SavedAnnotationsList
        annotations={data.annotations}
        canWrite={canWrite}
        busy={busy}
        onRemove={onRemoveSavedAttachment}
      />
    </section>
  )
}
