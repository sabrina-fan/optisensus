import { assistantFail } from './errors.js'
import type { CanvasNode } from '../canvas/index.ts'

export function arrangePositions(
  targets: readonly CanvasNode[],
  columnsInput: number | undefined,
): Map<string, { x: number; y: number }> {
  if (targets.length === 0) {
    return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', '没有可整理的节点')
  }
  const columns = columnsInput ?? 4
  const gap = 40
  const startX = Math.min(...targets.map((node) => node.position.x))
  const startY = Math.min(...targets.map((node) => node.position.y))
  const maxWidth = Math.max(...targets.map((node) => node.width))
  const maxHeight = Math.max(...targets.map((node) => node.height))
  const positions = new Map<string, { x: number; y: number }>()
  targets.forEach((node, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    positions.set(node.id, {
      x: startX + column * (maxWidth + gap),
      y: startY + row * (maxHeight + gap),
    })
  })
  return positions
}
