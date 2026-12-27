import { accessFail } from './access-policy.js'
import type { AssetRecord, ReferenceRecord, VersionLinkRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { normalizedContentType } from './asset-views.js'
import type { CanvasDocument, CanvasMediaSummary, CanvasNode } from './canvas/index.js'

export type CanvasFramePosition = 'first' | 'last' | 'current'

export type CanvasFrameCaptureRequest = {
  readonly expectedVersion: number
  readonly sourceNodeId: string
  readonly frame: CanvasFramePosition
  readonly currentTime?: number
  readonly previewTimeSeconds?: string | number
}

export type FrameSourceContext = {
  readonly sourceNode: CanvasNode
  readonly media: CanvasMediaSummary
  readonly asset: AssetRecord
  readonly link: VersionLinkRecord
}

type RecordValue = Record<string, unknown>

function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

function inputFailure(message: string): never {
  accessFail('CANVAS_FRAME_INPUT_INVALID', message, 400, 'canvas_frame_input_invalid')
}

function sourceFailure(message: string): never {
  accessFail('CANVAS_FRAME_SOURCE_INVALID', message, 422, 'canvas_frame_source_invalid')
}

function parsePosition(value: unknown): CanvasFramePosition {
  if (value === 'first' || value === 'last' || value === 'current') return value
  return inputFailure('取帧位置必须是首帧、尾帧或当前帧')
}

function parseExpectedVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    return inputFailure('expectedVersion 必须是正整数')
  }
  return value
}

function parseSourceNodeId(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) {
    return inputFailure('sourceNodeId 不合法')
  }
  return value
}

function parsePreviewTime(value: unknown): string | number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.length > 0 && value.length <= 32) return value
  return inputFailure('previewTimeSeconds 不合法')
}

function parseCurrentTime(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return inputFailure('currentTime 必须是有限数字')
  }
  return value
}

export function parseFrameCaptureRequest(body: unknown): CanvasFrameCaptureRequest {
  const input = recordOf(body)
  if (!input) return inputFailure('请求正文必须是对象')
  const expectedVersion = parseExpectedVersion(input.expectedVersion)
  const sourceNodeId = parseSourceNodeId(input.sourceNodeId)
  const frame = parsePosition(input.frame)
  const hasTime = Object.hasOwn(input, 'currentTime')
  const hasPreview = Object.hasOwn(input, 'previewTimeSeconds')
  if (frame === 'current') {
    if (hasTime === hasPreview) {
      return inputFailure('当前帧必须且只能提供 currentTime 或 previewTimeSeconds 之一')
    }
    return {
      expectedVersion,
      sourceNodeId,
      frame,
      ...(hasTime ? { currentTime: parseCurrentTime(input.currentTime) } : {}),
      ...(hasPreview ? { previewTimeSeconds: parsePreviewTime(input.previewTimeSeconds) } : {}),
    }
  }
  if (hasTime || hasPreview) return inputFailure('首帧或尾帧不接受播放时间')
  return { expectedVersion, sourceNodeId, frame }
}

type SourceKind = 'audio' | 'video'

function sourceNodeOf(document: CanvasDocument, sourceNodeId: string, kind: SourceKind): CanvasNode {
  const source = document.nodes.find((node) => node.id === sourceNodeId)
  if (!source) return sourceFailure(`来源节点不存在：${sourceNodeId}`)
  if (source.type !== kind) return sourceFailure('来源节点类型与媒体操作不一致')
  return source
}

type SourceRequest = {
  readonly document: CanvasDocument
  readonly sourceNodeId: string
  readonly canvasId?: string
  readonly assetStore: AssetStore
  readonly workspaceId: string
  readonly ownerNamespace: string
}
type Binding = Pick<FrameSourceContext, 'asset' | 'link'> & { referenceId?: string }

function scoped(input: SourceRequest, row: { workspaceId: string; ownerNamespace: string }) {
  // Direct asset lookups are already scoped by the store. Legacy projections omit scope columns.
  if (!input.canvasId)
    return agrees(row.workspaceId, input.workspaceId) && agrees(row.ownerNamespace, input.ownerNamespace)
  return row.workspaceId === input.workspaceId && row.ownerNamespace === input.ownerNamespace
}

