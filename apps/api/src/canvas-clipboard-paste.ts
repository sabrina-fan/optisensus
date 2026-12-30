import { randomUUID } from 'node:crypto'
import {
  parseCanvasDocument,
  type CanvasNode,
  type CanvasEdge,
  type CanvasDocument,
  type CanvasJsonObject,
} from './canvas/index.ts'
import {
  MEDIA_PREFIX,
  REF_KEY,
  isRecord,
  deleted,
  type ClipboardSnapshot,
  type ClipboardPasteViewport,
  type ResolvedClipboardMedia,
} from './canvas-clipboard-snapshot.ts'
function bounds(nodes: readonly Pick<CanvasNode, 'position' | 'width' | 'height'>[]) {
  const left = Math.min(...nodes.map((node) => node.position.x))
  const top = Math.min(...nodes.map((node) => node.position.y))
  const right = Math.max(...nodes.map((node) => node.position.x + node.width))
  const bottom = Math.max(...nodes.map((node) => node.position.y + node.height))
  return { left, top, right, bottom }
}

function remapMentions(value: string, ids: ReadonlyMap<string, string>): string {
  return value.replace(/@\[node:([^\]]+)\]/gu, (token, id: string) => {
    const mapped = ids.get(id)
    return mapped ? '@[node:' + mapped + ']' : ''
  })
}

function remapText(value: string, ids: ReadonlyMap<string, string>, key: string, inDirector: boolean) {
  if (!inDirector && (key === 'groupId' || /nodeIds?$/iu.test(key))) return ids.get(value) ?? deleted
  if (inDirector && key === 'sourceRef') {
    const prefix = 'project-model:'
    if (value.startsWith(prefix)) {
      const mapped = ids.get(value.slice(prefix.length))
      return mapped ? prefix + mapped : deleted
    }
  }
  return remapMentions(value, ids)
}
function remapFields(record: Record<string, unknown>, ids: ReadonlyMap<string, string>, inDirector: boolean) {
  const result: Record<string, unknown> = {}
  for (const [childKey, child] of Object.entries(record)) {
    const clean = remapMetadata(child, ids, childKey, inDirector)
    if (clean !== deleted) result[childKey] = clean
  }
  return result
}

function remapMetadata(
  value: unknown,
  ids: ReadonlyMap<string, string>,
  key = '',
  inDirector = false,
): unknown {
  if (typeof value === 'string') return remapText(value, ids, key, inDirector)
  if (Array.isArray(value)) {
    return value.map((item) => remapMetadata(item, ids, key, inDirector)).filter((item) => item !== deleted)
  }
  if (!isRecord(value)) return value
  const nextDirector = inDirector || key === 'directorProject'
  let record = value
  if (nextDirector && typeof record.sourceNodeId === 'string') {
    const mapped = ids.get(record.sourceNodeId)
    if (!mapped) return deleted
    record = { ...record, sourceNodeId: mapped }
  }
  return remapFields(record, ids, nextDirector)
}

const pendingFields = new Set([
  'storageKey',
  'sourceStorageKey',
  'originalStorageKey',
  'assetReference',
  'sourceAssetReference',
  'dataUrl',
  'sha256',
  'bytes',
  'assetState',
])
function replaceBindingFields(
  record: Record<string, unknown>,
  resolved: ReadonlyMap<string, ResolvedClipboardMedia>,
  pending: boolean,
) {
  const result: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(record)) {
    if (pending && pendingFields.has(key)) continue
    const clean = replaceBindings(child, resolved, pending)
    if (clean !== deleted) result[key] = clean
  }
  return result
}

