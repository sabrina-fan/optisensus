export type JmRole = 'person' | 'voice'

export type JmAuthorizationInput = {
  allowedProjects: 'all' | string[]
  externalTransmission: boolean
  validUntil: string | null
}

export type JmMediaView = {
  role: JmRole
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  createdAt: string
  updatedAt: string
}

export type JmLibraryView = {
  id: string
  name: string
  purpose: string
  authorization: JmAuthorizationInput
  assetRevision: number
  ready: boolean
  media: { person: JmMediaView | null; voice: JmMediaView | null }
  createdAt: string
  updatedAt: string
}

export type JmLibraryTrashView = { id: string; name: string; deletedAt: string }

export type JmTaskMediaView = JmMediaView & {
  sourceLibraryId: string
  sourceLibraryName: string
  sourceLibraryRevision: number
}

export type JmTaskView = {
  id: string
  projectId: string
  name: string
  kind: string
  script: string
  speed: number
  budget: number
  spent: number
  segments: Record<string, unknown>[]
  libraryId: string | null
  libraryName: string | null
  materialRevision: string | null
  media: { person: JmTaskMediaView | null; voice: JmTaskMediaView | null }
  version: number
  createdAt: string
  updatedAt: string
}

export type JmUploadView = {
  uploadId: string
  libraryId: string
  role: JmRole
  status: string
  fileName: string
  contentType: string
  byteSize: number
  retentionClass: string
  partSizeBytes: number
  partCount: number
  uploadedParts: { partNumber: number; byteSize: number; sha256: string }[]
  expiresAt: string
  graceUntil: string
  uploadGrant?: { url: string; method: string; expiresAt: string }
  versionId?: string
}

export type JmUploadRecordView = {
  uploadId: string
  libraryId: string
  role: JmRole
  status: 'pending' | 'registered'
  fileName: string
  contentType: string
  byteSize: number
  createdAt: string
  updatedAt: string
}

export type JmReadGrantView = {
  url: string
  method: string
  expiresAt: string
  purpose: 'preview' | 'transfer'
  versionId: string
}

export type JmLibraryList = { defaultLibraryId: string | null; libraries: JmLibraryView[] }

export type UploadMediaInput = {
  role: JmRole
  fileName: string
  contentType: string
  bytes: Buffer
}
