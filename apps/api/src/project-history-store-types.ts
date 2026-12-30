import type {
  ProjectHistoryAccessGrantRecord,
  ProjectHistoryRecord,
  ProjectHistoryReferenceRecord,
  ProjectHistoryScope,
} from './project-history/types.ts'

export type ProjectHistoryArchiveStoreInput = {
  scope: ProjectHistoryScope
  subtitleSrt?: string
  title: string
  styleName: string
  category: string
  fileName: string
  sourceEditId: string
  sourceFlowVersion: number
  sourceApprovalId: string | null
  renderId: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  createdByUserId: string
  createdAt: string
}

type TextMetadata = { id: string; length: number; sha256: string }
export type ProjectHistoryStore = {
  textMetadata(scope: ProjectHistoryScope, user: string, ids: string[]): Promise<TextMetadata[]>
  readText(
    scope: ProjectHistoryScope,
    user: string,
    id: string,
    version: number,
  ): Promise<(TextMetadata & { text: string | null })[]>
  findHistory(scope: ProjectHistoryScope, id: string): Promise<ProjectHistoryRecord | null>
  findHistoryBySource(
    scope: ProjectHistoryScope,
    sourceEditId: string,
    renderId: string,
  ): Promise<ProjectHistoryRecord | null>
  archiveHistory(
    input: ProjectHistoryArchiveStoreInput,
  ): Promise<{ record: ProjectHistoryRecord; created: boolean }>
  listHistories(scope: ProjectHistoryScope, filter: { deleted: boolean }): Promise<ProjectHistoryRecord[]>
  listReferences(scope: ProjectHistoryScope, historyId: string): Promise<ProjectHistoryReferenceRecord[]>
  countActiveReferencesByHistory(scope: ProjectHistoryScope): Promise<Map<string, number>>
  findReference(
    scope: ProjectHistoryScope,
    historyId: string,
    referenceId: string,
  ): Promise<ProjectHistoryReferenceRecord | null>
  createReference(input: {
    scope: ProjectHistoryScope
    expectedUpdatedAt: string
    historyId: string
    holderId: string
    createdByUserId: string
    createdAt: string
  }): Promise<{ record: ProjectHistoryReferenceRecord; created: boolean }>
  releaseReference(input: {
    scope: ProjectHistoryScope
    historyId: string
    referenceId: string
    releasedByUserId: string
    releasedAt: string
  }): Promise<ProjectHistoryReferenceRecord | null>
  createAccessGrant(input: {
    scope: ProjectHistoryScope
    expectedUpdatedAt: string
    historyId: string
    purpose: 'preview' | 'download'
    expiresAt: string
    createdByUserId: string
    createdAt: string
  }): Promise<ProjectHistoryAccessGrantRecord>
  findAccessGrant(
    scope: ProjectHistoryScope,
    grantId: string,
  ): Promise<ProjectHistoryAccessGrantRecord | null>
  recycleHistory(input: {
    scope: ProjectHistoryScope
    historyId: string
    deletedByUserId: string
    deletedAt: string
    expiresAt: string
  }): Promise<ProjectHistoryRecord | null>
  restoreHistory(input: {
    scope: ProjectHistoryScope
    historyId: string
    expectedUpdatedAt: string
    restoredByUserId: string
    restoredAt: string
  }): Promise<{ record: ProjectHistoryRecord | null; changed: boolean }>
  purgeExpired(input: {
    release: () => Promise<void>
    record: ProjectHistoryRecord
    automatic: boolean
    scope: ProjectHistoryScope
    purgedByUserId: string
    purgedAt: string
  }): Promise<'purged' | 'changed' | 'failed'>
  listDueForPurge(
    scope: ProjectHistoryScope,
    now: string,
    limit: number,
    actorId?: string,
  ): Promise<ProjectHistoryRecord[]>
  disconnect(): Promise<void>
}
