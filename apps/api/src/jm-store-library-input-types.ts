import type {
  JmAuthorization,
  JmLibraryAssetRecord,
  JmLibraryRecord,
  JmLibraryUploadRecord,
  JmMediaRole,
  JmPurpose,
} from './jm/types.js'
import type { JmProjectScope, JmScope } from './jm-store-scope-types.js'

export type JmCreateLibraryStoreInput = {
  id: string
  scope: JmScope
  name: string
  purpose: JmPurpose
  authorization: JmAuthorization
  createdByUserId: string
  now: Date
}

export type JmCreateUploadStoreInput = {
  id: string
  libraryId: string
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  scope: JmScope
  createdByUserId: string
  now: Date
}

export type JmCompleteLibraryAssetInput = {
  uploadId: string
  libraryId: string
  role: JmMediaRole
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  platformVersionId: string
  assetId: string
  releaseOutboxId: string
  scope: JmScope
  now: Date
}

export type JmCompleteLibraryAssetResult = {
  library: JmLibraryRecord
  asset: JmLibraryAssetRecord
  upload: JmLibraryUploadRecord
}

export type JmApplyLibraryMediaInput = {
  compensationOutboxId: string
  role: JmMediaRole
  platformVersionId: string
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  releaseOutboxId: string
}

export type JmApplyLibraryTaskInput = {
  taskId: string
  expectedTaskVersion: number
  acquireHold(versionId: string, holderId: string): Promise<void>
  libraryId: string
  libraryName: string
  libraryRevision: number
  materialRevision: string
  media: readonly JmApplyLibraryMediaInput[]
  scope: JmProjectScope
  now: Date
}
