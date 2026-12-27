'use client'

import type { ChangeEvent } from 'react'
import {
  completeStudioUpload,
  createStudioUpload,
  evaluateSourceReadiness,
  getStudioUpload,
  uploadStudioPart,
  type StudioUpload,
} from '../../../../../../lib/frame-studio-api.ts'
import {
  missingPartNumbers,
  partRange,
  readPendingUpload,
  writePendingUpload,
  type PendingUploadRecord,
  type StudioSourceKind,
} from '../../../../../../lib/frame-studio-job.ts'
import { partBoundsOf, sha256OfBlob, totalPartCount } from '../../../../../../lib/upload-stream.ts'
import {
  errorText,
  inferredVideoType,
  isVideoType,
  type UploadFlowState,
} from './frame-studio-workspace-model.ts'
import type { StudioSourceActions } from './frame-studio-source-actions.ts'
import type { StudioNoticeState, StudioSourceState } from './frame-studio-workspace-state.ts'

export type UploadActionDeps = {
  readonly base: string
  readonly workspaceId: string
  readonly projectId: string
  readonly source: StudioSourceState
  readonly notice: StudioNoticeState
  readonly sourceActions: StudioSourceActions
}

function writePending(deps: UploadActionDeps, record: PendingUploadRecord | null): void {
  writePendingUpload(window.localStorage, deps.workspaceId, deps.projectId, record)
}

function failedFlow(upload: StudioUpload, record: PendingUploadRecord, message: string): UploadFlowState {
  return { upload, record, status: 'failed', message }
}

function savingFlow(upload: StudioUpload, record: PendingUploadRecord, message: string): UploadFlowState {
  return { upload, record, status: 'uploading', message }
}

async function beginUpload(
  deps: UploadActionDeps,
  upload: StudioUpload,
  record: PendingUploadRecord,
  resume: boolean,
): Promise<StudioUpload> {
  deps.source.setSourceBusy(true)
  deps.notice.setActionError(null)
  deps.source.setUploadFlow({
    upload,
    record,
    status: 'uploading',
    message: resume ? '续签同一上传并继续未完成分片' : '开始上传分片',
  })
  const partialReadiness = await evaluateSourceReadiness(deps.base, {
    kind: 'upload',
    uploadId: upload.uploadId,
  })
  if (partialReadiness.ok && !resume) deps.source.setReadiness(partialReadiness.data)
  return upload
}

function uploadPlanValid(upload: StudioUpload, file: File): boolean {
  return (
    upload.byteSize === file.size &&
    Number.isSafeInteger(upload.partSizeBytes) &&
    upload.partSizeBytes > 0 &&
    upload.partCount === totalPartCount(file.size, upload.partSizeBytes)
  )
}

async function uploadOnePart(
  deps: UploadActionDeps,
  latest: StudioUpload,
  record: PendingUploadRecord,
  file: File,
  partNumber: number,
): Promise<boolean> {
  const range = partRange(record.byteSize, latest.partSizeBytes, partNumber)
  const slice = file.slice(range.start, range.end)
  deps.source.setUploadFlow({
    upload: latest,
    record,
    status: 'uploading',
    message: `上传第 ${partNumber}/${latest.partCount} 片`,
  })
  const uploaded = await uploadStudioPart(
    deps.base,
    latest.uploadId,
    partNumber,
    slice,
    latest.contentType,
    latest.direct,
  )
  if (!uploaded.ok) {
    const pendingState = failedFlow(
      latest,
      record,
      `第 ${partNumber} 片上传中断：${errorText(uploaded.error)}`,
    )
    deps.source.setPendingUpload(pendingState)
    deps.source.setUploadFlow(pendingState)
    deps.source.setSourceBusy(false)
    writePending(deps, record)
    deps.notice.setActionError(uploaded.error)
    const view = await evaluateSourceReadiness(deps.base, { kind: 'upload', uploadId: latest.uploadId })
    if (view.ok) deps.source.setReadiness(view.data)
    return false
  }
  Object.assign(latest, {
    uploadedParts: [...latest.uploadedParts, { partNumber, byteSize: slice.size, sha256: '' }].sort(
      (left, right) => left.partNumber - right.partNumber,
    ),
  })
  deps.source.setUploadFlow(savingFlow(latest, record, `第 ${partNumber} 片已完成`))
  const race = await evaluateSourceReadiness(deps.base, { kind: 'upload', uploadId: latest.uploadId })
  if (race.ok) deps.source.setReadiness(race.data)
  return true
}

