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
const authoring = new Set([
  'content',
  'prompt',
  'composerContent',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'textAlign',
  'color',
  'backgroundColor',
  'groupId',
  'freeResize',
  'generationMode',
  'model',
  'size',
  'quality',
  'count',
  'imageOutputFormat',
  'cameraControl',
  'excludeUpstreamText',
  'seconds',
  'vquality',
  'mode',
  'negativePrompt',
  'multiShot',
  'shotType',
  'generateAudio',
  'watermark',
  'audioVoice',
  'audioSpeed',
  'audioFormat',
  'audioInstructions',
  'aspectRatio',
  'resolution',
  'duration',
  'seed',
  'panoramaProjection',
  'panoramaView',
  'directorProject',
  'videoEdit',
  'fps',
  'frameIndex',
  'timeSeconds',
  'derivedKind',
  'assetReference',
  'sourceAssetReference',
  'sourceAssets',
  'storageKey',
  'sourceStorageKey',
  'originalStorageKey',
  'mimeType',
])
const transientKeys = new Set([
  'assetId',
  'versionId',
  'versionLinkId',
  'referenceId',
  'holderId',
  'taskId',
  'generationInvocationId',
  'generationOutputIndex',
  'imageEdit',
  'orderId',
  'requestId',
  'usageId',
  'importRequestId',
  'jobId',
  'generationTaskId',
  'synthesisId',
  'reservationId',
  'generationOrder',
  'generationRequestId',
  'batchId',
  'batchTaskIds',
  'dataUrl',
  'signedUrl',
  'downloadUrl',
  'previewUrl',
  'blobUrl',
  'objectUrl',
  'assetState',
])
const sensitiveKey =
  /secret|token|password|credential|authorization|api[_-]?key|access[_-]?key|cookie|signature|presign|error|stack|trace|exception|cause|base64|cache|taskId|resultUrl|privateKey|providerKey|binary|buffer/iu
const sensitiveUrl = /(?:data:[^,\s]*,|blob:|file:|Bearer\s|__optisensus_clipboard_)/iu
const signedUrl =
  /https?:\/\/[^\s]+[?&](?:x-amz-[^=]+|sig|signature|token|expires|access_token|x-goog-signature)=/iu
const runningStatus = new Set(['loading', 'pending', 'queued', 'running', 'processing', 'generating'])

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

