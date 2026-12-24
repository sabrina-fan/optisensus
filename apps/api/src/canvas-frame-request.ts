import { accessFail } from './access-policy.js'
import type { AssetRecord, VersionLinkRecord } from './asset-records.js'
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

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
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

function sourceNodeOf(document: CanvasDocument, sourceNodeId: string): CanvasNode {
  const source = document.nodes.find((node) => node.id === sourceNodeId)
  if (!source) return sourceFailure(`来源节点不存在：${sourceNodeId}`)
  if (source.type !== 'video') return sourceFailure('取帧仅支持视频来源节点')
  return source
}

function sourceMediaOf(document: CanvasDocument, source: CanvasNode): CanvasMediaSummary {
  const storageKey = source.metadata.storageKey
  if (typeof storageKey !== 'string' || storageKey.length === 0) {
    return sourceFailure('来源视频节点缺少媒体存储键')
  }
  const media = document.media.find((entry) => entry.storageKey === storageKey)
  if (!media) return sourceFailure('来源视频节点缺少媒体摘要')
  if (!normalizedContentType(media.mimeType).startsWith('video/')) {
    return sourceFailure('来源媒体必须是视频')
  }
  return media
}

type AssetReferenceFields = {
  assetId: string
  referenceId?: string
  versionId?: string
  versionLinkId?: string
}

function assetReferenceOf(source: CanvasNode): AssetReferenceFields {
  const reference = recordOf(source.metadata.assetReference)
  if (!reference) return sourceFailure('来源视频节点缺少素材引用，无法取帧')
  const assetId = nonEmptyText(reference.assetId)
  if (!assetId) return sourceFailure('来源素材引用缺少 assetId')
  const referenceId = nonEmptyText(reference.referenceId)
  const versionId = nonEmptyText(reference.versionId)
  const versionLinkId = nonEmptyText(reference.versionLinkId)
  return {
    assetId,
    ...(referenceId === undefined ? {} : { referenceId }),
    ...(versionId === undefined ? {} : { versionId }),
    ...(versionLinkId === undefined ? {} : { versionLinkId }),
  }
}

function linkForReference(
  links: readonly VersionLinkRecord[],
  asset: AssetRecord,
  reference: AssetReferenceFields,
): VersionLinkRecord {
  const explicit = reference.versionId ?? reference.versionLinkId
  if (explicit !== undefined) {
    const matched = links.find((link) => link.platformVersionId === explicit || link.id === explicit)
    if (!matched) return sourceFailure('素材版本引用不存在或无权访问')
    return matched
  }
  const current = links.find((link) => link.id === asset.currentVersionLinkId)
  if (!current) return sourceFailure('素材没有可用的当前版本')
  return current
}

async function assertActiveReference(input: {
  readonly assetId: string
  readonly referenceId: string
  readonly link: VersionLinkRecord
  readonly assetStore: AssetStore
  readonly workspaceId: string
  readonly ownerNamespace: string
}): Promise<void> {
  const matchedReferences = await input.assetStore.referencesForAsset(
    input.assetId,
    input.workspaceId,
    input.ownerNamespace,
  )
  const matched = matchedReferences.find((entry) => entry.id === input.referenceId)
  if (!matched) return sourceFailure('素材引用不存在或无权访问')
  if (matched.state !== 'active') return sourceFailure('素材引用已释放，无法取帧')
  if (matched.platformVersionId !== input.link.platformVersionId) {
    return sourceFailure('素材引用与来源视频版本不一致')
  }
}

function assertSourceMedia(
  media: CanvasMediaSummary,
  link: VersionLinkRecord,
  reference: AssetReferenceFields,
): void {
  if (reference.versionId !== undefined && link.platformVersionId !== reference.versionId) {
    sourceFailure('素材版本引用不一致')
  }
  const contentType = normalizedContentType(link.contentType)
  if (!contentType.startsWith('video/')) sourceFailure('Source asset must be video')
  if (normalizedContentType(media.mimeType) !== contentType) {
    sourceFailure('来源节点媒体类型与素材版本不一致')
  }
}

export async function resolveFrameSource(input: {
  readonly document: CanvasDocument
  readonly sourceNodeId: string
  readonly assetStore: AssetStore
  readonly workspaceId: string
  readonly ownerNamespace: string
}): Promise<FrameSourceContext> {
  const sourceNode = sourceNodeOf(input.document, input.sourceNodeId)
  const media = sourceMediaOf(input.document, sourceNode)
  const reference = assetReferenceOf(sourceNode)
  const asset = await input.assetStore.assetById(reference.assetId, input.workspaceId, input.ownerNamespace)
  if (!asset || asset.status !== 'active') return sourceFailure('来源素材不存在或不可用')
  const links = await input.assetStore.versionLinksForAsset(asset.id, input.workspaceId, input.ownerNamespace)
  const link = linkForReference(links, asset, reference)
  if (reference.referenceId !== undefined) {
    await assertActiveReference({
      assetId: asset.id,
      referenceId: reference.referenceId,
      link,
      assetStore: input.assetStore,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
    })
  }
  assertSourceMedia(media, link, reference)
  return { sourceNode, media, asset, link }
}