async function completeUploadFlow(
  deps: UploadActionDeps,
  latest: StudioUpload,
  record: PendingUploadRecord,
): Promise<void> {
  deps.source.setUploadFlow({
    upload: latest,
    record,
    status: 'completing',
    message: '所有分片已传完，核对并登记版本',
  })
  const asNewVersion = deps.source.uploadAsNewVersion && deps.source.selectedAssetId.length > 0
  const complete = await completeStudioUpload(deps.base, latest.uploadId, {
    sha256: record.sha256,
    name: `${record.fileName} 素材`,
    category: 'video',
    purpose: 'source',
    ...(asNewVersion ? { assetId: deps.source.selectedAssetId } : {}),
  })
  if (!complete.ok) {
    const pendingState = failedFlow(latest, record, `登记版本失败：${errorText(complete.error)}`)
    deps.source.setPendingUpload(pendingState)
    deps.source.setUploadFlow(pendingState)
    deps.source.setSourceBusy(false)
    deps.notice.setActionError(complete.error)
    writePending(deps, record)
    return
  }
  const completed = complete.data
  writePending(deps, null)
  deps.source.setPendingUpload(null)
  const doneUpload: StudioUpload = { ...latest, status: 'ready', versionId: completed.version.versionId }
  deps.source.setUploadFlow(savingFlow(doneUpload, record, `已登记版本 ${completed.version.versionId}`))
  deps.source.setSelectedAssetId(completed.asset.id)
  await deps.sourceActions.refreshAssets()
  deps.source.setSourceBusy(false)
  const kind: StudioSourceKind = deps.source.sourceKind
  await deps.sourceActions.selectSourceVersion(completed.asset, completed.version, kind)
  deps.source.setUploadFlow({
    upload: doneUpload,
    record,
    status: 'completed',
    message: `完成：版本 ${completed.version.versionId}`,
  })
  deps.notice.setNoticeSafe(
    `上传完成并登记一次：${completed.version.versionId} · ${completed.version.fileName}`,
  )
}

async function verifiedParts(upload: StudioUpload, file: File) {
  for (const part of upload.uploadedParts) {
    const range = partBoundsOf(file.size, upload.partSizeBytes, part.partNumber)
    if (!range || part.byteSize !== range.end - range.start) return false
    if ((await sha256OfBlob(file.slice(range.start, range.end))) !== part.sha256) return false
  }
  return true
}

async function runUploadAttempt(
  deps: UploadActionDeps,
  upload: StudioUpload,
  file: File,
  record: PendingUploadRecord,
  resume: boolean,
): Promise<void> {
  if (
    !uploadPlanValid(upload, file) ||
    record.contentType !== upload.contentType ||
    !(await verifiedParts(upload, file))
  ) {
    deps.source.setSourceBusy(false)
    deps.notice.setActionError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: '上传会话响应异常',
      network: false,
    })
    return
  }
  const latest = await beginUpload(deps, upload, record, resume)
  const missing = missingPartNumbers(latest)
  for (const partNumber of missing) {
    if (deps.source.uploadCancelRef.current) return
    const succeeded = await uploadOnePart(deps, latest, record, file, partNumber)
    if (!succeeded) return
  }
  await completeUploadFlow(deps, latest, record)
}

async function handleStartUpload(deps: UploadActionDeps): Promise<void> {
  const file = deps.source.selectedFile
  if (!file) {
    deps.notice.setActionError({
      status: 400,
      code: 'FILE_REQUIRED',
      message: '请先选择合成片源文件',
      network: false,
    })
    return
  }
  const contentType = inferredVideoType(file.name, file.type)
  if (!isVideoType(contentType)) {
    deps.notice.setActionError({
      status: 400,
      code: 'SOURCE_TYPE_UNSUPPORTED',
      message: '仅支持合成 MP4/WebM/MOV 视频',
      network: false,
    })
    return
  }
  const sha256 = await sha256OfBlob(file)
  const created = await createStudioUpload(deps.base, {
    fileName: file.name,
    contentType,
    byteSize: file.size,
  })
  if (!created.ok) {
    deps.notice.setActionError(created.error)
    return
  }
  const upload = created.data.upload
  const record: PendingUploadRecord = {
    uploadId: upload.uploadId,
    fileName: file.name,
    byteSize: file.size,
    contentType,
    sha256,
    ...(upload.direct ? { direct: true } : {}),
    createdAt: new Date().toISOString(),
  }
  writePending(deps, record)
  deps.source.setPendingUpload({ upload, record, status: 'uploading', message: '上传会话已创建' })
  await runUploadAttempt(deps, upload, file, record, false)
}

