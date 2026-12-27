import { parseCanvasDocument } from './document.ts'
import { cloneJsonObject } from './json.ts'
import { connectionViolation, mimeMediaKind, nodeMediaKind } from './media.ts'
import { trimFrameRange, frameIndexAt, lastVideoFrameIndex } from './timing.ts'
import type {
  CanvasDocument,
  CanvasEdge,
  CanvasJson,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
  CanvasNodeType,
} from './types.ts'
import { failDocument } from './validate.ts'

type CanvasDeriveBaseInput = {
  sourceNodeId: string
  nodeId: string
  edgeId: string
  title: string
  media: CanvasMediaSummary
  assetReference?: CanvasJsonObject
  position?: { x: number; y: number }
}

export type CanvasAudioExtractInput = CanvasDeriveBaseInput

export type CanvasTrimInput = CanvasDeriveBaseInput & {
  kind: 'audio' | 'video'
  trim: { start: number; end: number }
  duration: number
  fps?: number
  vfr?: boolean
}

export type CanvasFrameCaptureInput = CanvasDeriveBaseInput & {
  frame: 'first' | 'last' | 'current'
  duration: number
  fps: number
  currentTime?: number
}

type CanvasDeriveResult = {
  document: CanvasDocument
  node: CanvasNode
  edge: CanvasEdge
}

type CanvasNodeDeleteResult = {
  document: CanvasDocument
  deletedNodeIds: string[]
  deletedEdgeIds: string[]
  deletedMediaKeys: string[]
  protectedMediaKeys: string[]
  protectedAssetReferences: string[]
  releasedAssetReferences: string[]
}

type DeriveContext = {
  doc: CanvasDocument
  source: CanvasNode
  input: CanvasDeriveBaseInput
  type: CanvasNodeType
  metadata: CanvasJsonObject
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return failDocument(`${label}必须是有限数字`)
  }
  return value
}

function positive(value: unknown, label: string): number {
  const number = finite(value, label)
  if (number <= 0) failDocument(`${label}必须大于 0`)
  return number
}

function requireSource(
  doc: CanvasDocument,
  sourceNodeId: string,
  allowed: readonly CanvasNodeType[],
): CanvasNode {
  const source = doc.nodes.find((node) => node.id === sourceNodeId)
  if (!source) failDocument(`来源节点不存在：${sourceNodeId}`)
  if (!allowed.includes(source.type)) failDocument(`来源节点类型不支持该操作：${source.type}`)
  return source
}

function requireMediaKind(media: CanvasMediaSummary, expected: 'image' | 'audio' | 'video'): void {
  if (mimeMediaKind(media.mimeType) !== expected) {
    failDocument(`派生媒体类型必须是 ${expected}/*`)
  }
}

function requireUniqueIds(doc: CanvasDocument, input: CanvasDeriveBaseInput): void {
  if (doc.nodes.some((node) => node.id === input.nodeId)) {
    failDocument(`节点 ID 重复：${input.nodeId}`)
  }
  if (doc.edges.some((edge) => edge.id === input.edgeId)) {
    failDocument(`连线 ID 重复：${input.edgeId}`)
  }
  if (doc.media.some((entry) => entry.storageKey === input.media.storageKey)) {
    failDocument(`媒体存储键重复：${input.media.storageKey}`)
  }
}

function outputPortOf(node: CanvasNode): CanvasNodePort {
  const outputs = node.ports.filter((port) => port.direction === 'output')
  const port = outputs.find((entry) => entry.id === 'out') ?? outputs[0]
  if (!port) failDocument(`来源节点缺少输出端口：${node.id}`)
  return port
}

function derivedPorts(type: CanvasNodeType): CanvasNodePort[] {
  const kind = nodeMediaKind(type)
  if (kind === null || kind === 'text') return []
  return [
    { id: 'in', direction: 'input', mediaType: kind },
    { id: 'out', direction: 'output', mediaType: kind },
  ]
}

