import { resolveConnection, type LabConnectionInput } from './connection-rules.ts'
import {
  cloneJson,
  mimeMediaKind,
  nodeMediaKind,
  portsForNodeType,
  type LabDocument,
  type LabEdge,
  type LabMedia,
  type LabNode,
  type LabNodeType,
} from './model.ts'

export type ConnectResult = { ok: true; document: LabDocument; edge: LabEdge } | { ok: false; reason: string }

export type DeleteResult = {
  document: LabDocument
  deletedNodeIds: string[]
  deletedEdgeIds: string[]
  deletedMediaKeys: string[]
  protectedMediaKeys: string[]
  protectedAssetReferences: string[]
  releasedAssetReferences: string[]
}

export type DeriveInput = {
  sourceNodeId: string
  nodeId: string
  edgeId: string
  title: string
  type: LabNodeType
  media: LabMedia
  metadata?: Record<string, unknown>
  position?: { x: number; y: number }
}

export type DeriveResult =
  | { ok: true; document: LabDocument; node: LabNode; edge: LabEdge }
  | { ok: false; reason: string }

function nextEdgeId(doc: LabDocument): string {
  let serial = doc.edges.length + 1
  while (doc.edges.some((edge) => edge.id === `edge-${serial}`)) serial += 1
  return `edge-${serial}`
}

export function disconnectLabEdge(doc: LabDocument, edgeId: string): ConnectResult {
  const edge = doc.edges.find((item) => item.id === edgeId)
  if (!edge) return { ok: false, reason: '连线不存在：' + edgeId }
  return { ok: true, edge, document: { ...doc, edges: doc.edges.filter((item) => item !== edge) } }
}

export function connectLabNodes(doc: LabDocument, input: LabConnectionInput): ConnectResult {
  const resolved = resolveConnection(doc, input)
  if (!resolved.ok) return resolved
  const { fromNode, fromPort, toNode, toPort } = resolved
  const duplicate = doc.edges.some((edge) => edge.fromNodeId === fromNode.id && edge.toNodeId === toNode.id)
  if (duplicate) {
    return { ok: false, reason: `连线重复：${fromNode.id} → ${toNode.id}` }
  }
  const edge: LabEdge = {
    id: nextEdgeId(doc),
    fromNodeId: fromNode.id,
    fromPortId: fromPort.id,
    toNodeId: toNode.id,
    toPortId: toPort.id,
  }
  return {
    ok: true,
    document: { ...doc, nodes: doc.nodes, edges: [...doc.edges, edge], media: doc.media },
    edge,
  }
}

function lineageMetadata(source: LabNode): Record<string, unknown> {
  const metadata: Record<string, unknown> = { status: 'success' }
  const sourceKey = source.metadata.storageKey
  if (typeof sourceKey === 'string' && sourceKey.length > 0) {
    metadata.sourceNodeId = source.id
    metadata.sourceStorageKey = sourceKey
  }
  const assetReference = source.metadata.assetReference
  if (assetReference !== undefined) metadata.assetReference = cloneJson(assetReference)
  return metadata
}

function derivedFailure(doc: LabDocument, input: DeriveInput): string | null {
  if (doc.nodes.some((node) => node.id === input.nodeId)) return `节点 ID 重复：${input.nodeId}`
  if (doc.edges.some((edge) => edge.id === input.edgeId)) return `连线 ID 重复：${input.edgeId}`
  if (doc.media.some((entry) => entry.storageKey === input.media.storageKey)) {
    return `媒体存储键重复：${input.media.storageKey}`
  }
  const kind = nodeMediaKind(input.type)
  if (kind === null || kind === 'text') return `派生节点类型不支持：${input.type}`
  if (mimeMediaKind(input.media.mimeType) !== kind) {
    return `派生媒体类型必须是 ${kind}/*`
  }
  return null
}

export function deriveLabMedia(doc: LabDocument, input: DeriveInput): DeriveResult {
  const source = doc.nodes.find((node) => node.id === input.sourceNodeId)
  if (!source) return { ok: false, reason: `来源节点不存在：${input.sourceNodeId}` }
  const failure = derivedFailure(doc, input)
  if (failure) return { ok: false, reason: failure }
  const kind = nodeMediaKind(input.type)!
  const ports = portsForNodeType(input.type)
  const metadata: Record<string, unknown> = {
    ...lineageMetadata(source),
    storageKey: input.media.storageKey,
    mimeType: input.media.mimeType,
    bytes: input.media.bytes,
  }
  if (input.metadata !== undefined) Object.assign(metadata, input.metadata)
  const node: LabNode = {
    id: input.nodeId,
    type: input.type,
    title: input.title,
    position: input.position ?? {
      x: source.position.x + source.width + 96,
      y: source.position.y + source.height / 2 - 70,
    },
    width: 340,
    height: kind === 'audio' ? 140 : 180,
    ports,
    metadata,
  }
  const candidate: LabDocument = { nodes: [...doc.nodes, node], edges: doc.edges, media: doc.media }
  const resolved = resolveConnection(candidate, {
    fromNodeId: source.id,
    toNodeId: node.id,
  })
  if (!resolved.ok) return { ok: false, reason: resolved.reason }
  if (kind === null) return { ok: false, reason: '派生媒体类型无效' }
  const edge: LabEdge = {
    id: input.edgeId,
    fromNodeId: source.id,
    fromPortId: resolved.fromPort.id,
    toNodeId: node.id,
    toPortId: resolved.toPort.id,
  }
  return {
    ok: true,
    document: {
      nodes: [...doc.nodes, node],
      edges: [...doc.edges, edge],
      media: [...doc.media, input.media],
    },
    node,
    edge,
  }
}

