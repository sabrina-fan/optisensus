import type {
  CanvasDocument,
  CanvasJson,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
} from './canvas/index.ts'

// These application resources are resolved by IC-005's version-pinned model loader.
// Never resolve a sourceRef as a local path or a URL in the API.
const models = new Map([
  [
    'director:model:mannequin-glb',
    {
      source: 'builtin',
      path: 'ic-005/models/director-mannequin-original.glb',
      mimeType: 'model/gltf-binary',
      bytes: 78716,
      sha256: '0ec35f74936a421e6338521f32b1d8a46e18c3d4404c52d4fd782140883521f9',
    },
  ],
  [
    'director:model:prop',
    {
      source: 'fixture',
      path: 'ic-005/fixtures/prop-synth.obj',
      mimeType: 'model/obj',
      bytes: 3764,
      sha256: 'd3767969684d3334e3631c15ac74c72e62342439c5fa063c0c8136def5bb91d2',
    },
  ],
])

function record(value: CanvasJson | undefined): value is CanvasJsonObject {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function containsKey(value: CanvasJson, key: string): boolean {
  if (Array.isArray(value)) return value.some((item) => containsKey(item, key))
  if (!record(value)) return false
  return value.storageKey === key || Object.values(value).some((item) => containsKey(item, key))
}

type Model = NonNullable<ReturnType<typeof models.get>>

function bundled(media: CanvasMediaSummary) {
  const model = models.get(media.storageKey)
  if (
    model &&
    model.path === media.path &&
    model.mimeType === media.mimeType &&
    model.bytes === media.bytes &&
    model.sha256 === media.sha256
  )
    return model
  return undefined
}

function pinned(asset: CanvasJsonObject, model: Model) {
  return (
    asset.source === model.source &&
    asset.sourceRef === '/' + model.path &&
    asset.bytes === model.bytes &&
    asset.sha256 === model.sha256 &&
    asset.mimeType === model.mimeType
  )
}

function detachModel(nodes: CanvasNode[], key: string, model: Model) {
  const sources = new Set<string>()
  for (const node of nodes) {
    const project = node.metadata.directorProject
    if (node.type !== 'director' || !record(project) || !Array.isArray(project.assets)) continue
    for (const asset of project.assets) {
      if (!record(asset) || asset.storageKey !== key || !pinned(asset, model)) continue
      delete asset.storageKey
      sources.add(node.id)
    }
  }
  return sources
}

function pinnedSnapshot(asset: CanvasJson, key: string, model: Model): asset is CanvasJsonObject {
  return (
    record(asset) &&
    asset.storageKey === key &&
    asset.source === model.source &&
    asset.sha256 === model.sha256
  )
}

function detachSnapshots(node: CanvasNode, sources: Set<string>, key: string, model: Model) {
  const { derivedKind, sourceNodeId, sourceAssets } = node.metadata
  if (node.type !== 'image' || derivedKind !== 'director-capture' || !Array.isArray(sourceAssets)) return
  if (typeof sourceNodeId !== 'string' || !sources.has(sourceNodeId)) return
  for (const asset of sourceAssets) {
    if (pinnedSnapshot(asset, key, model)) delete asset.storageKey
  }
}

// Keep the saved canvas intact. Drop only the redundant alias in the ZIP manifest,
// retaining the pinned model and its identity in the camera snapshots.
export function withoutBundledModel(
  doc: CanvasDocument,
  media: CanvasMediaSummary,
): CanvasDocument | undefined {
  const model = bundled(media)
  if (!model) return
  const nodes = structuredClone(doc.nodes)
  const sources = detachModel(nodes, media.storageKey, model)
  if (!sources.size) return
  for (const node of nodes) {
    detachSnapshots(node, sources, media.storageKey, model)
    if (containsKey(node.metadata, media.storageKey)) return
  }
  return { ...doc, nodes, media: doc.media.filter((m) => m.storageKey !== media.storageKey) }
}
