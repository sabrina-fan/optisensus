'use client'

import { useEffect, useRef, type ClipboardEvent, type RefObject } from 'react'
import type { StudioDisplay } from '../../../../../../lib/frame-studio-api.ts'
import {
  MAX_STUDIO_ATTACHMENT_BYTES,
  MAX_STUDIO_ATTACHMENT_PIXELS,
  addCurrentAttachment,
  addStaticAttachment,
  removeAttachment,
  sniffStaticImageType,
  type StudioAttachmentState,
  type StudioStaticImageType,
} from '../../../../../../lib/frame-studio-attachments.ts'
import { sha256Hex } from '../../../../../../lib/frame-studio-job.ts'
import {
  savedSecondsOfPoint,
  screenshotDimensions,
  type FrameMapping,
  type FrameMediaTime,
} from '../../../../../../lib/frame-studio-rational.ts'
import {
  createJpegBytes,
  type FrameProofState,
  type SourceSelection,
} from './frame-studio-workspace-model.ts'
import type { StudioAttachmentStateValue } from './frame-studio-workspace-state.ts'

type AttachmentActionContext = {
  readonly state: StudioAttachmentStateValue
  readonly setNoticeSafe: (message: string) => void
  readonly getCurrentSource: (() => SourceSelection | null) | null
}

type PreparedStaticFile =
  | {
      readonly ok: true
      readonly bytes: Uint8Array
      readonly contentType: StudioStaticImageType
      readonly width: number
      readonly height: number
      readonly sha256: string
    }
  | { readonly ok: false; readonly message: string }

type StaticFileContext = {
  readonly videoRef: RefObject<HTMLVideoElement | null>
  readonly selectedSource: SourceSelection | null
  readonly display: StudioDisplay | null
  readonly point: FrameMediaTime | null
  readonly sourceFirstPts: number
  readonly proof: FrameProofState
  readonly mapping: FrameMapping | null
}

function updateAttachments(ctx: AttachmentActionContext, next: StudioAttachmentState): void {
  ctx.state.attachmentStateRef.current = next
  ctx.state.setAttachmentState(next)
}

function revokeAttachmentPreview(ctx: AttachmentActionContext, id: string): void {
  const url = ctx.state.previewUrlsRef.current[id]
  if (!url) return
  if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  const next = { ...ctx.state.previewUrlsRef.current }
  delete next[id]
  ctx.state.previewUrlsRef.current = next
  ctx.state.setAttachmentPreviews(next)
}

function dropCurrentAttachment(ctx: AttachmentActionContext, message?: string): boolean {
  const current = ctx.state.attachmentStateRef.current.items.find((entry) => entry.kind === 'current')
  ctx.state.currentAttachmentPointRef.current = null
  if (!current) return false
  const removed = removeAttachment(ctx.state.attachmentStateRef.current, current.id)
  updateAttachments(ctx, removed.state)
  revokeAttachmentPreview(ctx, current.id)
  if (message !== undefined) ctx.setNoticeSafe(message)
  return true
}

function clearAttachmentPreviews(ctx: AttachmentActionContext): void {
  for (const url of Object.values(ctx.state.previewUrlsRef.current)) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  }
  ctx.state.previewUrlsRef.current = {}
  ctx.state.setAttachmentPreviews({})
  ctx.state.currentAttachmentPointRef.current = null
}

function removeAttachmentById(ctx: AttachmentActionContext, id: string): void {
  const result = removeAttachment(ctx.state.attachmentStateRef.current, id)
  const removedLabel = result.removed
    ? `已移除附件序 ${result.removed.sequence}，并同步删除标记`
    : '附件不存在'
  updateAttachments(ctx, result.state)
  if (result.removed?.kind === 'current') ctx.state.currentAttachmentPointRef.current = null
  revokeAttachmentPreview(ctx, id)
  ctx.setNoticeSafe(removedLabel)
}

