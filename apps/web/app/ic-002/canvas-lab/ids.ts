import type { CanvasLabDocument } from './model.ts'

export function allocateNodeId(usedIds: ReadonlySet<string>, prefix: string): string {
  let serial = 1
  while (usedIds.has(`${prefix}-${serial}`)) {
    serial += 1
  }
  return `${prefix}-${serial}`
}

export function nextNodeId(document: Pick<CanvasLabDocument, 'nodes'>, prefix: string): string {
  return allocateNodeId(new Set(document.nodes.map((node) => node.id)), prefix)
}
