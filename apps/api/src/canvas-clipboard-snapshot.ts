import { authoringFields, omitField, idleStatus, sensitiveValue } from './canvas-clipboard-fields.ts'
import {
  CanvasError,
  type CanvasDocument,
  type CanvasEdge,
  type CanvasJson,
  type CanvasJsonObject,
  type CanvasNode,
} from './canvas/index.ts'

export const MEDIA_PREFIX = '__optisensus_clipboard_media_'
export const REF_KEY = '__optisensus_clipboard_ref'
type ClipboardAssetRef = {
  assetId: string
  versionId: string
  referenceId?: string
  versionLinkId?: string
}

export type ClipboardSnapshotMedia = {
  key: string
  hasFile?: boolean
  assetId?: string
  versionId?: string
  referenceId?: string
  versionLinkId?: string
  mimeType?: string
  bytes?: number
  sha256?: string
  unavailable?: boolean
}

type ClipboardSnapshotNode = CanvasNode & {
  clipboard: {
    mediaKeys: string[]
    unverifiable: boolean
  }
}

export type ClipboardSnapshot = {
  schema: 'optisensus.canvas-clipboard/1'
  nodes: ClipboardSnapshotNode[]
  edges: CanvasEdge[]
  media: ClipboardSnapshotMedia[]
}

export type ClipboardPasteViewport = {
  x: number
  y: number
  k: number
  width: number
  height: number
}

export type ResolvedClipboardMedia = {
  key: string
  storageKey: string
  path: string
  reference?: {
    assetId: string
    versionLinkId: string
    referenceId: string
    versionId: string
  }
  media?: {
    storageKey: string
    path: string
    mimeType: string
    bytes: number
    sha256: string
  }
  pending: boolean
}

type RecordValue = Record<string, unknown>
export const deleted = Symbol('deleted')

export function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

type ParsedReference = { present: boolean; ref?: ClipboardAssetRef }
function recordRef(value: unknown): ParsedReference {
  if (value === undefined) return { present: false }
  if (!isRecord(value)) return { present: true }
  const assetId = text(value.assetId)
  const versionId = text(value.versionId)
  if (!assetId || !versionId) return { present: true }
  const ref: ClipboardAssetRef = { assetId, versionId }
  for (const key of ['referenceId', 'versionLinkId'] as const) {
    if (value[key] === undefined) continue
    const id = text(value[key])
    if (!id) return { present: true }
    ref[key] = id
  }
  return { present: true, ref }
}

function mergeReference(entry: ClipboardSnapshotMedia, ref: ClipboardAssetRef) {
  if (entry.assetId && (entry.assetId !== ref.assetId || entry.versionId !== ref.versionId))
    throw new CanvasError('INVALID_CANVAS_DOCUMENT', '同一媒体的素材引用不一致')
  for (const key of ['referenceId', 'versionLinkId'] as const) {
    if (entry[key] && entry[key] !== ref[key]) entry.unavailable = true
  }
  if (!entry.assetId) Object.assign(entry, ref)
}
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

const bindingKeys = new Set([
  'storageKey',
  'sourceStorageKey',
  'originalStorageKey',
  'assetReference',
  'sourceAssetReference',
])
class SnapshotBuilder {
  private readonly entries: ClipboardSnapshotMedia[] = []
  private readonly byStorageKey = new Map<string, ClipboardSnapshotMedia>()
  private readonly byReference = new Map<string, string>()

  constructor(private readonly document: CanvasDocument) {}

  private mediaSummary(storageKey: string) {
    return this.document.media.find((entry) => entry.storageKey === storageKey)
  }

  private addEntry(
    key: string,
    storageKey: string | undefined,
    ref: ClipboardAssetRef | undefined,
    unavailable: boolean,
  ): string {
    const summary = storageKey ? this.mediaSummary(storageKey) : undefined
    const nextKey = MEDIA_PREFIX + this.entries.length + '__'
    const entry: ClipboardSnapshotMedia = { key: nextKey, ...ref }
    if (summary) {
      entry.hasFile = true
      entry.mimeType = summary.mimeType
      entry.bytes = summary.bytes
      if (summary.sha256 !== undefined) entry.sha256 = summary.sha256
    }
    if (unavailable) entry.unavailable = true
    this.entries.push(entry)
    this.byStorageKey.set(key, entry)
    if (ref) this.byReference.set(`${ref.assetId}\u0000${ref.versionId}`, nextKey)
    return nextKey
  }

  mediaToken(storageKey: string, explicit: ParsedReference): string {
    const { ref, present } = explicit
    const entry = this.byStorageKey.get(storageKey)
    if (!entry) return this.addEntry(storageKey, storageKey, ref, present && !ref)
    if (present && !ref) entry.unavailable = true
    if (ref) mergeReference(entry, ref)
    return entry.key
  }
  referenceToken(ref: ParsedReference, fallbackStorageKey?: string): string {
    if (fallbackStorageKey) return this.mediaToken(fallbackStorageKey, ref)
    if (ref.ref) {
      const key = `${ref.ref.assetId}\u0000${ref.ref.versionId}`
      const existing = this.byReference.get(key)
      if (existing) return existing
    }
    return this.addEntry('', undefined, ref.ref, ref.ref === undefined)
  }