async function decodeImageSize(
  bytes: Uint8Array,
  type: StudioStaticImageType,
): Promise<{ width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(new Blob([bytes.buffer as ArrayBuffer], { type }))
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  } catch {
    return null
  }
}

async function prepareStaticFile(file: File): Promise<PreparedStaticFile> {
  if (file.size === 0) return { ok: false, message: '空图片不能作为附件，已拒绝且不残留标记' }
  if (file.size > MAX_STUDIO_ATTACHMENT_BYTES) {
    return { ok: false, message: '图片超过 5,000,000 字节上限，已拒绝且不残留标记' }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.byteLength === 0) return { ok: false, message: '空图片不能作为附件，已拒绝且不残留标记' }
  if (bytes.byteLength > MAX_STUDIO_ATTACHMENT_BYTES) {
    return { ok: false, message: '图片超过 5,000,000 字节上限，已拒绝且不残留标记' }
  }
  const type = sniffStaticImageType(bytes)
  if (type === undefined) {
    return { ok: false, message: '图片无法解码或并非静态 PNG/JPEG/WebP，已拒绝且不残留标记' }
  }
  const declared = file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase()
  if (declared !== type) {
    return { ok: false, message: '图片内容类型与声明不一致或类型不支持，已拒绝且不残留标记' }
  }
  const size = await decodeImageSize(bytes, type)
  if (size === null) return { ok: false, message: '图片无法解码，已拒绝且不残留标记' }
  if (size.width * size.height > MAX_STUDIO_ATTACHMENT_PIXELS) {
    return { ok: false, message: '图片超过 2400 万像素上限，已拒绝且不残留标记' }
  }
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const sha256 = await sha256Hex(copy.buffer)
  return { ok: true, bytes, contentType: type, width: size.width, height: size.height, sha256 }
}

type StaticFileCommit = {
  readonly currentSource: SourceSelection
  readonly point: FrameMediaTime | null
  readonly sourceFirstPts: number
}

type StaticFileBatchInput = {
  readonly currentSource: SourceSelection | null
  readonly point: FrameMediaTime | null
  readonly sourceFirstPts: number
}

function commitStaticFile(
  ctx: AttachmentActionContext,
  file: File,
  input: StaticFileCommit,
  prepared: Extract<PreparedStaticFile, { ok: true }>,
): void {
  ctx.state.attachmentCounterRef.current += 1
  const id = `static-${ctx.state.attachmentCounterRef.current}`
  const saved = input.point ? savedSecondsOfPoint(input.point, input.sourceFirstPts) : '0.000'
  const attempted = addStaticAttachment(ctx.state.attachmentStateRef.current, {
    id,
    fileName: file.name,
    declaredType: file.type,
    bytes: prepared.bytes,
    width: prepared.width,
    height: prepared.height,
    seconds: saved,
    versionId: input.currentSource.versionId,
    sourceFileName: input.currentSource.fileName,
    sha256: prepared.sha256,
  })
  if (!attempted.ok) {
    ctx.state.setAttachmentError(attempted.message)
    return
  }
  updateAttachments(ctx, attempted.state)
  const url = URL.createObjectURL(file)
  ctx.state.previewUrlsRef.current = { ...ctx.state.previewUrlsRef.current, [id]: url }
  ctx.state.setAttachmentPreviews(ctx.state.previewUrlsRef.current)
  ctx.setNoticeSafe(`已添加静态附图：${attempted.item.label} · ${attempted.item.marker}`)
}

function currentSourceMatches(
  ctx: AttachmentActionContext,
  currentSource: SourceSelection | null,
): currentSource is SourceSelection {
  const activeSource = ctx.getCurrentSource ? ctx.getCurrentSource() : currentSource
  return !!currentSource && activeSource?.versionId === currentSource.versionId
}