function lineageMetadata(source: CanvasNode, input: CanvasDeriveBaseInput): CanvasJsonObject {
  const metadata: CanvasJsonObject = { status: 'success' }
  const sourceKey = source.metadata.storageKey
  if (typeof sourceKey === 'string' && sourceKey.length > 0) {
    metadata.sourceNodeId = source.id
    metadata.sourceStorageKey = sourceKey
  }
  const origin = source.metadata.assetReference
  if (input.assetReference !== undefined) {
    metadata.assetReference = cloneJsonObject(input.assetReference, failDocument)
    if (origin !== undefined) metadata.sourceAssetReference = cloneJsonObject(origin, failDocument)
  } else if (origin !== undefined) {
    // Historical frames and unbound editor drafts carry the source in assetReference.
    metadata.assetReference = cloneJsonObject(origin, failDocument)
  }
  return metadata
}

function appendDerived(context: DeriveContext): CanvasDeriveResult {
  const { doc, source, input, type, metadata } = context
  requireUniqueIds(doc, input)
  const ports = derivedPorts(type)
  const fromPort = outputPortOf(source)
  const toPort = ports.find((port) => port.id === 'in')
  if (!toPort) failDocument(`派生节点缺少输入端口：${type}`)
  const node: CanvasNode = {
    id: input.nodeId,
    type,
    title: input.title,
    position: input.position ?? {
      x: source.position.x + source.width + 96,
      y: source.position.y + source.height / 2 - 80,
    },
    width: 340,
    height: 160,
    ports,
    metadata,
  }
  const violation = connectionViolation(source, fromPort, node, toPort)
  if (violation) failDocument(`非法连线：${violation}`)
  const edge: CanvasEdge = {
    id: input.edgeId,
    fromNodeId: source.id,
    fromPortId: fromPort.id,
    toNodeId: node.id,
    toPortId: toPort.id,
  }
  const next = parseCanvasDocument({
    ...doc,
    nodes: [...doc.nodes, node],
    edges: [...doc.edges, edge],
    media: [...doc.media, input.media],
  })
  return resultOf(next, input.nodeId, input.edgeId)
}

function resultOf(document: CanvasDocument, nodeId: string, edgeId: string): CanvasDeriveResult {
  const node = document.nodes.find((entry) => entry.id === nodeId)
  const edge = document.edges.find((entry) => entry.id === edgeId)
  if (!node || !edge) throw new Error('派生节点写入失败')
  return { document, node, edge }
}

function baseMetadata(
  source: CanvasNode,
  input: CanvasDeriveBaseInput,
  derived: CanvasJsonObject,
): CanvasJsonObject {
  return {
    ...lineageMetadata(source, input),
    storageKey: input.media.storageKey,
    mimeType: input.media.mimeType,
    bytes: input.media.bytes,
    ...derived,
  }
}

export function deriveAudioTrack(documentInput: unknown, input: CanvasAudioExtractInput): CanvasDeriveResult {
  const doc = parseCanvasDocument(documentInput)
  const source = requireSource(doc, input.sourceNodeId, ['video', 'audio'])
  requireMediaKind(input.media, 'audio')
  const metadata = baseMetadata(source, input, { derivedKind: 'audio-extract' })
  return appendDerived({ doc, source, input, type: 'audio', metadata })
}

function validateTrim(input: CanvasTrimInput): { start: number; end: number; duration: number } {
  const duration = positive(input.duration, '媒体时长')
  const start = finite(input.trim.start, '裁剪开始时间')
  const end = finite(input.trim.end, '裁剪结束时间')
  if (start < 0 || end <= start || end > duration + 1e-9) {
    failDocument('裁剪起止时间超出媒体范围')
  }
  if (Math.round((end - start) * 100) < 50) failDocument('裁剪区间至少保留 0.5 秒')
  return { start, end, duration }
}

function videoTiming(input: CanvasTrimInput, range: ReturnType<typeof validateTrim>): CanvasJsonObject {
  if (input.kind !== 'video') return {}
  if (input.vfr === true) {
    const startMs = Math.round(range.start * 1000)
    const endMs = Math.round(range.end * 1000)
    return { vfr: true, trimMs: { startMs, endMs } }
  }
  if (input.fps === undefined) failDocument('视频裁剪必须提供帧率')
  const fps = positive(input.fps, '帧率')
  return { frameRange: trimFrameRange(range.start, range.end, fps, range.duration) }
}