  private binding(value: RecordValue, key: string, used: Set<string>) {
    const raw = value[key]
    if (key === 'assetReference' || key === 'sourceAssetReference') {
      const storageKey =
        key === 'sourceAssetReference'
          ? (text(value.sourceStorageKey) ?? text(value.originalStorageKey))
          : text(value.storageKey)
      const token = this.referenceToken(recordRef(raw), storageKey)
      used.add(token)
      return { [REF_KEY]: token }
    }
    const storageKey = text(raw)
    if (!storageKey) return deleted
    const ref = key === 'storageKey' ? value.assetReference : value.sourceAssetReference
    const token = this.mediaToken(storageKey, recordRef(ref))
    used.add(token)
    return token
  }

  private field(
    value: RecordValue,
    key: string,
    used: Set<string>,
    inDirector: boolean,
  ): CanvasJson | typeof deleted {
    if (key === REF_KEY || omitField(key, inDirector)) return deleted
    const raw = value[key]
    if (idleStatus(key, raw)) return 'idle'
    if (bindingKeys.has(key)) return this.binding(value, key, used)
    if (typeof raw === 'string' && sensitiveValue(key, raw)) return deleted
    return this.sanitize(raw, used, inDirector || key === 'directorProject')
  }

  sanitize(value: unknown, used: Set<string>, inDirector: boolean): CanvasJson | typeof deleted {
    if (typeof value === 'string') return sensitiveValue('', value) ? deleted : value
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
    if (Array.isArray(value))
      return value
        .map((item: unknown) => this.sanitize(item, used, inDirector))
        .filter((item) => item !== deleted)
    if (!isRecord(value)) return deleted
    const result: CanvasJsonObject = {}
    for (const key of Object.keys(value)) {
      const clean = this.field(value, key, used, inDirector)
      if (clean !== deleted) result[key] = clean
    }
    return result
  }
  entriesValue(): ClipboardSnapshotMedia[] {
    return this.entries
  }
}

function validNode(node: unknown) {
  return (
    isRecord(node) &&
    typeof node.id === 'string' &&
    typeof node.type === 'string' &&
    isRecord(node.position) &&
    isRecord(node.metadata) &&
    isRecord(node.clipboard) &&
    Array.isArray(node.clipboard.mediaKeys)
  )
}
function validMedia(media: unknown) {
  return isRecord(media) && typeof media.key === 'string' && media.key.startsWith(MEDIA_PREFIX)
}
function validEdge(edge: unknown) {
  return (
    isRecord(edge) &&
    typeof edge.id === 'string' &&
    typeof edge.fromNodeId === 'string' &&
    typeof edge.toNodeId === 'string'
  )
}
function validList(value: unknown, max: number, valid: (item: unknown) => boolean, min = 0) {
  if (!Array.isArray(value) || value.length < min || value.length > max) return false
  for (const item of value) if (!valid(item)) return false
  return true
}
export function parseClipboardSnapshotPayload(value: unknown): ClipboardSnapshot {
  if (
    !isRecord(value) ||
    value.schema !== 'optisensus.canvas-clipboard/1' ||
    !validList(value.nodes, 500, validNode, 1) ||
    !validList(value.media, 2000, validMedia) ||
    !validList(value.edges, 2000, validEdge)
  ) {
    throw new CanvasError('CANVAS_CLIPBOARD_UNAVAILABLE', '剪贴板快照无效')
  }
  return value as unknown as ClipboardSnapshot
}

function expandSelection(document: CanvasDocument, selectedIds: readonly string[]) {
  if (selectedIds.length === 0) {
    throw new CanvasError('CANVAS_CLIPBOARD_SELECTION_INVALID', '请选择要复制的节点或分组')
  }
  const byId = new Map(document.nodes.map((node) => [node.id, node]))
  const selected = new Set<string>()
  for (const id of selectedIds) {
    if (!byId.has(id)) throw new CanvasError('CANVAS_CLIPBOARD_SELECTION_INVALID', '所选节点不存在')
    selected.add(id)
  }
  for (const id of selected) {
    const node = byId.get(id)!
    if (node.type !== 'group') continue
    for (const member of document.nodes) if (member.metadata.groupId === id) selected.add(member.id)
  }
  return selected
}
function snapshotNode(node: CanvasNode, builder: SnapshotBuilder): ClipboardSnapshotNode {
  const used = new Set<string>()
  const hadInlineMedia = !!node.metadata.dataUrl
  const metadata = builder.sanitize(authoringFields(node), used, false)
  if (metadata === deleted || !isRecord(metadata)) {
    throw new CanvasError('INVALID_CANVAS_DOCUMENT', '节点元数据无法生成剪贴板快照')
  }
  return {
    ...node,
    title: sensitiveValue('', node.title) ? '副本' : node.title,
    metadata: { ...metadata, status: 'idle' } as CanvasJsonObject,
    clipboard: {
      mediaKeys: [...used],
      unverifiable: (hadInlineMedia || node.metadata.assetState === 'needs_reselect') && used.size === 0,
    },
  }
}
export function createClipboardSnapshot(
  document: CanvasDocument,
  selectedIds: readonly string[],
): ClipboardSnapshot {
  const selected = expandSelection(document, selectedIds)
  const builder = new SnapshotBuilder(document)
  const nodes = document.nodes
    .filter((node) => selected.has(node.id))
    .map((node) => snapshotNode(node, builder))
  const edges = document.edges
    .filter((edge) => selected.has(edge.fromNodeId) && selected.has(edge.toNodeId))
    .map((edge) => structuredClone(edge))
  if (nodes.length > 500 || edges.length > 2000 || builder.entriesValue().length > 2000)
    throw new CanvasError('CANVAS_CLIPBOARD_SELECTION_INVALID', '所选内容过多')
  return {
    schema: 'optisensus.canvas-clipboard/1',
    nodes,
    edges,
    media: builder.entriesValue(),
  }
}