async function addOneStaticFile(
  ctx: AttachmentActionContext,
  file: File,
  input: StaticFileBatchInput,
): Promise<'continue' | 'stop'> {
  const currentSource = input.currentSource
  if (!currentSourceMatches(ctx, currentSource)) {
    ctx.state.setAttachmentError('请先核对源视频版本，再添加静态附图')
    return 'stop'
  }
  const prepared = await prepareStaticFile(file)
  if (!prepared.ok) {
    ctx.state.setAttachmentError(prepared.message)
    return 'continue'
  }
  if (!currentSourceMatches(ctx, currentSource)) return 'stop'
  commitStaticFile(
    ctx,
    file,
    { currentSource, point: input.point, sourceFirstPts: input.sourceFirstPts },
    prepared,
  )
  return 'continue'
}

async function addStaticFiles(
  ctx: AttachmentActionContext,
  files: readonly File[],
  currentSource: SourceSelection | null,
  point: FrameMediaTime | null,
  sourceFirstPts = 0,
): Promise<void> {
  if (ctx.state.attachmentBusyRef.current) return
  ctx.state.attachmentBusyRef.current = true
  ctx.state.setAttachmentError('')
  try {
    for (const file of files) {
      const outcome = await addOneStaticFile(ctx, file, { currentSource, point, sourceFirstPts })
      if (outcome === 'stop') break
    }
  } finally {
    ctx.state.attachmentBusyRef.current = false
  }
}

function filesFromItems(items: DataTransferItemList): File[] {
  const files: File[] = []
  for (const item of items) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (file) files.push(file)
  }
  return files
}

function addUniqueFiles(files: File[], candidates: FileList): void {
  for (const file of candidates) {
    if (!files.some((entry) => entry.name === file.name && entry.size === file.size)) files.push(file)
  }
}

function clipboardFilesOf(event: ClipboardEvent<HTMLDivElement>): File[] {
  const files: File[] = []
  const items = event.clipboardData?.items
  if (items) files.push(...filesFromItems(items))
  const clipboardFiles = event.clipboardData?.files
  if (clipboardFiles) addUniqueFiles(files, clipboardFiles)
  return files
}

function handlePaste(
  ctx: AttachmentActionContext,
  event: ClipboardEvent<HTMLDivElement>,
  currentSource: SourceSelection | null,
  point: FrameMediaTime | null,
  sourceFirstPts = 0,
): void {
  const files = clipboardFilesOf(event)
  if (files.length === 0) return
  event.preventDefault()
  void addStaticFiles(ctx, files, currentSource, point, sourceFirstPts)
}

type CapturedCurrentInput = {
  readonly video: HTMLVideoElement
  readonly selectedSource: SourceSelection
  readonly display: StudioDisplay
  readonly point: FrameMediaTime
  readonly sourceFirstPts: number
  readonly proof: Extract<NonNullable<FrameProofState>, { ok: true }>
}

function captureInputOf(input: StaticFileContext): CapturedCurrentInput | null {
  const video = input.videoRef.current
  if (!video || !input.selectedSource || !input.display || !input.point) return null
  if (!input.proof?.ok || input.mapping === null) return null
  return {
    video,
    selectedSource: input.selectedSource,
    display: input.display,
    point: input.point,
    sourceFirstPts: input.sourceFirstPts,
    proof: input.proof,
  }
}

async function attachCurrent(ctx: AttachmentActionContext, input: StaticFileContext): Promise<void> {
  const captured = captureInputOf(input)
  if (!captured) return
  if (ctx.state.attachmentBusyRef.current) return
  ctx.state.attachmentBusyRef.current = true
  ctx.state.setAttachmentError('')
  try {
    const { display } = captured
    const dims = screenshotDimensions(display.displayWidth, display.displayHeight, 0)
    if (dims.width !== display.screenshotWidth || dims.height !== display.screenshotHeight) {
      ctx.state.setAttachmentError('截图规格与探测展示尺寸不一致，已阻止附图')
      return
    }
    const shot = await createJpegBytes(captured.video, dims.width, dims.height)
    const sha = await sha256Hex(shot.bytes.buffer as ArrayBuffer)
    if (ctx.getCurrentSource && ctx.getCurrentSource()?.versionId !== captured.selectedSource.versionId)
      return
    commitCurrentAttachment(ctx, { shot, ...captured, sha })
  } catch (error) {
    ctx.state.setAttachmentError(error instanceof Error ? error.message : '截取当前帧失败')
  } finally {
    ctx.state.attachmentBusyRef.current = false
  }
}