export function deriveTrimmedMedia(documentInput: unknown, input: CanvasTrimInput): CanvasDeriveResult {
  const doc = parseCanvasDocument(documentInput)
  const source = requireSource(doc, input.sourceNodeId, [input.kind])
  requireMediaKind(input.media, input.kind)
  const range = validateTrim(input)
  const metadata = baseMetadata(source, input, {
    derivedKind: input.kind === 'video' ? 'video-trim' : 'audio-trim',
    trim: { start: range.start, end: range.end },
    durationMs: Math.round((range.end - range.start) * 1000),
    ...videoTiming(input, range),
  })
  return appendDerived({ doc, source, input, type: input.kind, metadata })
}

function requirePngFrame(media: CanvasMediaSummary): void {
  requireMediaKind(media, 'image')
  const normalized = media.mimeType.split(';', 1)[0]!.trim().toLowerCase()
  if (normalized !== 'image/png') failDocument('取帧输出必须是 image/png')
}

function frameTimeOf(input: CanvasFrameCaptureInput, duration: number): number {
  const safeEnd = Math.max(0, duration - 0.001)
  if (input.frame === 'first') return 0
  if (input.frame === 'last') return safeEnd
  if (input.frame !== 'current') return failDocument('取帧位置无效')
  if (input.currentTime === undefined) failDocument('当前帧必须提供播放时间')
  const currentTime = finite(input.currentTime, '播放时间')
  if (currentTime < 0 || currentTime > safeEnd + 1e-9) {
    failDocument('当前帧无法定位：播放时间超出视频范围')
  }
  return currentTime
}

export function captureVideoFrame(
  documentInput: unknown,
  input: CanvasFrameCaptureInput,
): CanvasDeriveResult {
  const doc = parseCanvasDocument(documentInput)
  const source = requireSource(doc, input.sourceNodeId, ['video'])
  requirePngFrame(input.media)
  const duration = positive(input.duration, '视频时长')
  const fps = positive(input.fps, '帧率')
  const timeSeconds = frameTimeOf(input, duration)
  const frameIndex = frameIndexAt(timeSeconds, fps, duration)
  if (frameIndex < 0 || frameIndex > lastVideoFrameIndex(fps, duration)) {
    failDocument('当前帧无法定位：超出视频帧范围')
  }
  const metadata = baseMetadata(source, input, {
    derivedKind: 'video-frame',
    framePosition: input.frame,
    frameIndex,
    timeSeconds,
    fps,
  })
  return appendDerived({ doc, source, input, type: 'image', metadata })
}

function collectNestedStorageKeys(value: unknown, addKey: (key: unknown) => void): void {
  if (!Array.isArray(value)) return
  for (const item of value) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
    addKey((item as CanvasJsonObject).storageKey)
  }
}

function collectEditRefs(node: CanvasNode, addKey: (key: unknown) => void): void {
  const videoEdit = node.metadata.videoEdit
  if (typeof videoEdit === 'object' && videoEdit !== null && !Array.isArray(videoEdit)) {
    addKey((videoEdit as CanvasJsonObject).storageKey)
  }
  const directorProject = node.metadata.directorProject
  if (typeof directorProject === 'object' && directorProject !== null && !Array.isArray(directorProject)) {
    collectNestedStorageKeys((directorProject as CanvasJsonObject).assets, addKey)
  }
  collectNestedStorageKeys(node.metadata.sourceAssets, addKey)
}