function recordRef(value: unknown): { present: boolean; ref?: ClipboardAssetRef } {
  if (value === undefined) return { present: false }
  if (!isRecord(value)) return { present: true }
  const assetId = value.assetId
  const versionId = value.versionId
  const versionLinkId = value.versionLinkId
  const referenceId = value.referenceId
  if (referenceId !== undefined && (!referenceId || typeof referenceId !== 'string')) return { present: true }
  if (
    typeof assetId !== 'string' ||
    assetId.length === 0 ||
    typeof versionId !== 'string' ||
    versionId.length === 0
  )
    return { present: true }
  if (versionLinkId !== undefined && (typeof versionLinkId !== 'string' || versionLinkId.length === 0))
    return { present: true }
  return {
    present: true,
    ref: {
      assetId,
      versionId,
      ...(referenceId === undefined ? {} : { referenceId }),
      ...(versionLinkId === undefined ? {} : { versionLinkId }),
    },
  }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function sensitiveValue(key: string, value: CanvasJson): boolean {
  if (typeof value !== 'string') return false
  if (sensitiveUrl.test(value) || signedUrl.test(value)) return true
  return /url|uri|href|endpoint|download|preview/iu.test(key) && /^https?:\/\//iu.test(value)
}

class SnapshotBuilder {
  private readonly entries: ClipboardSnapshotMedia[] = []
  private readonly byStorageKey = new Map<string, string>()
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
    this.entries.push({
      key: nextKey,
      ...(summary === undefined ? {} : { hasFile: true }),
      ...(ref === undefined ? {} : { assetId: ref.assetId, versionId: ref.versionId }),
      ...(ref?.referenceId === undefined ? {} : { referenceId: ref.referenceId }),
      ...(ref?.versionLinkId === undefined ? {} : { versionLinkId: ref.versionLinkId }),
      ...(summary === undefined
        ? {}
        : {
            mimeType: summary.mimeType,
            bytes: summary.bytes,
            ...(summary.sha256 === undefined ? {} : { sha256: summary.sha256 }),
          }),
      ...(unavailable ? { unavailable: true } : {}),
    })
    this.byStorageKey.set(key, nextKey)
    if (ref) this.byReference.set(`${ref.assetId}\u0000${ref.versionId}`, nextKey)
    return nextKey
  }

  mediaToken(storageKey: string, explicit?: { present: boolean; ref?: ClipboardAssetRef }): string {
    const ref = explicit?.ref
    const existing = this.byStorageKey.get(storageKey)
    const unavailable = !!explicit?.present && !explicit.ref
    if (existing) {
      const entry = this.entries.find((item) => item.key === existing)
      if (entry?.assetId && ref && (entry.assetId !== ref.assetId || entry.versionId !== ref.versionId))
        throw new CanvasError('INVALID_CANVAS_DOCUMENT', '同一媒体的素材引用不一致')
      if (unavailable && entry) entry.unavailable = true
      if (
        entry &&
        ref &&
        ((entry.referenceId && entry.referenceId !== ref.referenceId) ||
          (entry.versionLinkId && entry.versionLinkId !== ref.versionLinkId))
      )
        entry.unavailable = true
      if (ref && entry && !entry.assetId) {
        entry.assetId = ref.assetId
        entry.versionId = ref.versionId
        if (ref.versionLinkId) entry.versionLinkId = ref.versionLinkId
        if (ref.referenceId) entry.referenceId = ref.referenceId
      }
      return existing
    }
    return this.addEntry(storageKey, storageKey, ref, unavailable)
  }

  referenceToken(ref: { present: boolean; ref?: ClipboardAssetRef }, fallbackStorageKey?: string): string {
    if (fallbackStorageKey) return this.mediaToken(fallbackStorageKey, ref)
    if (ref.ref) {
      const key = `${ref.ref.assetId}\u0000${ref.ref.versionId}`
      const existing = this.byReference.get(key)
      if (existing) return existing
    }
    return this.addEntry('', undefined, ref.ref, ref.ref === undefined)
  }

  sanitize(
    value: unknown,
    used: Set<string>,
    options: { inDirector?: boolean } = {},
  ): CanvasJson | typeof deleted {
    if (typeof value === 'string') return sensitiveValue('', value) ? deleted : value
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
    if (Array.isArray(value)) {
      const result: CanvasJson[] = []
      for (const item of value) {
        const clean = this.sanitize(item, used, options)
        if (clean !== deleted) result.push(clean)
      }
      return result
    }
    if (!isRecord(value)) return deleted
    const result: Record<string, CanvasJson> = {}
    for (const [key, raw] of Object.entries(value)) {
      if (key === REF_KEY || key === '__proto__' || sensitiveKey.test(key)) continue
      if (transientKeys.has(key) && !(options.inDirector && key === 'assetId')) continue
      if (key === 'status' && typeof raw === 'string' && runningStatus.has(raw)) {
        result.status = 'idle'
        continue
      }
      if (key === 'storageKey' || key === 'sourceStorageKey' || key === 'originalStorageKey') {
        if (typeof raw === 'string' && raw.length > 0) {
          const ref = key === 'storageKey' ? value.assetReference : value.sourceAssetReference
          const token = this.mediaToken(raw, recordRef(ref))
          used.add(token)
          result[key] = token
        }
        continue
      }
      if (!options.inDirector && (key === 'sha256' || key === 'bytes')) continue
      if (key === 'assetReference' || key === 'sourceAssetReference') {
        const parsed = recordRef(raw)
        const storageKey =
          key === 'sourceAssetReference'
            ? (text(value.sourceStorageKey) ?? text(value.originalStorageKey))
            : text(value.storageKey)
        const token = this.referenceToken(parsed, storageKey)
        used.add(token)
        result[key] = { [REF_KEY]: token } as unknown as CanvasJson
        continue
      }
      if (typeof raw === 'string' && sensitiveValue(key, raw)) continue
      const clean = this.sanitize(raw, used, { inDirector: options.inDirector || key === 'directorProject' })
      if (clean !== deleted) result[key] = clean
    }
    return result as CanvasJson
  }

  entriesValue(): ClipboardSnapshotMedia[] {
    return this.entries
  }
}

