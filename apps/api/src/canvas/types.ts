export type CanvasWorkbench = 'ic' | 'cy' | 'jm'

export type CanvasScope = {
  workspaceId: string
  workbench: CanvasWorkbench
  ownerNamespace: string
}

export type CanvasJson = null | boolean | number | string | CanvasJson[] | CanvasJsonObject
export type CanvasJsonObject = { [key: string]: CanvasJson }

export type CanvasNodeType =
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'config'
  | 'group'
  | 'panorama'
  | 'director'
  | 'model'

export type CanvasBackgroundMode = 'dots' | 'lines' | 'blank'
export type CanvasPortDirection = 'input' | 'output'
export type CanvasPortMediaType = 'any' | 'text' | 'image' | 'audio' | 'video'

export type CanvasViewport = {
  x: number
  y: number
  k: number
}

export type CanvasNodePort = {
  id: string
  direction: CanvasPortDirection
  mediaType: CanvasPortMediaType
}

export type CanvasNode = {
  id: string
  type: CanvasNodeType
  title: string
  position: { x: number; y: number }
  width: number
  height: number
  ports: CanvasNodePort[]
  metadata: CanvasJsonObject
}

export type CanvasEdge = {
  id: string
  fromNodeId: string
  fromPortId: string
  toNodeId: string
  toPortId: string
  referenceOrder?: number
}

export type CanvasCameraControl = {
  enabled: boolean
  camera: string
  lens: string
  focalLength: number
  aperture: number
}

export type CanvasPanoramaView = {
  yaw: number
  pitch: number
  fov: number
}

export type CanvasMediaSummary = {
  storageKey: string
  path: string
  mimeType: string
  bytes: number
  sha256?: string
}

export type CanvasPanelState = {
  open: boolean
  width: number
}

export type CanvasDocument = {
  viewport: CanvasViewport
  backgroundMode: CanvasBackgroundMode
  showImageInfo: boolean
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  media: CanvasMediaSummary[]
  chatSessions: CanvasJsonObject[]
  activeChatId: string | null
  agentConfig: CanvasJsonObject | null
  autoTitlePending: boolean
  sidePanel: CanvasPanelState
  agentPanel: CanvasPanelState
}

export type CanvasProjectStatus = 'active' | 'deleted'

// 1600 × 1000 视图中的 [左, 上, 宽, 高] 与节点下标对。
export type CanvasLayout = {
  nodes: [number, number, number, number][]
  edges: [number, number][]
}

export type CanvasProjectSummary = {
  layout?: CanvasLayout
  id: string
  name: string
  version: number
  status: CanvasProjectStatus
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export type CanvasProject = CanvasProjectSummary & {
  document: CanvasDocument
}

export type CanvasPackageConnection = {
  id: string
  fromNodeId: string
  fromPortId: string
  toNodeId: string
  toPortId: string
  referenceOrder?: number
}

type CanvasExportPackageProject = {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  nodes: CanvasNode[]
  connections: CanvasPackageConnection[]
  chatSessions: CanvasJsonObject[]
  activeChatId: string | null
  agentConfig: CanvasJsonObject | null
  autoTitlePending: boolean
  backgroundMode: CanvasBackgroundMode
  showImageInfo: boolean
  viewport: CanvasViewport
  sidePanel: { open: boolean; width: number }
  agentPanel: { open: boolean; width: number }
}

export type CanvasExportPackageItem = {
  project: CanvasExportPackageProject
  files: CanvasMediaSummary[]
}

export type CanvasExportPackage = {
  app: 'infinite-canvas'
  version: 3
  exportedAt: string
  projects: CanvasExportPackageItem[]
}

export type CanvasExportPackageInput = {
  projects: readonly CanvasProject[]
  exportedAt: string
}

export type ParseCanvasPackageOptions = {
  mediaDigests?: Readonly<Record<string, string>>
}

export type ImportedCanvasProject = {
  sourceId: string
  name: string
  createdAt: string
  updatedAt: string
  document: CanvasDocument
}

export type ImportedCanvasArchiveProject = {
  id: string
  project: ImportedCanvasProject
}

export type ImportCanvasArchiveInput = {
  scope: CanvasScope
  projects: readonly ImportedCanvasArchiveProject[]
}

export type CanvasProjectStoreOptions = {
  now?: () => string
  nextId?: () => string
}

export type CreateCanvasProjectInput = {
  scope: CanvasScope
  name: string
  document?: unknown
}

export type OpenCanvasProjectInput = {
  scope: CanvasScope
  projectId: string
}

export type ListCanvasProjectsInput = {
  scope: CanvasScope
  includeDeleted?: boolean
}

export type RenameCanvasProjectInput = {
  scope: CanvasScope
  projectId: string
  expectedVersion: number
  name: string
}

export type SaveCanvasDocumentInput = {
  scope: CanvasScope
  projectId: string
  expectedVersion: number
  document: unknown
}

export type CopyCanvasProjectInput = {
  scope: CanvasScope
  projectId: string
  expectedVersion: number
  name: string
}

export type DeleteCanvasProjectInput = {
  scope: CanvasScope
  projectId: string
  expectedVersion: number
}

export type ImportCanvasPackageInput = {
  scope: CanvasScope
  package: unknown
  mediaDigests?: Readonly<Record<string, string>>
}

export type ExportCanvasPackageInput = {
  scope: CanvasScope
  projectIds?: readonly string[]
  exportedAt?: string
}
