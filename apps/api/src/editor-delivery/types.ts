import type {
  EditorAssetRef,
  EditorRevisionSummary,
  EditorSnapshot,
  EditorSubtitle,
  SubtitleInput,
} from '../editor/types.ts'

export type HandoffSourceKind = 'auto-edit' | 'book-draft'
export type ExportItemKind = 'video' | 'subtitle' | 'project'
export type ExportItemStatus = 'pending' | 'ready' | 'failed'

export type HandoffScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
}

export type EditorDeliveryScope = HandoffScope & { projectId: string }

export type BookHandoffMetadata = {
  bookId: string
  title: string
  version: number
  pageCount: number
  coverPage: number
}

export type HandoffMetadata = {
  bookShotEnds?: number[]
  module: HandoffSourceKind
  book?: BookHandoffMetadata
}

export type HandoffRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  sourceKind: HandoffSourceKind
  sourceId: string
  sourceVersion: number
  sourceTitle: string
  sourceProjectId: string
  sourceAsset: EditorAssetRef
  targetProjectId: string
  targetProjectName: string
  metadata: HandoffMetadata
  createdByUserId: string
  createdAt: string
}

export type ExportItemRecord = {
  id: string
  exportId: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
  kind: ExportItemKind
  status: ExportItemStatus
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
export type VideoOutput = { resolution: ExportResolution; width: number; height: number }

export type ExportRecord = {
  output?: VideoOutput
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  projectId: string
  revision: number
  snapshot: EditorSnapshot & { bookSound?: { revision: number; id: string; planDigest: string } }
  summary: EditorRevisionSummary
  createdByUserId: string
  createdAt: string
  items: ExportItemRecord[]
}

export type HandoffInput = {
  sourceKind: HandoffSourceKind
  sourceId: string
  sourceVersion: number
  sourceTitle: string
  sourceAsset: { assetId: string; versionId: string }
  width: number
  height: number
  fps: number
  frameCount: number
  subtitles: SubtitleInput[]
  bookId?: string
  projectName?: string
}

export type ExportUploadedVersion = {
  versionId: string
  sha256: string
  byteSize: number
}

export type ExportItemUpdate = {
  expected: Pick<ExportItemRecord, 'updatedAt' | 'status' | 'attemptCount'>
  status: ExportItemStatus
  byteSize?: number | null
  sha256?: string | null
  platformVersionId?: string | null
  errorCode?: string | null
  errorMessage?: string | null
  markAttempt: boolean
}

export type ExportItemView = {
  id: string
  kind: ExportItemKind
  status: ExportItemStatus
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

export type ExportRecordView = {
  output?: VideoOutput
  id: string
  projectId: string
  revision: number
  createdAt: string
  createdByUserId: string
  summary: EditorRevisionSummary
  snapshot: EditorSnapshot
  items: ExportItemView[]
}

export type HandoffView = {
  id: string
  sourceKind: HandoffSourceKind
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
  relation: 'source' | 'target' | 'both'
}

export type ProjectPackageMetadata = {
  exportId: string
  revision: number
  exportedAt: string
  sourceTask?: {
    kind: HandoffSourceKind
    id: string
    version: number
    title: string
    book?: BookHandoffMetadata
  }
}

export type SnapshotAsset = EditorAssetRef & { relativePath: string }

export type ProjectPackageSnapshot = Omit<EditorSnapshot, 'source' | 'audio' | 'replacements'> & {
  source: Omit<EditorSnapshot['source'], 'asset'> & { asset: SnapshotAsset }
  audio: EditorSnapshot['audio'] & { relativePath: string }
  replacements: (Omit<EditorSnapshot['replacements'][number], 'asset'> & { asset: SnapshotAsset })[]
  subtitles: EditorSubtitle[]
}
