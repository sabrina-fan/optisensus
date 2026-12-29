'use client'

import { useRef, useState } from 'react'
import {
  activeVideoVersionOf,
  clearDraftState,
  draftStorageKey,
  fixedSecondsOf,
  frameMarkerText,
  insertMarkerIntoBody,
  loadDraftState,
  removeDraftAttachment,
  saveDraftState,
} from '../../../../../../lib/edit-revision-model.ts'
import { uploadProjectImage } from '../../../../../../lib/edit-revision-client.ts'
import type {
  CompletedFrameJobSummary,
  ConflictResolution,
  DraftAttachmentItem,
  RevisionDraftState,
  RevisionWorkspaceData,
} from '../../../../../../lib/edit-revision-types.ts'
import { createJpegBytes } from '../frame-jobs/frame-studio-workspace-model.ts'
import { screenshotDimensions } from '../../../../../../lib/frame-studio-rational.ts'
import {
  ConflictDialog,
  DraftAttachmentsBar,
  FrameJobsSection,
  PlayerSection,
  SavedAnnotationsList,
  TargetSelectors,
} from './RevisionAnnotationsSections.tsx'
import { hasOriginalVision } from './RevisionPatchVision.tsx'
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

function initialDraft(
  workspaceId: string,
  projectId: string,
  data: RevisionWorkspaceData,
): RevisionDraftState {
  const key = draftStorageKey(workspaceId, projectId, data.edit.editId)
  if (typeof window !== 'undefined') {
    const saved = loadDraftState(window.localStorage, key)
    if (saved) return saved
  }
  return {
    body: '',
    targetRevision: data.currentRevision.revision,
    targetFlowVersion: data.edit.version,
    attachments: [],
  }
}

function makeFrameJobItem(
  job: CompletedFrameJobSummary,
  sequence: number,
  currentTargetVer: string,
): DraftAttachmentItem {
  const savedSeconds = fixedSecondsOf(job.requestedSeconds)
  return {
    id: `fj-${Date.now()}-${sequence}`,
    kind: 'frame_job',
    frameJobId: job.jobId,
    sequence,
    seconds: job.requestedSeconds,
    savedSeconds,
    versionId: job.sourceVersionId,
    sourceVersionId: job.sourceVersionId,
    fileName: job.fileName,
    marker: frameMarkerText(sequence, savedSeconds, job.sourceVersionId),
    label: `${Number(savedSeconds).toFixed(2)} 秒 · ${job.fileName}`,
    contentType: job.contentType,
    byteSize: job.byteSize,
    width: job.width,
    height: job.height,
    sha256: job.sha256,
    pts: job.pts,
    isHistorical: job.sourceVersionId !== currentTargetVer,
  }
}

async function captureVideoAttachment(
  video: HTMLVideoElement | null,
  workspaceId: string,
  projectId: string,
  sequence: number,
  currentTargetVer: string,
): Promise<DraftAttachmentItem> {
  if (!video || video.readyState < 2 || !video.videoWidth || video.seeking)
    throw new Error('播放器画面尚未加载完成，请稍后重试')
  const dims = screenshotDimensions(video.videoWidth, video.videoHeight, 0)
  const rawSeconds = String(Number(video.currentTime.toFixed(3)))
  const savedSeconds = fixedSecondsOf(rawSeconds)
  const shot = await createJpegBytes(video, dims.width, dims.height)
  const uploaded = await uploadProjectImage(workspaceId, projectId, {
    bytes: shot.bytes,
    fileName: `capture-${savedSeconds}s.jpg`,
    contentType: 'image/jpeg',
    name: `批注截图 ${savedSeconds}s`,
  })
  return {
    id: `cap-${Date.now()}-${sequence}`,
    kind: 'player_capture',
    assetId: uploaded.assetId,
    sequence,
    seconds: rawSeconds,
    savedSeconds,
    versionId: uploaded.versionId,
    sourceVersionId: currentTargetVer,
    fileName: uploaded.fileName,
    marker: frameMarkerText(sequence, savedSeconds, uploaded.versionId),
    label: `${Number(savedSeconds).toFixed(2)} 秒 · ${currentTargetVer}`,
    contentType: uploaded.contentType,
    byteSize: uploaded.byteSize,
    width: shot.width,
    height: shot.height,
    sha256: uploaded.sha256,
    isHistorical: false,
  }
}

async function staticImage(
  file: File,
  workspaceId: string,
  projectId: string,
  sequence: number,
): Promise<DraftAttachmentItem> {
  if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 5000000)
    throw new Error('请选择不超过 5 MB 的 PNG 或 JPEG 静图')
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  bitmap.close()
  if (width * height > 24000000) throw new Error('静图不得超过 2400 万像素')
  const uploaded = await uploadProjectImage(workspaceId, projectId, {
    bytes: file,
    fileName: file.name,
    name: file.name,
    contentType: file.type,
  })
  return {
    ...uploaded,
    id: 'static-' + crypto.randomUUID(),
    kind: 'static',
    sequence,
    width,
    height,
    label: uploaded.fileName,
    marker: '',
    seconds: '0.000',
    savedSeconds: '0.000',
    isHistorical: false,
  }
}

function useAnnotationDraft(props: Props) {
  const { workspaceId, projectId, data, onSaveAnnotation, onNotice, onError } = props
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const storageKey = draftStorageKey(workspaceId, projectId, data.edit.editId)
  const [draft, setDraft] = useState<RevisionDraftState>(() => initialDraft(workspaceId, projectId, data))
  const [capturing, setCapturing] = useState(false)
  const persist = (next: RevisionDraftState) => {
    setDraft(next)
    if (typeof window !== 'undefined') saveDraftState(window.localStorage, storageKey, next)
  }
  const attachJob = (job: CompletedFrameJobSummary) => {
    if (draft.attachments.length >= 3) return onError('每条批注最多绑定 3 张附件，请先移除一张')
    const item = makeFrameJobItem(job, draft.attachments.length + 1, activeVideoVersionOf(data))
    persist({
      ...draft,
      body: insertMarkerIntoBody(draft.body, item.marker),
      attachments: [...draft.attachments, item],
    })
    onNotice('已附历史取帧，仅用于定位。')
  }
  const capture = async (file?: File) => {
    if (draft.attachments.length >= 3) return onError('每条批注最多绑定 3 张附件')
    setCapturing(true)
    try {
      const sequence = draft.attachments.length + 1
      const item = file
        ? await staticImage(file, workspaceId, projectId, sequence)
        : await captureVideoAttachment(
            videoRef.current,
            workspaceId,
            projectId,
            sequence,
            activeVideoVersionOf(data),
          )
      persist({
        ...draft,
        body: file ? draft.body : insertMarkerIntoBody(draft.body, item.marker),
        attachments: [...draft.attachments, item],
      })
      onNotice(file ? '已添加静图，保存后可在改片时勾选此批注' : '已附上当前画面与时间码。')
    } catch (error) {
      onError(error instanceof Error ? error.message : '附图失败')
    } finally {
      setCapturing(false)
    }
  }
  const submit = async (conflictResolution?: ConflictResolution) => {
    if (!(await onSaveAnnotation({ ...draft, conflictResolution: conflictResolution ?? null }))) return
    if (typeof window !== 'undefined') clearDraftState(window.localStorage, storageKey)
    setDraft({
      body: '',
      targetRevision: data.currentRevision.revision,
      targetFlowVersion: data.edit.version,
      attachments: [],
    })
  }
  return { videoRef, draft, capturing, persist, attachJob, capture, submit }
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
