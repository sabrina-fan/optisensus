export type ImportWorkbench = 'ic' | 'cy' | 'jm'

type ArchiveFormatKind = 'infinite-canvas' | 'cy-book' | 'jm-task' | 'unsupported'

type FindingSeverity = 'error' | 'warning' | 'info'

export type ImportFinding = {
  code: string
  severity: FindingSeverity
  message: string
  location: string
}

export type MissingMediaReason = 'member_missing' | 'manifest_entry_missing'

export type MissingMedia = {
  projectSourceId: string
  field: string
  expectedPath: string
  reason: MissingMediaReason
  storageKey?: string
}

export type DamagedMember = {
  path: string
  code: string
  message: string
}

export type DigestMismatch = {
  path: string
  location: string
  expected: string
  actual: string
}

export type MediaReference = {
  sourceProjectId: string
  field: string
  member: string
  status: 'resolved' | 'missing'
  role: string
  referencedBy: string
  mimeType?: string
  bytes?: number
  sha256?: string
}

export type LocalPathFinding = {
  location: string
  value: string
}

export type UnparseableField = {
  location: string
  field: string
  reason: string
}

export type AccountDataEntry = {
  location: string
  key: string
  kind: 'account' | 'credential'
  action: 'removed' | 'included'
}

export type MediaCategory = 'image' | 'video' | 'audio' | 'document' | 'other'

export type MediaPurpose = 'reference' | 'source' | 'cover' | 'output'

export type ParsedMedia = {
  archiveMember: string
  fields: string[]
  name: string
  category: MediaCategory
  purpose: MediaPurpose
  mimeType: string
  bytes: number
  sha256: string
  data: Buffer
}

type SourceFileRecord = {
  path: string
  bytes: number
  sha256: string
}

export type ParsedArchiveFile = {
  storageKey: string
  path: string
  mimeType: string
  bytes: number
  sha256: string
}

export type ParsedImportProject = {
  sourceId: string
  sourceVersion: string
  sourceDigest: string
  name: string
  snapshot: unknown
  media: ParsedMedia[]
  references: MediaReference[]
  sourceFiles: SourceFileRecord[]
  archiveFiles?: ParsedArchiveFile[]
}

type PreflightProjectSummary = {
  sourceId: string
  sourceVersion: string
  sourceDigest: string
  name: string
  mediaCount: number
  referenceCount: number
}

export type ExpectedWrites = {
  preflightRecords: number
  importRecords: number
  projects: number
  mediaFiles: number
  mediaBytes: number
  assetRecords: number
  assetVersions: number
  assetReferences: number
  uploads: number
  holds: number
  reusableAssetVersions: number
}

export type ArchiveFormat = {
  kind: ArchiveFormatKind
  version: number | null
  workbench: ImportWorkbench | null
  manifest: string | null
}

export type PreflightReport = {
  ready: boolean
  archive: {
    fileName: string
    sha256: string
    byteSize: number
  }
  format: ArchiveFormat
  findings: ImportFinding[]
  missingMedia: MissingMedia[]
  damagedMembers: DamagedMember[]
  digestMismatches: DigestMismatch[]
  references: MediaReference[]
  localPaths: LocalPathFinding[]
  unparseableFields: UnparseableField[]
  accountData: {
    included: boolean
    entries: AccountDataEntry[]
  }
  projects: PreflightProjectSummary[]
  expectedWrites: ExpectedWrites
}

export type ParsedImportArchive = {
  format: ArchiveFormat
  archiveSha256: string
  archiveByteSize: number
  manifestHash: string
  projects: ParsedImportProject[]
  report: PreflightReport
}

export type ImportParseOptions = {
  workbench: ImportWorkbench
  fileName?: string
  archiveSha256?: string
  includeAccountData?: boolean
}

export type ParsedFormatProjects = {
  version: number | null
  projects: ParsedImportProject[]
}