function collectNodeRefs(node: CanvasNode): { mediaKeys: Set<string>; references: Set<string> } {
  const mediaKeys = new Set<string>()
  const references = new Set<string>()
  const addKey = (value: unknown): void => {
    if (typeof value === 'string' && value.length > 0) mediaKeys.add(value)
  }
  addKey(node.metadata.storageKey)
  addKey(node.metadata.sourceStorageKey)
  addKey(node.metadata.originalStorageKey)
  collectEditRefs(node, addKey)
  const addRef = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return
    const referenceId = (value as CanvasJsonObject).referenceId
    if (typeof referenceId === 'string' && referenceId.length > 0) references.add(referenceId)
  }
  addRef(node.metadata.assetReference)
  addRef(node.metadata.sourceAssetReference)
  return { mediaKeys, references }
}

function validateDeleteIds(doc: CanvasDocument, nodeIds: readonly string[]): string[] {
  if (!Array.isArray(nodeIds)) failDocument('删除节点列表必须是数组')
  const unique: string[] = []
  const seen = new Set<string>()
  for (const id of nodeIds) {
    if (typeof id !== 'string' || !doc.nodes.some((node) => node.id === id)) {
      failDocument(`删除节点不存在：${String(id)}`)
    }
    if (!seen.has(id)) {
      seen.add(id)
      unique.push(id)
    }
  }
  return unique
}

function clearRemovedGroups(remainingNodes: CanvasNode[], removed: ReadonlySet<string>): void {
  for (const node of remainingNodes) {
    const groupId = node.metadata.groupId
    if (typeof groupId === 'string' && removed.has(groupId)) delete node.metadata.groupId
  }
}

function collectReferenceMedia(
  deletedRefs: readonly { mediaKeys: Set<string>; references: Set<string> }[],
): Map<string, Set<string>> {
  const refMedia = new Map<string, Set<string>>()
  for (const refs of deletedRefs) {
    for (const reference of refs.references) {
      const keys = refMedia.get(reference) ?? new Set<string>()
      for (const key of refs.mediaKeys) keys.add(key)
      refMedia.set(reference, keys)
    }
  }
  return refMedia
}

function classifyAssetReferences(
  refMedia: ReadonlyMap<string, Set<string>>,
  remainingAssetRefs: ReadonlySet<string>,
  usedMedia: ReadonlySet<string>,
): { protectedAssetReferences: string[]; releasedAssetReferences: string[] } {
  const protectedRefs: string[] = []
  const releasedRefs: string[] = []
  for (const [reference, keys] of refMedia) {
    const stillUsed = remainingAssetRefs.has(reference) || [...keys].some((key) => usedMedia.has(key))
    if (stillUsed) protectedRefs.push(reference)
    else releasedRefs.push(reference)
  }
  return { protectedAssetReferences: protectedRefs.sort(), releasedAssetReferences: releasedRefs.sort() }
}

export type CanvasReleasedAssetReference = {
  referenceId: string
  assetId: string
  mediaKeys: string[]
}

export type CanvasResourceDiff = {
  changedNodeIds: string[]
  releasedAssetReferences: CanvasReleasedAssetReference[]
}

function referenceIdentity(value: CanvasJson | undefined): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  return ['assetId', 'versionLinkId', 'referenceId', 'versionId']
    .map((key) => {
      const field = (value as CanvasJsonObject)[key]
      return typeof field === 'string' ? field : ''
    })
    .join(':')
}

function resourceIdentity(node: CanvasNode): string {
  const refs = collectNodeRefs(node)
  const importRequestId =
    typeof node.metadata.importRequestId === 'string' ? node.metadata.importRequestId : ''
  return JSON.stringify([
    node.type,
    importRequestId,
    [...refs.mediaKeys].sort(),
    [...refs.references].sort(),
    referenceIdentity(node.metadata.assetReference),
    referenceIdentity(node.metadata.sourceAssetReference),
  ])
}

