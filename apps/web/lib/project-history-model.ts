import type {
  ProjectHistoryAccess,
  ProjectHistoryDetail,
  ProjectHistoryDigestVerification,
  ProjectHistoryEntry,
  ProjectHistoryReference,
} from './project-history-types.ts'

export {
  parseProjectHistoryDetailPayload,
  parseProjectHistoryListPayload,
  parseProjectHistoryPurgePayload,
} from './project-history-parsers.ts'

export const HISTORY_RETENTION_DAYS = 60

export function historyVersionLabel(entry: Pick<ProjectHistoryEntry, 'title' | 'versionNo'>): string {
  return `V${entry.versionNo} · ${entry.title}`
}

export function historyRetentionHint(days: number): string {
  return `删除后移入回收区并可保留 ${days} 天；到期前可恢复，满 ${days} 天后会永久删除该版本的 MP4。`
}

export function historyDeleteConfirmText(entry: Pick<ProjectHistoryEntry, 'title' | 'versionNo'>): string {
  return `从历史成片中删除「${entry.title} V${entry.versionNo}」？可在「已删除」中恢复，满 ${HISTORY_RETENTION_DAYS} 天后会永久删除该版本的 MP4。`
}

export function historyExpiryLabel(expiresAt: string | null): string {
  if (!expiresAt) return '—'
  const date = new Date(expiresAt)
  if (Number.isNaN(date.getTime())) return expiresAt
  return `${date.toISOString().replace('T', ' ').slice(0, 16)} 到期`
}

export function historyExpiryFact(
  entry: Pick<ProjectHistoryEntry, 'purged' | 'purgedAt' | 'deleted' | 'expiresAt'>,
): string {
  if (entry.purged) {
    return entry.purgedAt ? `已到期清理（${historyExpiryLabel(entry.purgedAt)}）` : '已到期清理'
  }
  if (entry.deleted) return historyExpiryLabel(entry.expiresAt)
  return `未删除，${HISTORY_RETENTION_DAYS} 天保留期尚未开始`
}

export type HistoryAccessGrant = ProjectHistoryAccess & { historyUpdatedAt: string }

export function historyAccessAfterMutation(
  accessByHistory: Readonly<Record<string, HistoryAccessGrant | undefined>>,
  historyId: string,
): Record<string, HistoryAccessGrant | undefined> {
  if (accessByHistory[historyId] === undefined) return accessByHistory
  const next = { ...accessByHistory }
  delete next[historyId]
  return next
}

export function historyPresentedAccess(
  entry: Pick<ProjectHistoryEntry, 'deleted' | 'purged' | 'historyId' | 'updatedAt'>,
  access: HistoryAccessGrant | undefined,
  now: Date,
): HistoryAccessGrant | undefined {
  if (!access || entry.deleted || entry.purged || access.revokedAt !== null) return undefined
  if (entry.historyId !== access.historyId || entry.updatedAt !== access.historyUpdatedAt) return undefined
  const expiry = Date.parse(access.expiresAt)
  if (!Number.isFinite(expiry) || now.getTime() >= expiry) return undefined
  return access
}

export function historyRestoreStateLabel(
  detail: Pick<ProjectHistoryDetail, 'purged' | 'deleted' | 'expiresAt'>,
  now: Date,
): string {
  if (detail.purged) return '已到期清理'
  if (!detail.deleted) return '未删除'
  if (!detail.expiresAt) return '可恢复'
  const expiry = Date.parse(detail.expiresAt)
  if (!Number.isFinite(expiry) || now.getTime() >= expiry) return '已到期，等待清理'
  return '可恢复'
}

export function historyEntryStateLabel(entry: ProjectHistoryEntry, now: Date): string {
  if (!entry.deleted) return '有效'
  return historyRestoreStateLabel(entry, now)
}

export function historyByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function historyOutputSummary(entry: ProjectHistoryEntry): string {
  return `${entry.width}×${entry.height} @ ${entry.fps}fps · ${entry.frames} 帧 · ${entry.durationSeconds.toFixed(2)} 秒 · ${historyByteSize(entry.outputBytes)}`
}

export function historyDigestShort(sha256: string): string {
  return sha256.length > 12 ? `${sha256.slice(0, 12)}…` : sha256
}

export function historyReferenceCountLabel(count: number): string {
  if (count <= 0) return '未被引用，到期清理可释放对象持有'
  return `仍被 ${count} 个引用占用，到期清理会先跳过`
}

export function historyAccessPurposeLabel(purpose: ProjectHistoryAccess['purpose']): string {
  return purpose === 'download' ? '下载' : '预览'
}

export function historyAccessSummary(access: ProjectHistoryAccess): string {
  return `${historyAccessPurposeLabel(access.purpose)}链接已生成，有效期至 ${access.expiresAt}（${access.expiresInSeconds} 秒）`
}

export function historyActiveReferenceCount(references: ProjectHistoryReference[]): number {
  return references.filter((entry) => entry.state === 'active').length
}

export function historyDigestVerificationText(verification: ProjectHistoryDigestVerification): string {
  if (!verification.matched) return '恢复前摘要比对失败，原片与历史记录不一致。'
  return `恢复成功，已比对原片摘要 ${historyDigestShort(verification.verifiedSha256)}（${verification.verifiedBytes} B），与历史记录一致。`
}