export function parseClipboardSnapshotPayload(value: unknown): ClipboardSnapshot {
  if (!isRecord(value) || value.schema !== 'optisensus.canvas-clipboard/1') {
    throw new CanvasError('CANVAS_CLIPBOARD_UNAVAILABLE', '剪贴板快照无效')
  }
  if (
    !Array.isArray(value.nodes) ||
    value.nodes.length === 0 ||
    value.nodes.length > 500 ||
    !Array.isArray(value.edges) ||
    value.edges.length > 2000 ||
    !Array.isArray(value.media) ||
    value.media.length > 2000
  ) {
    throw new CanvasError('CANVAS_CLIPBOARD_UNAVAILABLE', '剪贴板快照无效')
  }
  for (const node of value.nodes) {
    if (
      !isRecord(node) ||
      typeof node.id !== 'string' ||
      typeof node.type !== 'string' ||
      !isRecord(node.position) ||
      !isRecord(node.metadata) ||
      !isRecord(node.clipboard) ||
      !Array.isArray(node.clipboard.mediaKeys)
    ) {
      throw new CanvasError('CANVAS_CLIPBOARD_UNAVAILABLE', '剪贴板快照无效')
    }
  }
  for (const media of value.media) {
    if (!isRecord(media) || typeof media.key !== 'string' || !media.key.startsWith(MEDIA_PREFIX)) {
      throw new CanvasError('CANVAS_CLIPBOARD_UNAVAILABLE', '剪贴板快照无效')
    }
  }
  for (const edge of value.edges) {
    if (
      !isRecord(edge) ||
      typeof edge.id !== 'string' ||
      typeof edge.fromNodeId !== 'string' ||
      typeof edge.toNodeId !== 'string'
    ) {
      throw new CanvasError('CANVAS_CLIPBOARD_UNAVAILABLE', '剪贴板快照无效')
    }
  }
  return value as unknown as ClipboardSnapshot
}

export function createClipboardSnapshot(
  document: CanvasDocument,
  selectedIds: readonly string[],
): ClipboardSnapshot {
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
  const builder = new SnapshotBuilder(document)
  const nodes: ClipboardSnapshotNode[] = []
  for (const node of document.nodes) {
    if (!selected.has(node.id)) continue
    const used = new Set<string>()
    const hadInlineMedia = !!node.metadata.dataUrl
    const fields = Object.fromEntries(
      Object.entries(node.metadata).filter(([key]) => authoring.has(key) || /nodeIds?$/iu.test(key)),
    )
    if (
      node.type === 'config' &&
      typeof fields.composerContent === 'string' &&
      Object.hasOwn(fields, 'prompt')
    )
      fields.prompt = fields.composerContent
    const metadata = builder.sanitize({ ...fields, status: 'idle' }, used)
    if (metadata === deleted || !isRecord(metadata)) {
      throw new CanvasError('INVALID_CANVAS_DOCUMENT', '节点元数据无法生成剪贴板快照')
    }
    nodes.push({
      ...node,
      title: sensitiveValue('', node.title) ? '副本' : node.title,
      metadata: { ...metadata, status: 'idle' } as CanvasJsonObject,
      clipboard: {
        mediaKeys: [...used],
        unverifiable: (hadInlineMedia || node.metadata.assetState === 'needs_reselect') && used.size === 0,
      },
    })
  }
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
