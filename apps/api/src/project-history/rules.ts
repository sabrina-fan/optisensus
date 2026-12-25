export const HISTORY_RETENTION_DAYS = 60
export const HISTORY_RETENTION_SECONDS = HISTORY_RETENTION_DAYS * 24 * 60 * 60

export type HistoryLifecycle = {
  deletedAt: string | null
  expiresAt: string | null
  purgedAt: string | null
}

export type HistoryAccessGrantState = {
  expiresAt: string
  revokedAt: string | null
}

export type HistoryAccessState = 'ok' | 'revoked' | 'expired' | 'recycled' | 'purged'

export type HistoryDigest = {
  sha256: string
  byteSize: number
}

export type HistoryQueryEntry = {
  title: string
  styleName: string
  category: string
  fileName: string
  versionNo: number
}

export function historyRetentionExpiry(deletedAt: string): string {
  const base = Date.parse(deletedAt)
  if (!Number.isFinite(base)) throw new Error('回收时间无效')
  return new Date(base + HISTORY_RETENTION_SECONDS * 1000).toISOString()
}

export function historyExpiredAt(expiresAt: string | null, now: Date): boolean {
  if (expiresAt === null) return false
  const expiry = Date.parse(expiresAt)
  if (!Number.isFinite(expiry)) return true
  return now.getTime() >= expiry
}

export function historyIsRestorable(entry: HistoryLifecycle, now: Date): boolean {
  if (entry.purgedAt !== null) return false
  if (entry.deletedAt === null) return true
  return !historyExpiredAt(entry.expiresAt, now)
}

export function historyAccessState(
  grant: HistoryAccessGrantState,
  history: HistoryLifecycle,
  now: Date,
): HistoryAccessState {
  if (history.purgedAt !== null) return 'purged'
  if (history.deletedAt !== null) return 'recycled'
  if (grant.revokedAt !== null) return 'revoked'
  if (historyExpiredAt(grant.expiresAt, now)) return 'expired'
  return 'ok'
}

export function historyDigestMatches(original: HistoryDigest, actual: HistoryDigest): boolean {
  return original.sha256 === actual.sha256 && original.byteSize === actual.byteSize
}

function normalizeQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .filter((term) => term.length > 0)
}

export function historyMatchesQuery(entry: HistoryQueryEntry, query: string, version?: number): boolean {
  if (version !== undefined && version !== entry.versionNo) return false
  const terms = normalizeQuery(query)
  if (terms.length === 0) return true
  const haystack = [entry.title, entry.styleName, entry.category, entry.fileName].join(' ').toLowerCase()
  return terms.every((term) => haystack.includes(term))
}
