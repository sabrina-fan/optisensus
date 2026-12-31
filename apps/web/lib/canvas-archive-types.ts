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
  status: 'active' | 'deleted'
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

type CanvasNodePort = {
  id: string
  direction: string
  mediaType: string
}

export type CanvasNode = {
  id: string
  type: string
  title: string
  position: { x: number; y: number }
  width: number
  height: number
  ports: CanvasNodePort[]
  metadata: Record<string, unknown>
}

export type CanvasEdge = {
  id: string
  fromNodeId: string
  fromPortId: string
  toNodeId: string
  toPortId: string
  referenceOrder?: number
}

export type CanvasMediaSummary = {
  storageKey: string
  path: string
  mimeType: string
  bytes: number
  sha256?: string
}

export type CanvasBackgroundMode = 'dots' | 'lines' | 'blank'

export type CanvasDocument = {
  viewport: { x: number; y: number; k: number }
  backgroundMode: CanvasBackgroundMode
  showImageInfo: boolean
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  media: CanvasMediaSummary[]
  chatSessions: Record<string, unknown>[]
  activeChatId: string | null
  agentConfig: Record<string, unknown> | null
  autoTitlePending: boolean
  sidePanel: { open: boolean; width: number }
  agentPanel: { open: boolean; width: number }
}

export type CanvasProject = CanvasProjectSummary & { document: CanvasDocument }

export type CanvasExportPackage = {
  app: 'infinite-canvas'
  version: 3
  exportedAt: string
  projects: {
    project: Pick<CanvasProject, 'id' | 'createdAt' | 'updatedAt'> &
      Omit<CanvasDocument, 'media' | 'edges'> & { title: string; connections: CanvasEdge[] }
    files: CanvasMediaSummary[]
  }[]
}

export type CanvasPackageSelection = {
  projectIds?: readonly string[]
  exportedAt?: string
}

type ExportedProject = CanvasExportPackage['projects'][number]['project']

export type CanvasPackageImport = {
  requestId?: string
  package: Omit<CanvasExportPackage, 'projects'> & {
    projects: readonly {
      project: Pick<ExportedProject, 'id' | 'title' | 'createdAt' | 'updatedAt' | 'nodes' | 'connections'> &
        Partial<ExportedProject>
      files: readonly CanvasMediaSummary[]
    }[]
  }
  mediaDigests?: Readonly<Record<string, string>>
}

export type CanvasPersonalImport = {
  nodeId: string
  entryId: string
  requestId: string
}

export type CanvasArchiveFinding = {
  code: string
  severity?: string
  message: string
  location?: string
}

export type CanvasArchiveMissingMedia = {
  projectSourceId?: string
  field?: string
  expectedPath?: string
  reason?: string
  storageKey?: string
}

export type CanvasArchiveDamagedMember = {
  path?: string
  code?: string
  message?: string
}

export type CanvasArchiveDigestMismatch = {
  path?: string
  location?: string
  expected?: string
  actual?: string
}

export type CanvasArchiveReport = {
  ready?: boolean
  archive?: { fileName?: string; sha256?: string; byteSize?: number }
  format?: {
    kind?: string
    version?: number | null
    workbench?: string | null
    manifest?: string | null
  }
  findings?: CanvasArchiveFinding[]
  missingMedia?: CanvasArchiveMissingMedia[]
  damagedMembers?: CanvasArchiveDamagedMember[]
  digestMismatches?: CanvasArchiveDigestMismatch[]
  projects?: Array<{ sourceId?: string; name?: string; mediaCount?: number }>
  references?: Array<Record<string, unknown>>
  accountData?: { included?: boolean; entries?: Array<Record<string, unknown>> }
}

export type CanvasArchiveIssue = {
  storageKey?: string
  path?: string
  code: string
  message: string
}

export type CanvasFailure = {
  status: number
  code: string
  message: string
  report?: CanvasArchiveReport
  issues?: CanvasArchiveIssue[]
}

export type CanvasResult<T> = { ok: true; value: T } | { ok: false; error: CanvasFailure }

export type CanvasArchiveImportValue = {
  canvases: CanvasProject[]
  report: CanvasArchiveReport
}

export type CanvasArchiveExportValue = {
  blob: Blob
  fileName: string
  version?: string
}

export type CanvasArchiveFile = {
  name: string
  bytes: Uint8Array
}

export type CanvasFramePosition = 'first' | 'last' | 'current'

export type CanvasFrameCapture = {
  nodeId: string
  edgeId: string
  title: string
  position: CanvasFramePosition
  frameIndex: number
  timeSeconds: number
  fps: number
  durationSeconds: number
  previewMapped: boolean
  mimeType: 'image/png'
  bytes: number
  sha256: string
  width: number
  height: number
  assetVersionId: string
  sourceAssetVersionId: string
}

export type CanvasFrameCaptureValue = {
  canvas: CanvasProject
  frame: CanvasFrameCapture
}

export type CanvasFrameCaptureInput = {
  expectedVersion: number
  sourceNodeId: string
  frame: CanvasFramePosition
  currentTime?: number
}