export function diffCanvasNodeResources(previousInput: unknown, nextInput: unknown): CanvasResourceDiff {
  const previous = parseCanvasDocument(previousInput)
  const next = parseCanvasDocument(nextInput)
  const nextById = new Map(next.nodes.map((node) => [node.id, node]))
  const changedNodes = previous.nodes.filter((node) => {
    const current = nextById.get(node.id)
    return !current || resourceIdentity(node) !== resourceIdentity(current)
  })
  const nextRefs = next.nodes.map(collectNodeRefs)
  const usedMedia = new Set(nextRefs.flatMap((entry) => [...entry.mediaKeys]))
  const remainingAssetRefs = new Set(nextRefs.flatMap((entry) => [...entry.references]))
  const candidates = new Map<string, { assetId: string; mediaKeys: Set<string> }>()
  for (const node of changedNodes) {
    const refs = collectNodeRefs(node)
    for (const referenceId of refs.references) {
      const candidate = candidates.get(referenceId) ?? { assetId: '', mediaKeys: new Set<string>() }
      for (const field of ['assetReference', 'sourceAssetReference'] as const) {
        const reference = node.metadata[field]
        if (
          reference &&
          typeof reference === 'object' &&
          !Array.isArray(reference) &&
          reference.referenceId === referenceId &&
          typeof reference.assetId === 'string'
        ) {
          candidate.assetId = reference.assetId
        }
      }
      for (const key of refs.mediaKeys) candidate.mediaKeys.add(key)
      candidates.set(referenceId, candidate)
    }
  }
  const releasedAssetReferences: CanvasReleasedAssetReference[] = []
  for (const [referenceId, candidate] of candidates) {
    if (remainingAssetRefs.has(referenceId)) continue
    if ([...candidate.mediaKeys].some((key) => usedMedia.has(key))) continue
    if (!candidate.assetId) continue
    releasedAssetReferences.push({
      referenceId,
      assetId: candidate.assetId,
      mediaKeys: [...candidate.mediaKeys].sort(),
    })
  }
  return {
    changedNodeIds: changedNodes.map((node) => node.id).sort(),
    releasedAssetReferences: releasedAssetReferences.sort((left, right) =>
      left.referenceId.localeCompare(right.referenceId),
    ),
  }
}

export function deleteCanvasNodes(
  documentInput: unknown,
  nodeIds: readonly string[],
): CanvasNodeDeleteResult {
  const doc = parseCanvasDocument(documentInput)
  const deletedNodeIds = validateDeleteIds(doc, nodeIds)
  const removed = new Set(deletedNodeIds)
  const deletedNodes = doc.nodes.filter((node) => removed.has(node.id))
  const remainingNodes = doc.nodes.filter((node) => !removed.has(node.id))
  clearRemovedGroups(remainingNodes, removed)
  const deletedEdgeIds = doc.edges
    .filter((edge) => removed.has(edge.fromNodeId) || removed.has(edge.toNodeId))
    .map((edge) => edge.id)
  const remainingEdges = doc.edges.filter(
    (edge) => !removed.has(edge.fromNodeId) && !removed.has(edge.toNodeId),
  )
  const remainingRefs = remainingNodes.map(collectNodeRefs)
  const usedMedia = new Set(remainingRefs.flatMap((entry) => [...entry.mediaKeys]))
  const remainingAssetRefs = new Set(remainingRefs.flatMap((entry) => [...entry.references]))
  const deletedRefs = deletedNodes.map(collectNodeRefs)
  const deletedMedia = new Set(deletedRefs.flatMap((entry) => [...entry.mediaKeys]))
  const keptMedia = doc.media.filter((entry) => usedMedia.has(entry.storageKey))
  const deletedMediaKeys = doc.media
    .filter((entry) => !usedMedia.has(entry.storageKey))
    .map((entry) => entry.storageKey)
  const protectedMediaKeys = doc.media
    .filter((entry) => deletedMedia.has(entry.storageKey) && usedMedia.has(entry.storageKey))
    .map((entry) => entry.storageKey)
  const referenceOutcome = classifyAssetReferences(
    collectReferenceMedia(deletedRefs),
    remainingAssetRefs,
    usedMedia,
  )
  const document = parseCanvasDocument({
    ...doc,
    nodes: remainingNodes,
    edges: remainingEdges,
    media: keptMedia,
  })
  return {
    document,
    deletedNodeIds,
    deletedEdgeIds,
    deletedMediaKeys,
    protectedMediaKeys,
    ...referenceOutcome,
  }
}
