export type LabNodeType = 'text' | 'image' | 'audio' | 'video' | 'config' | 'group'

export type LabPortMediaType = 'any' | 'text' | 'image' | 'audio' | 'video'

export type LabPort = {
  id: string
  direction: 'input' | 'output'
  mediaType: LabPortMediaType
}

export type LabNode = {
  id: string
  type: LabNodeType
  title: string
  position: { x: number; y: number }
  width: number
  height: number
  ports: LabPort[]
  metadata: Record<string, unknown>
}

export type LabEdge = {
  id: string
  fromNodeId: string
  fromPortId: string
  toNodeId: string
  toPortId: string
}

export type LabMedia = {
  storageKey: string
  path: string
  mimeType: string
  bytes: number
  sha256?: string
}

export type LabDocument = {
  nodes: LabNode[]
  edges: LabEdge[]
  media: LabMedia[]
}

export type MediaKind = 'text' | 'image' | 'audio' | 'video'

export function nodeMediaKind(type: LabNodeType): MediaKind | null {
  if (type === 'text' || type === 'image' || type === 'audio' || type === 'video') return type
  return null
}

export function mimeMediaKind(mimeType: string): MediaKind | null {
  const major = mimeType.split('/')[0]?.toLowerCase()
  if (major === 'text' || major === 'image' || major === 'audio' || major === 'video') {
    return major
  }
  return null
}

export function portsForMedia(mediaType: LabPortMediaType): LabPort[] {
  return [
    { id: 'in', direction: 'input', mediaType },
    { id: 'out', direction: 'output', mediaType },
  ]
}

export function portsForNodeType(type: LabNodeType): LabPort[] {
  if (type === 'group') return []
  const kind = nodeMediaKind(type)
  return portsForMedia(kind ?? 'any')
}

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
