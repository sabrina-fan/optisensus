import type {
  EditorLayer,
  EditorRevisionSummary,
  EditorRevisionDetail,
  EditorSnapshot,
} from './editor-types.ts'
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function parseLayers(value: unknown): EditorLayer[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('工程修订响应异常')
  return value.map((layer) => {
    if (
      !isObject(layer) ||
      !isNonEmptyString(layer.nodeId) ||
      !isNonEmptyString(layer.instance) ||
      (layer.kind !== 'video' && layer.kind !== 'image') ||
      !isNonEmptyString(layer.label) ||
      ![layer.fromFrame, layer.toFrame, layer.zIndex].every(isFiniteNumber) ||
      !isObject(layer.layout) ||
      ![layer.layout.x, layer.layout.y, layer.layout.width, layer.layout.height].every(isFiniteNumber)
    ) {
      throw new Error('工程修订响应异常')
    }
    return layer as unknown as EditorLayer
  })
}

function detailLayers(raw: Record<string, unknown>, snapshot: EditorSnapshot) {
  const layers = parseLayers(snapshot.layers ?? raw.layers)
  if (!layers.length)
    layers.push({
      nodeId: 'video-main',
      instance: 'main',
      kind: 'video',
      label: '主视频',
      fromFrame: 0,
      toFrame: snapshot.source.frameCount,
      zIndex: 0,
      layout: { x: 0, y: 0, width: 100, height: 100 },
    })
  for (const replacement of snapshot.replacements) {
    if (
      !layers.some((layer) => layer.nodeId === replacement.nodeId && layer.instance === replacement.instance)
    ) {
      throw new Error('工程修订包含未知图层')
    }
  }
  return layers
}

export function parseDetail(raw: unknown): EditorRevisionDetail {
  if (!isObject(raw) || typeof raw.revision !== 'number' || !isObject(raw.snapshot)) {
    throw new Error('工程修订响应异常')
  }
  if (!isObject(raw.summary) || !isObject(raw.preview)) throw new Error('工程修订响应异常')
  const snapshot = raw.snapshot as unknown as EditorSnapshot
  const layers = detailLayers(raw, snapshot)
  return {
    ...(raw as unknown as Omit<EditorRevisionDetail, 'layers'>),
    snapshot: { ...snapshot, layers },
    layers,
  }
}

export function parseSummary(raw: unknown): EditorRevisionSummary {
  if (!isObject(raw) || typeof raw.revision !== 'number' || typeof raw.description !== 'string') {
    throw new Error('工程修订摘要响应异常')
  }
  return raw as unknown as EditorRevisionSummary
}