function commitCurrentAttachment(
  ctx: AttachmentActionContext,
  args: {
    shot: { bytes: Uint8Array; width: number; height: number }
    selectedSource: SourceSelection
    display: StudioDisplay
    point: FrameMediaTime
    sourceFirstPts: number
    proof: Extract<NonNullable<FrameProofState>, { ok: true }>
    sha: string
  },
): void {
  ctx.state.attachmentCounterRef.current += 1
  const { shot, selectedSource, display, point, sourceFirstPts, proof, sha } = args
  const id = `current-${ctx.state.attachmentCounterRef.current}-${point.pts}`
  const attempted = addCurrentAttachment(ctx.state.attachmentStateRef.current, {
    id,
    bytes: shot.bytes,
    width: shot.width,
    height: shot.height,
    savedSeconds: savedSecondsOfPoint(point, sourceFirstPts),
    versionId: selectedSource.versionId,
    fileName: selectedSource.fileName,
    displayWidth: display.displayWidth,
    displayHeight: display.displayHeight,
    sha256: sha,
  })
  if (!attempted.ok) {
    ctx.state.setAttachmentError(attempted.message)
    return
  }
  updateAttachments(ctx, attempted.state)
  ctx.state.currentAttachmentPointRef.current = {
    id: attempted.item.id,
    versionId: selectedSource.versionId,
    pts: point.pts,
  }
  const blob = new Blob([shot.bytes.buffer as ArrayBuffer], { type: 'image/jpeg' })
  const url = URL.createObjectURL(blob)
  ctx.state.previewUrlsRef.current = { ...ctx.state.previewUrlsRef.current, [id]: url }
  ctx.state.setAttachmentPreviews(ctx.state.previewUrlsRef.current)
  ctx.setNoticeSafe(
    `已附当前帧：${attempted.item.label} · ${attempted.item.marker} · 实际 PTS ${proof.actualPts}`,
  )
}

export function useStudioAttachmentActions(
  attachments: StudioAttachmentStateValue,
  setNoticeSafe: (message: string) => void,
  getCurrentSource?: () => SourceSelection | null,
) {
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  const currentSource = getCurrentSource ? () => (mountedRef.current ? getCurrentSource() : null) : null
  const ctx: AttachmentActionContext = { state: attachments, setNoticeSafe, getCurrentSource: currentSource }
  return {
    attachmentState: attachments.attachmentState,
    currentAttachmentPointRef: attachments.currentAttachmentPointRef,
    setAttachmentError: (message: string) => ctx.state.setAttachmentError(message),
    updateAttachments: (next: StudioAttachmentState) => updateAttachments(ctx, next),
    dropCurrentAttachment: (message?: string) => dropCurrentAttachment(ctx, message),
    clearAttachmentPreviews: () => clearAttachmentPreviews(ctx),
    removeAttachmentById: (id: string) => removeAttachmentById(ctx, id),
    addStaticFiles: (
      files: readonly File[],
      currentSource: SourceSelection | null,
      point: FrameMediaTime | null,
      sourceFirstPts = 0,
    ) => addStaticFiles(ctx, files, currentSource, point, sourceFirstPts),
    handlePaste: (
      event: ClipboardEvent<HTMLDivElement>,
      currentSource: SourceSelection | null,
      point: FrameMediaTime | null,
      sourceFirstPts = 0,
    ) => handlePaste(ctx, event, currentSource, point, sourceFirstPts),
    attachCurrent: (input: StaticFileContext) => attachCurrent(ctx, input),
  }
}

export type StudioAttachmentActions = ReturnType<typeof useStudioAttachmentActions>
