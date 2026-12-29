'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  activeVideoVersionOf,
  clearDraftState,
  draftStorageKey,
  fixedSecondsOf,
  frameMarkerText,
  insertMarkerIntoBody,
  loadDraftState,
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
import { screenshotDimensions } from '../../../../../../lib/frame-studio-rational.ts'
import { createJpegBytes } from '../frame-jobs/frame-studio-workspace-model.ts'
import { useEditRevisionRequestControl } from './edit-revision-request-control.ts'

export type AnnotationDraftProps = {
  readonly workspaceId: string
  readonly projectId: string
  readonly data: RevisionWorkspaceData
  readonly onSaveAnnotation: (input: {
    body: string
    targetRevision: number
    targetFlowVersion: number
    conflictResolution?: ConflictResolution | null
    attachments: DraftAttachmentItem[]
  }) => Promise<boolean>
  readonly onNotice: (message: string) => void
  readonly onError: (message: string) => void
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

type DraftStore = {
  readonly storageKey: string
  readonly requestScope: string
  readonly requestControl: ReturnType<typeof useEditRevisionRequestControl>
  readonly draft: RevisionDraftState
  readonly draftRef: RefObject<RevisionDraftState>
  readonly setDraft: (next: RevisionDraftState) => void
  readonly persist: (next: RevisionDraftState) => void
}

function useDraftStore(props: Pick<AnnotationDraftProps, 'workspaceId' | 'projectId' | 'data'>): DraftStore {
  const { workspaceId, projectId, data } = props
  const storageKey = draftStorageKey(workspaceId, projectId, data.edit.editId)
  const [draft, setDraft] = useState<RevisionDraftState>(() => initialDraft(workspaceId, projectId, data))
  const draftRef = useRef(draft)
  draftRef.current = draft
  const requestScope = [
    workspaceId,
    projectId,
    data.edit.editId,
    data.edit.version,
    data.currentRevision.revision,
    activeVideoVersionOf(data),
  ].join('|')
  const requestControl = useEditRevisionRequestControl(requestScope)
  const persist = (next: RevisionDraftState) => {
    draftRef.current = next
    setDraft(next)
    if (typeof window !== 'undefined') saveDraftState(window.localStorage, storageKey, next)
  }
  return { storageKey, requestScope, requestControl, draft, draftRef, setDraft, persist }
}

async function createDraftAttachment(input: {
  readonly file?: File | undefined
  readonly props: AnnotationDraftProps
  readonly videoRef: RefObject<HTMLVideoElement | null>
  readonly sequence: number
}): Promise<DraftAttachmentItem> {
  const { file, props, videoRef, sequence } = input
  if (file) return staticImage(file, props.workspaceId, props.projectId, sequence)
  return captureVideoAttachment(
    videoRef.current,
    props.workspaceId,
    props.projectId,
    sequence,
    activeVideoVersionOf(props.data),
  )
}

function appendCaptured(input: {
  readonly file?: File | undefined
  readonly props: AnnotationDraftProps
  readonly store: DraftStore
  readonly item: DraftAttachmentItem
}): void {
  const { file, props, store, item } = input
  const currentDraft = store.draftRef.current
  if (currentDraft.attachments.length >= 3) {
    props.onError('每条批注最多绑定 3 张附件')
    return
  }
  store.persist({
    ...currentDraft,
    body: file ? currentDraft.body : insertMarkerIntoBody(currentDraft.body, item.marker),
    attachments: [...currentDraft.attachments, item],
  })
  props.onNotice(file ? '已添加静图，保存后可在改片时勾选此批注' : '已附上当前画面与时间码。')
}

type CaptureDraftInput = {
  readonly file?: File | undefined
  readonly props: AnnotationDraftProps
  readonly store: DraftStore
  readonly videoRef: RefObject<HTMLVideoElement | null>
  readonly setCapturing: (next: boolean) => void
}

async function captureDraft(input: CaptureDraftInput): Promise<void> {
  const { file, props, store, videoRef, setCapturing } = input
  if (store.draftRef.current.attachments.length >= 3) return props.onError('每条批注最多绑定 3 张附件')
  const lease = store.requestControl.begin()
  if (!lease) return
  setCapturing(true)
  try {
    const sequence = store.draftRef.current.attachments.length + 1
    const item = await createDraftAttachment({ file, props, videoRef, sequence })
    if (!store.requestControl.isCurrent(lease)) return
    appendCaptured({ file, props, store, item })
  } catch (error) {
    if (store.requestControl.isCurrent(lease)) {
      props.onError(error instanceof Error ? error.message : '附图失败')
    }
  } finally {
    if (store.requestControl.isCurrent(lease)) {
      setCapturing(false)
      store.requestControl.finish(lease)
    }
  }
}

async function submitDraft(
  props: AnnotationDraftProps,
  store: DraftStore,
  conflictResolution?: ConflictResolution,
): Promise<void> {
  const submitted = store.draftRef.current
  if (!(await props.onSaveAnnotation({ ...submitted, conflictResolution: conflictResolution ?? null })))
    return
  if (typeof window !== 'undefined') clearDraftState(window.localStorage, store.storageKey)
  const cleared: RevisionDraftState = {
    body: '',
    targetRevision: props.data.currentRevision.revision,
    targetFlowVersion: props.data.edit.version,
    attachments: [],
  }
  store.draftRef.current = cleared
  store.setDraft(cleared)
}

export function useAnnotationDraft(props: AnnotationDraftProps) {
  const { data, onNotice, onError } = props
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const store = useDraftStore(props)
  const [capturing, setCapturing] = useState(false)
  useEffect(() => {
    setCapturing(false)
  }, [store.requestScope])
  const attachJob = (job: CompletedFrameJobSummary) => {
    const currentDraft = store.draftRef.current
    if (currentDraft.attachments.length >= 3) return onError('每条批注最多绑定 3 张附件，请先移除一张')
    const item = makeFrameJobItem(job, currentDraft.attachments.length + 1, activeVideoVersionOf(data))
    store.persist({
      ...currentDraft,
      body: insertMarkerIntoBody(currentDraft.body, item.marker),
      attachments: [...currentDraft.attachments, item],
    })
    onNotice('已附历史取帧，仅用于定位。')
  }
  const capture = (file?: File) => captureDraft({ file, props, store, videoRef, setCapturing })
  const submit = (conflictResolution?: ConflictResolution) => submitDraft(props, store, conflictResolution)
  return { videoRef, draft: store.draft, capturing, persist: store.persist, attachJob, capture, submit }
}