function sourceMediaOf(document: CanvasDocument, key: unknown, kind: SourceKind) {
  if (typeof key !== 'string' || !key) return sourceFailure('来源节点缺少媒体存储键')
  const matches = document.media.filter((entry) => entry.storageKey === key)
  const media = matches[0]
  if (matches.length !== 1 || !media?.sha256 || media.bytes <= 0)
    return sourceFailure('来源节点缺少唯一媒体摘要')
  if (!normalizedContentType(media.mimeType).startsWith(kind + '/'))
    return sourceFailure('来源媒体与节点类型不一致')
  return media
}

function agrees(actual: unknown, expected: unknown) {
  return actual === undefined || actual === expected
}

function checkDeclaration(node: CanvasNode, media: CanvasMediaSummary) {
  const { bytes, sha256, mimeType } = node.metadata
  if (!agrees(bytes, media.bytes) || !agrees(sha256, media.sha256)) sourceFailure('节点与媒体摘要不一致')
  if (
    mimeType !== undefined &&
    (typeof mimeType !== 'string' ||
      normalizedContentType(mimeType) !== normalizedContentType(media.mimeType))
  )
    sourceFailure('节点与媒体类型不一致')
}

function matchesMedia(link: VersionLinkRecord, media: CanvasMediaSummary) {
  return (
    link.byteSize === media.bytes &&
    media.sha256 === link.sha256 &&
    normalizedContentType(link.contentType) === normalizedContentType(media.mimeType)
  )
}

function activeReference(input: SourceRequest, ref: ReferenceRecord, link: VersionLinkRecord) {
  return (
    scoped(input, ref) &&
    ref.state === 'active' &&
    ref.assetId === link.assetId &&
    ref.versionLinkId === link.id &&
    ref.platformVersionId === link.platformVersionId
  )
}

async function implicitBinding(input: SourceRequest, media: CanvasMediaSummary): Promise<Binding> {
  const { canvasId, workspaceId, ownerNamespace, assetStore } = input
  if (!canvasId || !media.sha256) return sourceFailure('来源节点缺少素材引用')
  const links = await assetStore.versionLinksBySha256(media.sha256, workspaceId, ownerNamespace)
  let found: Binding | undefined
  for (const link of links) {
    if (!scoped(input, link) || !matchesMedia(link, media)) continue
    const ref = await assetStore.referenceFor(canvasId, link.assetId, workspaceId, ownerNamespace)
    if (ref?.projectId !== canvasId || !activeReference(input, ref, link)) continue
    const asset = await activeAsset(input, link.assetId)
    if (found) return sourceFailure('当前画布存在多个匹配的素材版本')
    found = { asset, link, referenceId: ref.id }
  }
  return requireBinding(found)
}

function requireBinding(found: Binding | undefined) {
  return found ?? sourceFailure('当前画布没有可用的素材引用')
}

async function activeAsset(input: SourceRequest, assetId: string) {
  const asset = await input.assetStore.assetById(assetId, input.workspaceId, input.ownerNamespace)
  if (!asset || asset.id !== assetId || asset.status !== 'active' || !scoped(input, asset))
    return sourceFailure('来源素材不存在或不可用')
  return asset
}

function explicitLink(links: VersionLinkRecord[], asset: AssetRecord, reference: RecordValue) {
  const { versionId, versionLinkId } = reference
  return links.find(
    (link) =>
      agrees(link.assetId, asset.id) &&
      agrees(versionId, link.platformVersionId) &&
      agrees(versionLinkId, link.id) &&
      (versionId !== undefined || versionLinkId !== undefined || link.id === asset.currentVersionLinkId),
  )
}

async function directUpload(input: SourceRequest, binding: Binding, projectId: string) {
  const { asset, link } = binding
  if (projectId !== asset.projectId || !link.platformUploadId) return false
  const intent = await input.assetStore.uploadIntentFor(
    projectId,
    link.platformUploadId,
    input.workspaceId,
    input.ownerNamespace,
  )
  return (
    intent?.status === 'registered' &&
    intent.workbench === 'ic' &&
    intent.assetId === asset.id &&
    intent.platformVersionId === link.platformVersionId
  )
}