function collectRefs(node: LabNode): { mediaKeys: Set<string>; references: Set<string> } {
  const mediaKeys = new Set<string>()
  const references = new Set<string>()
  const addKey = (value: unknown): void => {
    if (typeof value === 'string' && value.length > 0) mediaKeys.add(value)
  }
  addKey(node.metadata.storageKey)
  addKey(node.metadata.sourceStorageKey)
  addKey(node.metadata.originalStorageKey)
  const videoEdit = node.metadata.videoEdit
  if (typeof videoEdit === 'object' && videoEdit !== null && !Array.isArray(videoEdit)) {
    addKey((videoEdit as Record<string, unknown>).storageKey)
  }
  const addRef = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return
    const referenceId = (value as Record<string, unknown>).referenceId
    if (typeof referenceId === 'string' && referenceId.length > 0) references.add(referenceId)
  }
  addRef(node.metadata.assetReference)
  addRef(node.metadata.sourceAssetReference)
  return { mediaKeys, references }
}

function validateDeleteIds(doc: LabDocument, nodeIds: readonly string[]): string[] {
  if (!Array.isArray(nodeIds)) throw new Error('删除节点列表必须是数组')
  const ids: string[] = []
  for (const id of nodeIds) {
    if (typeof id !== 'string' || !doc.nodes.some((node) => node.id === id)) {
      throw new Error(`删除节点不存在：${String(id)}`)
    }
    if (!ids.includes(id)) ids.push(id)
  }
  return ids
}

function referenceOutcome(
  deletedRefs: { mediaKeys: Set<string>; references: Set<string> }[],
  remainingAssetRefs: ReadonlySet<string>,
  usedMedia: ReadonlySet<string>,
): { protectedRefs: string[]; releasedRefs: string[] } {
  const refMedia = new Map<string, Set<string>>()
  for (const refs of deletedRefs) {
    for (const reference of refs.references) {
      const keys = refMedia.get(reference) ?? new Set<string>()
      for (const key of refs.mediaKeys) keys.add(key)
      refMedia.set(reference, keys)
    }
  }
  const protectedRefs: string[] = []
  const releasedRefs: string[] = []
  for (const [reference, keys] of refMedia) {
    const stillUsed = remainingAssetRefs.has(reference) || [...keys].some((key) => usedMedia.has(key))
    if (stillUsed) protectedRefs.push(reference)
    else releasedRefs.push(reference)
  }
  return { protectedRefs: protectedRefs.sort(), releasedRefs: releasedRefs.sort() }
}

export function deleteLabNodes(doc: LabDocument, nodeIds: readonly string[]): DeleteResult {
  const deletedNodeIds = validateDeleteIds(doc, nodeIds)
  const removed = new Set(deletedNodeIds)
  const deletedNodes = doc.nodes.filter((node) => removed.has(node.id))
  const remainingNodes = doc.nodes.filter((node) => !removed.has(node.id))
  const deletedEdgeIds = doc.edges
    .filter((edge) => removed.has(edge.fromNodeId) || removed.has(edge.toNodeId))
    .map((edge) => edge.id)
  const remainingEdges = doc.edges.filter(
    (edge) => !removed.has(edge.fromNodeId) && !removed.has(edge.toNodeId),
  )
  const remainingRefs = remainingNodes.map(collectRefs)
  const usedMedia = new Set(remainingRefs.flatMap((entry) => [...entry.mediaKeys]))
  const remainingAssetRefs = new Set(remainingRefs.flatMap((entry) => [...entry.references]))
  const deletedRefs = deletedNodes.map(collectRefs)
  const deletedMedia = new Set(deletedRefs.flatMap((entry) => [...entry.mediaKeys]))
  const keptMedia = doc.media.filter((entry) => usedMedia.has(entry.storageKey))
  const deletedMediaKeys = doc.media
    .filter((entry) => !usedMedia.has(entry.storageKey))
    .map((entry) => entry.storageKey)
  const protectedMediaKeys = doc.media
    .filter((entry) => deletedMedia.has(entry.storageKey) && usedMedia.has(entry.storageKey))
    .map((entry) => entry.storageKey)
  const outcome = referenceOutcome(deletedRefs, remainingAssetRefs, usedMedia)
  return {
    document: { nodes: remainingNodes, edges: remainingEdges, media: keptMedia },
    deletedNodeIds,
    deletedEdgeIds,
    deletedMediaKeys,
    protectedMediaKeys,
    protectedAssetReferences: outcome.protectedRefs,
    releasedAssetReferences: outcome.releasedRefs,
  }
}
