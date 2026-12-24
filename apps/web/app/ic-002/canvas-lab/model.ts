export type Point = { x: number; y: number }

export type CanvasLabJsonValue = null | boolean | number | string | CanvasLabJsonValue[] | CanvasLabJsonObject

export type CanvasLabJsonObject = { [key: string]: CanvasLabJsonValue }

export type CanvasLabNodeType = 'text' | 'image' | 'audio' | 'video' | 'config' | 'group'

export type CanvasLabPortMediaType = 'any' | 'text' | 'image' | 'audio' | 'video'

export type CanvasLabPort = {
  id: string
  direction: 'input' | 'output'
  mediaType: CanvasLabPortMediaType
}

export type CanvasLabNode = {
  id: string
  type: CanvasLabNodeType
  title: string
  position: Point
  width: number
  height: number
  ports: CanvasLabPort[]
  metadata: CanvasLabJsonObject
}

export type CanvasLabEdge = {
  id: string
  fromNodeId: string
  fromPortId: string
  toNodeId: string
  toPortId: string
  referenceOrder?: number
}

export type CanvasLabMedia = {
  storageKey: string
  path: string
  mimeType: string
  bytes: number
  sha256?: string
}

export type CanvasLabViewport = { x: number; y: number; k: number }

export type CanvasLabBackgroundMode = 'dots' | 'lines' | 'blank'

export type CanvasLabPanel = { open: boolean; width: number }

export type CanvasLabDocument = {
  viewport: CanvasLabViewport
  backgroundMode: CanvasLabBackgroundMode
  showImageInfo: boolean
  nodes: CanvasLabNode[]
  edges: CanvasLabEdge[]
  media: CanvasLabMedia[]
  chatSessions: CanvasLabJsonObject[]
  activeChatId: string | null
  agentConfig: CanvasLabJsonObject | null
  autoTitlePending: boolean
  sidePanel: CanvasLabPanel
  agentPanel: CanvasLabPanel
}

export type CanvasLabSnapshot = {
  nodes: CanvasLabNode[]
  edges: CanvasLabEdge[]
  backgroundMode: CanvasLabBackgroundMode
  showImageInfo: boolean
}

export type CanvasMediaImport = {
  kind: 'image' | 'video'
  fileName: string
  mimeType: string
  bytes: number
}

export function cloneJsonValue(value: CanvasLabJsonValue): CanvasLabJsonValue {
  if (Array.isArray(value)) {
    return value.map(cloneJsonValue)
  }
  if (value !== null && typeof value === 'object') {
    const clone: CanvasLabJsonObject = {}
    for (const [key, item] of Object.entries(value)) {
      clone[key] = cloneJsonValue(item)
    }
    return clone
  }
  return value
}

export function cloneJsonObject(value: CanvasLabJsonObject): CanvasLabJsonObject {
  const clone: CanvasLabJsonObject = {}
  for (const [key, item] of Object.entries(value)) {
    clone[key] = cloneJsonValue(item)
  }
  return clone
}

export function metadataString(node: CanvasLabNode, key: string): string | undefined {
  const value = node.metadata[key]
  return typeof value === 'string' ? value : undefined
}

export function metadataNumber(node: CanvasLabNode, key: string): number | undefined {
  const value = node.metadata[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}
