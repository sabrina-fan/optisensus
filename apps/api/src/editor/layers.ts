import { EditorError } from './errors.ts'
import {
  EDITOR_SOURCE_NODE,
  EDITOR_SOURCE_INSTANCE,
  type EditorSnapshot,
  type EditorLayer,
  type EditorReplacement,
} from './types.ts'

const CONTROLLED_LAYERS: readonly Omit<EditorLayer, 'fromFrame' | 'toFrame'>[] = [
  {
    nodeId: EDITOR_SOURCE_NODE,
    instance: EDITOR_SOURCE_INSTANCE,
    kind: 'video',
    label: '主视频',
    zIndex: 0,
    layout: { x: 0, y: 0, width: 100, height: 100 },
  },
  {
    nodeId: 'scene-art',
    instance: 'main',
    kind: 'image',
    label: '场景插画',
    zIndex: 10,
    layout: { x: 5, y: 5, width: 40, height: 40 },
  },
  {
    nodeId: EDITOR_SOURCE_NODE,
    instance: 'copy-1',
    kind: 'video',
    label: '主视频副本 1',
    zIndex: 20,
    layout: { x: 55, y: 5, width: 40, height: 40 },
  },
]

export function editorLayerCatalog(source: Pick<EditorSnapshot['source'], 'frameCount'>): EditorLayer[] {
  return CONTROLLED_LAYERS.map((layer) => ({
    ...layer,
    fromFrame: 0,
    toFrame: source.frameCount,
    layout: { ...layer.layout },
  }))
}

export function isMainLayer(entry: EditorReplacement): boolean {
  return entry.nodeId === EDITOR_SOURCE_NODE && entry.instance === EDITOR_SOURCE_INSTANCE
}

export function layersOf(snapshot: EditorSnapshot): EditorLayer[] {
  const catalog = editorLayerCatalog(snapshot.source)
  const layers = snapshot.layers ?? catalog
  if (
    layers.some(
      (entry) => !catalog.some((layer) => entry.nodeId === layer.nodeId && entry.instance === layer.instance),
    )
  ) {
    throw new EditorError('EDITOR_REPLACEMENT_INVALID', '工程目录包含未授权图层。')
  }
  for (const entry of snapshot.replacements) {
    if (!layers.some((layer) => layer.nodeId === entry.nodeId && layer.instance === entry.instance)) {
      throw new EditorError('EDITOR_REPLACEMENT_INVALID', '工程包含未知图层。')
    }
  }
  return layers
}
