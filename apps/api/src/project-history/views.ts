import { historyExpiredAt, historyIsRestorable } from './rules.ts'
import type {
  ProjectHistoryAccessGrantRecord,
  ProjectHistoryListEntry,
  ProjectHistoryReferenceRecord,
} from './types.ts'

export function historyEntryView(entry: ProjectHistoryListEntry, now: Date): Record<string, unknown> {
  return {
    historyId: entry.id,
    versionNo: entry.versionNo,
    title: entry.title,
    styleName: entry.styleName,
    category: entry.category,
    fileName: entry.fileName,
    outputSha256: entry.outputSha256,
    outputBytes: entry.outputBytes,
    width: entry.width,
    height: entry.height,
    fps: entry.fps,
    frames: entry.frames,
    durationSeconds: entry.durationSeconds,
    sourceEditId: entry.sourceEditId,
    sourceFlowVersion: entry.sourceFlowVersion,
    sourceApprovalId: entry.sourceApprovalId,
    renderId: entry.renderId,
    outputVersionId: entry.outputVersionId,
    deleted: entry.deletedAt !== null,
    deletedAt: entry.deletedAt,
    expiresAt: entry.expiresAt,
    expired: entry.deletedAt !== null && historyExpiredAt(entry.expiresAt, now),
    restorable: historyIsRestorable(
      { deletedAt: entry.deletedAt, expiresAt: entry.expiresAt, purgedAt: entry.purgedAt },
      now,
    ),
    purged: entry.purgedAt !== null,
    purgedAt: entry.purgedAt,
    activeReferenceCount: entry.activeReferenceCount,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  }
}

export function historyReferenceView(record: ProjectHistoryReferenceRecord): Record<string, unknown> {
  return {
    referenceId: record.id,
    historyId: record.historyId,
    holderId: record.holderId,
    state: record.state,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    releasedByUserId: record.releasedByUserId,
    releasedAt: record.releasedAt,
  }
}

export function historyAccessGrantView(input: {
  grant: ProjectHistoryAccessGrantRecord
  historyId: string
  versionNo: number
  fileName: string
  outputSha256: string
  outputBytes: number
  url: string
  apiPath: string
  expiresInSeconds: number
}): Record<string, unknown> {
  return {
    grantId: input.grant.id,
    historyId: input.historyId,
    versionNo: input.versionNo,
    purpose: input.grant.purpose,
    url: input.url,
    apiPath: input.apiPath,
    method: 'GET',
    expiresAt: input.grant.expiresAt,
    expiresInSeconds: input.expiresInSeconds,
    fileName: input.fileName,
    outputSha256: input.outputSha256,
    outputBytes: input.outputBytes,
    revokedAt: input.grant.revokedAt,
  }
}