async function checkReference(input: SourceRequest, binding: Binding, id: unknown) {
  const { asset, link } = binding
  const { canvasId, workspaceId, ownerNamespace, assetStore } = input
  // Older depth and assistant callers perform their own project checks.
  if (id === undefined && !canvasId) return undefined
  const refs = await assetStore.referencesForAsset(asset.id, workspaceId, ownerNamespace)
  const ref = refs.find((entry) => (id === undefined ? entry.projectId === canvasId : entry.id === id))
  if (!ref || !activeReference(input, ref, link))
    return sourceFailure('素材引用不存在、已释放或与媒体版本不一致')
  // A workspace upload can be placed directly on a canvas before ZIP import.
  if (canvasId && ref.projectId !== canvasId && !(await directUpload(input, binding, ref.projectId)))
    return sourceFailure('素材引用不属于当前项目')
  return ref.id
}

async function resolveBinding(
  input: SourceRequest,
  media: CanvasMediaSummary,
  value: unknown,
): Promise<Binding> {
  if (value === undefined) return implicitBinding(input, media)
  const reference = recordOf(value)
  if (!reference || typeof reference.assetId !== 'string' || !reference.assetId)
    return sourceFailure('来源素材引用不合法')
  const asset = await activeAsset(input, reference.assetId)
  const links = await input.assetStore.versionLinksForAsset(asset.id, input.workspaceId, input.ownerNamespace)
  const link = explicitLink(links, asset, reference)
  if (!link || !scoped(input, link) || !matchesMedia(link, media))
    return sourceFailure('来源媒体与素材版本不一致')
  const referenceId = await checkReference(input, { asset, link }, reference.referenceId)
  return referenceId === undefined ? { asset, link } : { asset, link, referenceId }
}

function checkAlias(value: unknown, binding: Binding) {
  if (value === undefined) return
  const ref = recordOf(value)
  if (
    !ref ||
    ref.assetId !== binding.asset.id ||
    !agrees(ref.referenceId, binding.referenceId) ||
    !agrees(ref.versionId, binding.link.platformVersionId) ||
    !agrees(ref.versionLinkId, binding.link.id)
  )
    sourceFailure('同一存储键的素材版本冲突')
}

function checkKey(document: CanvasDocument, media: CanvasMediaSummary, binding: Binding) {
  for (const node of document.nodes) {
    const meta = node.metadata
    if (meta.storageKey === media.storageKey) {
      checkDeclaration(node, media)
      checkAlias(meta.assetReference, binding)
    }
    const origin = meta.sourceStorageKey ?? meta.originalStorageKey
    if ((origin ?? meta.storageKey) === media.storageKey) {
      checkAlias(meta.sourceAssetReference, binding)
      if (meta.derivedKind === 'video-frame' && meta.sourceAssetReference === undefined)
        checkAlias(meta.assetReference, binding)
    }
  }
}

export async function resolveCanvasMediaSource(input: SourceRequest, kind: SourceKind) {
  const sourceNode = sourceNodeOf(input.document, input.sourceNodeId, kind)
  const meta = sourceNode.metadata
  const media = sourceMediaOf(input.document, meta.storageKey, kind)
  const binding = await resolveBinding(input, media, meta.assetReference)
  checkKey(input.document, media, binding)
  if (meta.derivedKind === 'video-trim' || meta.derivedKind === 'audio-trim') {
    const original = sourceMediaOf(input.document, meta.sourceStorageKey ?? meta.originalStorageKey, kind)
    if (original === media) return sourceFailure('裁剪结果不能复用来源存储键')
    const source = await resolveBinding(input, original, meta.sourceAssetReference)
    checkKey(input.document, original, source)
  }
  return { sourceNode, media, ...binding }
}

export async function resolveFrameSource(input: SourceRequest): Promise<FrameSourceContext> {
  const { sourceNode, media, asset, link } = await resolveCanvasMediaSource(input, 'video')
  return { sourceNode, media, asset, link }
}
