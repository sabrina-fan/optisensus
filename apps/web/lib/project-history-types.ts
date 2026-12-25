export type ProjectHistoryEntry = {
  historyId: string
  versionNo: number
  title: string
  styleName: string
  category: string
  fileName: string
  outputSha256: string
  outputBytes: number
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  sourceEditId: string
  sourceFlowVersion: number
  sourceApprovalId: string | null
  renderId: string
  deleted: boolean
  deletedAt: string | null
  expiresAt: string | null
  expired: boolean
  restorable: boolean
  purged: boolean
  purgedAt: string | null
  activeReferenceCount: number
  createdAt: string
  updatedAt: string
}

export type ProjectHistoryReference = {
  referenceId: string
  historyId: string
  holderId: string
  state: 'active' | 'released'
  createdByUserId: string
  createdAt: string
  releasedByUserId: string | null
  releasedAt: string | null
}

export type ProjectHistoryDetail = ProjectHistoryEntry & {
  references: ProjectHistoryReference[]
}

export type ProjectHistoryList = {
  retentionDays: number
  deleted: boolean
  query: string
  version: number | null
  total: number
  offset: number
  nextOffset: number | null
  entries: ProjectHistoryEntry[]
}

export type ProjectHistoryAccess = {
  grantId: string
  historyId: string
  versionNo: number
  purpose: 'preview' | 'download'
  url: string
  apiPath: string
  method: string
  expiresAt: string
  expiresInSeconds: number
  fileName: string
  outputSha256: string
  outputBytes: number
  revokedAt: string | null
}

export type ProjectHistoryDigestVerification = {
  originalSha256: string
  verifiedSha256: string
  originalBytes: number
  verifiedBytes: number
  matched: boolean
}

export type ProjectHistoryRecycleOutcome = {
  history: ProjectHistoryDetail
  recycle: {
    historyId: string
    deletedAt: string
    expiresAt: string
  }
}

export type ProjectHistoryRestoreOutcome = {
  restored: boolean
  digestVerification: ProjectHistoryDigestVerification | null
  history: ProjectHistoryDetail
}

export type ProjectHistoryReferenceOutcome = {
  created: boolean
  reference: ProjectHistoryReference
  activeReferenceCount: number
}

export type ProjectHistoryPurgeOutcomeView = {
  historyId: string
  versionNo: number
  title: string
  outcome: 'purged' | 'protected' | 'failed'
  activeReferenceCount: number
  holdId: string | null
  reason: string | null
}

export type ProjectHistoryPurgeResponse = {
  now: string
  retentionDays: number
  examined: number
  purged: ProjectHistoryPurgeOutcomeView[]
  protected: ProjectHistoryPurgeOutcomeView[]
  failed: ProjectHistoryPurgeOutcomeView[]
  outcomes: ProjectHistoryPurgeOutcomeView[]
}
