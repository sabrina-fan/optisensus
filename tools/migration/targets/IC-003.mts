import { runAdapter } from '../adapter.mts'
import type {
  CanvasDocument,
  CanvasFrameCaptureInput,
  CanvasTrimInput,
} from '../../../apps/api/src/canvas/index.ts'
const {
  CanvasError,
  CanvasProjectStore,
  createEmptyCanvasDocument,
  parseCanvasDocument,
  captureVideoFrame,
  deriveAudioTrack,
  deriveTrimmedMedia,
  deleteCanvasNodes,
} = await import('../../../apps/api/src/canvas/index.ts')
type Input = { mime: string; direction?: 'input' | 'output' } & (
  | Pick<CanvasFrameCaptureInput, 'frame' | 'currentTime' | 'fps' | 'duration'>
  | Pick<CanvasTrimInput, 'trim' | 'duration' | 'fps'>
  | { frame?: never; trim?: never }
)
function graph(doc: CanvasDocument) {
  return {
    nodes: doc.nodes.map((n) => n.id),
    edges: doc.edges.map((e) => [e.fromNodeId, e.fromPortId, e.toNodeId, e.toPortId]),
    media: doc.media.map((m) => m.storageKey),
  }
}
function derive(doc: CanvasDocument, input: Input) {
  const base = {
    sourceNodeId: 'v',
    nodeId: 'result',
    edgeId: 'link',
    title: '派生',
    media: { storageKey: 'new', path: 'media/result', mimeType: input.mime, bytes: 42 },
  }
  if ('frame' in input && input.frame) return captureVideoFrame(doc, { ...base, ...input })
  if ('trim' in input && input.trim) return deriveTrimmedMedia(doc, { ...base, ...input, kind: 'video' })
  return deriveAudioTrack(doc, base)
}
type Connect = { connect: [string, string][] }

function saveConnections({ connect }: Connect) {
  const store = new CanvasProjectStore()
  const scope = {
    workspaceId: 'graph',
    workbench: 'ic' as const,
    ownerNamespace: 'ns_0123456789abcdef0123456789abcdef',
  }
  const nodes = ['text', 'config', 'image', 'video', 'audio'].map((type, i) => {
    const mediaType = type === 'config' ? 'any' : type
    return {
      id: type,
      type,
      title: type,
      position: { x: 200 * i, y: 0 },
      width: 180,
      height: 100,
      ports: [
        { id: 'in', direction: 'input', mediaType },
        { id: 'out', direction: 'output', mediaType },
      ],
    }
  })
  const edge = (fromNodeId: string, toNodeId: string, id: string) => ({
    id,
    fromNodeId,
    toNodeId,
    fromPortId: 'out',
    toPortId: 'in',
  })
  const initial = store.create({
    scope,
    name: '连线',
    document: { ...createEmptyCanvasDocument(), nodes, edges: [edge('text', 'video', 'original')] },
  })
  const key = { scope, projectId: initial.id }
  const edges = [...initial.document.edges, ...connect.map(([from, to], i) => edge(from, to, 'link' + i))]
  let error = null
  try {
    store.saveDocument({ ...key, expectedVersion: initial.version, document: { ...initial.document, edges } })
  } catch (cause) {
    if (!(cause instanceof CanvasError && cause.code === 'INVALID_CANVAS_DOCUMENT')) throw cause
    error = cause.code
  }
  const saved = store.open(key)
  return { error, version: saved.version, edges: saved.document.edges.map((e) => [e.fromNodeId, e.toNodeId]) }
}

await runAdapter((input: Input | Connect) => {
  if ('connect' in input) return saveConnections(input)
  const doc = parseCanvasDocument({
    ...createEmptyCanvasDocument(),
    nodes: [
      {
        id: 'v',
        title: '原片',
        type: 'video',
        position: { x: 0, y: 0 },
        width: 320,
        height: 180,
        ports: [{ id: 'out', direction: input.direction ?? 'output', mediaType: 'video' }],
        metadata: { storageKey: 'raw', assetReference: { referenceId: 'ref1' } },
      },
    ],
    media: [{ storageKey: 'raw', path: 'media/raw.mp4', mimeType: 'video/mp4', bytes: 300 }],
  })
  let result
  try {
    result = derive(doc, input)
  } catch (error) {
    if (!(error instanceof CanvasError && error.code === 'INVALID_CANVAS_DOCUMENT')) throw error
    return { error: error.code, ...graph(doc) }
  }
  const saved = parseCanvasDocument(JSON.parse(JSON.stringify(result.document)))
  const { type, metadata: m } = saved.nodes.find((n) => n.id === 'result')!
  const output = { ...graph(saved), type, source: [m.sourceNodeId, m.sourceStorageKey] }
  if ('frame' in input) return { ...output, index: m.frameIndex, mime: m.mimeType }
  if ('trim' in input) return { ...output, range: m.frameRange, durationMs: m.durationMs }
  const after = deleteCanvasNodes(saved, ['v'])
  const last = deleteCanvasNodes(after.document, ['result'])
  return {
    ...output,
    reference: m.assetReference,
    after: {
      ...graph(after.document),
      protectedKeys: after.protectedMediaKeys,
      protectedRefs: after.protectedAssetReferences,
      released: after.releasedAssetReferences,
    },
    last: { ...graph(last.document), released: last.releasedAssetReferences, deleted: last.deletedMediaKeys },
  }
})
