import { resolveConnection } from './connection-rules.ts'
import { portsForNodeType, type LabDocument, type LabNode } from './model.ts'

function validBounds({ position, width, height }: LabNode): boolean {
  return [position.x, position.y, width, height].every(Number.isFinite) && width > 0 && height > 0
}

function validSnapshotNode(node: LabNode): boolean {
  return (
    typeof node.id === 'string' &&
    node.id.length > 0 &&
    typeof node.title === 'string' &&
    validBounds(node) &&
    !Array.isArray(node.metadata) &&
    ['text', 'image', 'audio', 'video', 'config'].includes(node.type) &&
    typeof node.metadata === 'object' &&
    node.metadata !== null &&
    JSON.stringify(node.ports) === JSON.stringify(portsForNodeType(node.type))
  )
}

function validSnapshotEdges(doc: LabDocument): boolean {
  const ids = new Set<string>()
  const pairs = new Set<string>()
  for (const edge of doc.edges) {
    if (typeof edge.id !== 'string' || !edge.id || ids.has(edge.id)) return false
    const pair = JSON.stringify([edge.fromNodeId, edge.toNodeId])
    if (pairs.has(pair)) return false
    if (!edge.fromPortId || !edge.toPortId || !resolveConnection(doc, edge).ok) return false
    ids.add(edge.id)
    pairs.add(pair)
  }
  return true
}

function validMedia(doc: LabDocument): boolean {
  const keys = new Set<string>()
  for (const { storageKey, path, mimeType, bytes } of doc.media) {
    if (typeof storageKey !== 'string' || !storageKey || keys.has(storageKey)) return false
    if (typeof path !== 'string' || typeof mimeType !== 'string') return false
    if (!Number.isSafeInteger(bytes) || bytes < 0) return false
    keys.add(storageKey)
  }
  return doc.nodes.every(({ metadata }) =>
    [metadata.storageKey, metadata.originalStorageKey].every(
      (key) => key === undefined || (typeof key === 'string' && keys.has(key)),
    ),
  )
}

export function parseGraphSnapshot(snapshot: string): LabDocument | null {
  try {
    const doc = JSON.parse(snapshot) as LabDocument
    if (!Array.isArray(doc.nodes) || !Array.isArray(doc.media) || !Array.isArray(doc.edges)) return null
    if (!doc.nodes.every(validSnapshotNode)) return null
    if (new Set(doc.nodes.map((node) => node.id)).size !== doc.nodes.length) return null
    if (!validMedia(doc)) return null
    return validSnapshotEdges(doc) ? doc : null
  } catch {
    return null
  }
}