async function handleResumeUpload(deps: UploadActionDeps): Promise<void> {
  const file = deps.source.selectedFile
  if (!file) {
    deps.notice.setActionError({
      status: 400,
      code: 'FILE_REQUIRED',
      message: '请重选同一文件以续传',
      network: false,
    })
    return
  }
  const record =
    deps.source.pendingUpload?.record ??
    readPendingUpload(window.localStorage, deps.workspaceId, deps.projectId)
  if (!record) {
    deps.notice.setActionError({
      status: 400,
      code: 'NO_PENDING_UPLOAD',
      message: '当前没有待续传上传',
      network: false,
    })
    return
  }
  if (file.name !== record.fileName || file.size !== record.byteSize) {
    deps.notice.setActionError({
      status: 400,
      code: 'UPLOAD_RESUME_MISMATCH',
      message: '所选文件与待续传上传不一致，请选同一文件',
      network: false,
    })
    return
  }
  const sha256 = await sha256OfBlob(file)
  if (sha256 !== record.sha256) {
    deps.notice.setActionError({
      status: 400,
      code: 'UPLOAD_RESUME_DIGEST',
      message: '文件摘要与待续传上传不一致，不能写入其他对象',
      network: false,
    })
    return
  }
  const fetched = await getStudioUpload(deps.base, record.uploadId, record.direct)
  if (!fetched.ok) {
    deps.notice.setActionError(fetched.error)
    return
  }
  const upload = fetched.data.upload
  if (upload.status !== 'pending') {
    deps.notice.setActionError({
      status: 409,
      code: 'UPLOAD_NOT_PENDING',
      message: '该上传已结束，不能续传',
      network: false,
    })
    return
  }
  await runUploadAttempt(deps, upload, file, record, true)
}

function handleFileSelected(deps: UploadActionDeps, event: ChangeEvent<HTMLInputElement>): void {
  const file = event.target.files?.[0] ?? null
  deps.source.setSelectedFile(file)
  deps.notice.setActionError(null)
}

async function restorePendingUpload(deps: UploadActionDeps, isMounted: () => boolean): Promise<void> {
  const record = readPendingUpload(window.localStorage, deps.workspaceId, deps.projectId)
  if (!record) return
  const result = await getStudioUpload(deps.base, record.uploadId)
  if (!isMounted()) return
  if (!result.ok) {
    writePending(deps, null)
    deps.source.setUploadFlow({
      upload: {
        uploadId: record.uploadId,
        status: 'failed',
        fileName: record.fileName,
        contentType: record.contentType,
        byteSize: record.byteSize,
        partSizeBytes: 0,
        partCount: 0,
        uploadedParts: [],
        expiresAt: '',
      },
      record,
      status: 'failed',
      message: errorText(result.error),
    })
    return
  }
  const upload = result.data.upload
  if (upload.status === 'pending') {
    deps.source.setPendingUpload({ upload, record, status: 'partial', message: '已加载待续传会话' })
    deps.source.setUploadFlow({
      upload,
      record,
      status: 'partial',
      message: `可续传同一上传 ${upload.uploadId}`,
    })
    deps.notice.setNoticeSafe(`发现未完成上传 ${upload.uploadId}：重选同一文件后可续签续传`)
  } else {
    deps.source.setPendingUpload(null)
  }
}

export function useStudioUploadActions(deps: UploadActionDeps) {
  return {
    restorePending: (isMounted: () => boolean) => restorePendingUpload(deps, isMounted),
    handleFileSelected: (event: ChangeEvent<HTMLInputElement>) => handleFileSelected(deps, event),
    handleStartUpload: () => handleStartUpload(deps),
    handleResumeUpload: () => handleResumeUpload(deps),
  }
}

export type StudioUploadActions = ReturnType<typeof useStudioUploadActions>