function replaceStorageKey(
  value: string,
  resolved: ReadonlyMap<string, ResolvedClipboardMedia>,
  pending: boolean,
) {
  if (!value.startsWith(MEDIA_PREFIX)) return value
  return pending ? deleted : (resolved.get(value)?.storageKey ?? deleted)
}
function replaceBindings(
  value: unknown,
  resolved: ReadonlyMap<string, ResolvedClipboardMedia>,
  pending: boolean,
): unknown {
  if (typeof value === 'string') return replaceStorageKey(value, resolved, pending)
  if (Array.isArray(value)) {
    return value.map((item) => replaceBindings(item, resolved, pending)).filter((item) => item !== deleted)
  }
  if (!isRecord(value)) return value
  if (typeof value[REF_KEY] === 'string') {
    if (pending) return deleted
    const entry = resolved.get(String(value[REF_KEY]))
    return entry?.reference ? { ...entry.reference } : deleted
  }
  return replaceBindingFields(value, resolved, pending)
}
const extensions = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['audio/mpeg', 'mp3'],
  ['audio/wav', 'wav'],
  ['audio/webm', 'webm'],
])
function extensionFor(mimeType: string) {
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
  return extensions.get(normalized) ?? 'bin'
}
function needsReselection(
  node: ClipboardSnapshot['nodes'][number],
  resolved: ReadonlyMap<string, ResolvedClipboardMedia>,
) {
  return (
    node.clipboard.unverifiable ||
    node.clipboard.mediaKeys.some((key) => {
      const entry = resolved.get(key)
      return !entry || entry.pending
    })
  )
}
function bindMetadata(
  node: ClipboardSnapshot['nodes'][number],
  ids: ReadonlyMap<string, string>,
  resolved: ReadonlyMap<string, ResolvedClipboardMedia>,
  mediaByStorageKey: Map<string, NonNullable<ResolvedClipboardMedia['media']>>,
) {
  const pending = needsReselection(node, resolved)
  let metadata = replaceBindings(node.metadata, resolved, pending) as Record<string, unknown>
  metadata = remapMetadata(metadata, ids) as Record<string, unknown>
  metadata = { ...metadata, status: 'idle' }
  if (pending) {
    metadata.assetState = 'needs_reselect'
  } else {
    for (const key of node.clipboard.mediaKeys) {
      const entry = resolved.get(key)
      if (entry?.media) mediaByStorageKey.set(entry.storageKey, entry.media)
    }
    if (typeof node.metadata.storageKey === 'string') {
      const binding = resolved.get(node.metadata.storageKey)
      if (binding?.reference) metadata.assetReference = binding.reference
    }
    if (typeof metadata.storageKey === 'string') {
      const media = mediaByStorageKey.get(metadata.storageKey)
      if (media) {
        metadata.mimeType = media.mimeType
        metadata.bytes = media.bytes
        metadata.sha256 = media.sha256
      }
    }
  }
  return { pending, metadata }
}
export function pasteClipboardSnapshot(input: {
  snapshot: ClipboardSnapshot
  target: CanvasDocument
  viewport: ClipboardPasteViewport
  resolved: ReadonlyMap<string, ResolvedClipboardMedia>
}): {
  document: CanvasDocument
  nodeIds: string[]
  edgeIds: string[]
  pendingAssetNodeIds: string[]
} {
  const { snapshot, target, viewport, resolved } = input
  const ids = new Map(snapshot.nodes.map((node) => [node.id, randomUUID()]))
  const box = bounds(snapshot.nodes)
  const dx = (viewport.width / 2 - viewport.x) / viewport.k - (box.left + box.right) / 2
  const dy = (viewport.height / 2 - viewport.y) / viewport.k - (box.top + box.bottom) / 2
  const pendingAssetNodeIds: string[] = []
  const mediaByStorageKey = new Map<string, NonNullable<ResolvedClipboardMedia['media']>>()

  const nodes: CanvasNode[] = snapshot.nodes.map((node) => {
    const id = ids.get(node.id)!
    const { pending, metadata } = bindMetadata(node, ids, resolved, mediaByStorageKey)
    if (pending) pendingAssetNodeIds.push(id)
    return {
      id,
      type: node.type,
      title: node.title,
      position: { x: node.position.x + dx, y: node.position.y + dy },
      width: node.width,
      height: node.height,
      ports: structuredClone(node.ports),
      metadata: metadata as CanvasJsonObject,
    }
  })

  const edges: CanvasEdge[] = snapshot.edges.map((edge) => ({
    ...edge,
    id: randomUUID(),
    fromNodeId: ids.get(edge.fromNodeId)!,
    toNodeId: ids.get(edge.toNodeId)!,
  }))
  const existingMediaKeys = new Set(target.media.map((entry) => entry.storageKey))
  const media = [...target.media]
  for (const mediaEntry of mediaByStorageKey.values()) {
    if (!existingMediaKeys.has(mediaEntry.storageKey)) media.push(mediaEntry)
  }
  const document = parseCanvasDocument({
    ...target,
    nodes: [...target.nodes, ...nodes],
    edges: [...target.edges, ...edges],
    media,
  })
  return {
    document,
    nodeIds: nodes.map((node) => node.id),
    edgeIds: edges.map((edge) => edge.id),
    pendingAssetNodeIds,
  }
}

export function clipboardStorageKey(
  pasteId: string,
  mediaKey: string,
  resolved: ResolvedClipboardMedia,
): ResolvedClipboardMedia {
  const mime = resolved.media?.mimeType ?? 'application/octet-stream'
  const index = /[0-9]+/u.exec(mediaKey)?.[0] ?? randomUUID().slice(0, 8)
  const storageKey = `clipboard:${pasteId}:${index}`
  const path = `clipboard/${pasteId}/${index}.${extensionFor(mime)}`
  return {
    ...resolved,
    storageKey,
    path,
    ...(resolved.media === undefined ? {} : { media: { ...resolved.media, storageKey, path } }),
  }
}
