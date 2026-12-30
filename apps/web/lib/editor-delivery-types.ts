import type { EditorAssetRef, EditorRevisionSummary, EditorSnapshot, EditorState } from './editor-types.ts'

export type DeliverySourceKind = 'auto-edit' | 'book-draft'
export type DeliveryExportItemKind = 'video' | 'subtitle' | 'project'
export type DeliveryExportItemStatus = 'pending' | 'ready' | 'failed'
export type HandoffRelation = 'source' | 'target' | 'both'

export type HandoffBook = {
  bookId: string
  title: string
  version: number
  pageCount: number
  coverPage: number
}

export type HandoffMetadata = {
  bookShotEnds?: number[]
  module: DeliverySourceKind
  book?: HandoffBook
}

export type HandoffView = {
  id: string
  sourceKind: DeliverySourceKind
  sourceId: string
  sourceVersion: number
  sourceTitle: string
  sourceProjectId: string
  sourceAsset: EditorAssetRef
  targetProjectId: string
  targetProjectName: string
  metadata: HandoffMetadata
  createdAt: string
  createdByUserId: string
  relation: HandoffRelation
}

export type HandoffResult = {
  reused: boolean
  handoff: HandoffView
  project: { id: string; name: string; canWrite: boolean }
  editor: EditorState
}

export type DeliveryExportItem = {
  id: string
  kind: DeliveryExportItemKind
  status: DeliveryExportItemStatus
  fileName: string
  contentType: string
  byteSize: number | null
  sha256: string | null
  platformVersionId: string | null
  errorCode: string | null
  errorMessage: string | null
  attemptCount: number
  createdAt: string
  updatedAt: string
}

export type ExportResolution = '720p' | '1080p'

export type DeliveryExport = {
  output?: { resolution: ExportResolution; width: number; height: number }
  id: string
  projectId: string
  revision: number
  createdAt: string
  createdByUserId: string
  summary: EditorRevisionSummary
  snapshot: EditorSnapshot
  items: DeliveryExportItem[]
}

export type HandoffPayload = {
  sourceKind: DeliverySourceKind
  sourceId: string
  sourceVersion: number
  sourceTitle: string
  sourceAsset: { assetId: string; versionId: string }
  width: number
  height: number
  fps: number
  frameCount: number
  subtitles: { fromFrame: number; toFrame: number; text: string }[]
  bookId?: string
  projectName?: string
}

export type HandoffForm = {
  sourceKind: DeliverySourceKind
  sourceId: string
  sourceVersion: number
  sourceTitle: string
  sourceAssetId: string
  bookId: string
  projectName: string
  width: number
  height: number
  fps: number
  frameCount: number
  initialSubtitle: string
}

export type DeliveryAttemptFailure = {
  code: string
  message: string
}
