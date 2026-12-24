import type { ImageInspection } from './image-inspection.ts'

export type ImportedNodeType = 'panorama' | 'image'

export type ImportedNode = {
  id: number
  name: string
  type: ImportedNodeType
  width: number
  height: number
  projection: string
}

export type ImportFeedback = { state: 'info' | 'ok' | 'error'; text: string }

const PANORAMA_NODE_SIZE = { width: 340, height: 170 }
const IMAGE_NODE_WIDTH = 240

export const INITIAL_IMPORT_FEEDBACK: ImportFeedback = {
  state: 'info',
  text: '选择本机合成 2:1 图像后，可选择作为全景图或普通图片导入。',
}

export function buildImportedNode(
  id: number,
  inspection: ImageInspection,
  type: ImportedNodeType,
): ImportedNode {
  if (type === 'panorama') {
    return {
      id,
      name: inspection.name,
      type,
      width: PANORAMA_NODE_SIZE.width,
      height: PANORAMA_NODE_SIZE.height,
      projection: 'equirectangular',
    }
  }
  const height = Math.max(1, Math.round((IMAGE_NODE_WIDTH * inspection.height) / inspection.width))
  return { id, name: inspection.name, type, width: IMAGE_NODE_WIDTH, height, projection: '' }
}

export function importNodeSummary(node: ImportedNode): string {
  if (node.type === 'panorama') {
    return `全景节点 #${node.id} · ${node.name} · ${node.width}×${node.height} · 2:1 · projection=${node.projection}`
  }
  return `普通图片节点 #${node.id} · ${node.name} · ${node.width}×${node.height}`
}
