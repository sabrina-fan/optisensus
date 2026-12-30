import { isIdentifier } from './access-policy.js'
import { isRecord, MP005_MEDIA_TYPE } from './mp-005-contract-base.js'
import {
  conflict,
  forbidden,
  type HistoryScope,
  type HistoryChange,
  type HistoryKind,
} from './generation-history-input.js'

type Row = Record<string, unknown>
function date(value: unknown) {
  if (value === null || value instanceof Date) return value
  return conflict()
}
function stateOf(value: unknown) {
  if (value === 'succeeded' || value === 'failed' || value === 'cancelled' || value === 'pending')
    return value
  return conflict()
}
function output(value: unknown) {
  if (!isRecord(value)) return []
  const { assetId, versionId } = value
  return isIdentifier(assetId) && isIdentifier(versionId) ? [{ assetId, versionId }] : []
}
function outputKeys(value: unknown) {
  return Array.isArray(value) ? value.flatMap(output) : []
}
export function historyRow(row: Row) {
  const { id, version, userId, model, pendingReview } = row
  if (
    !isIdentifier(id) ||
    typeof userId !== 'string' ||
    typeof model !== 'string' ||
    typeof pendingReview !== 'boolean'
  )
    return conflict()
  if (
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 1 ||
    !(row.createdAt instanceof Date)
  )
    return conflict()
  const state = stateOf(row.state)
  return {
    id,
    version,
    userId,
    model,
    state,
    pendingReview,
    pending: pendingReview || state === 'pending',
    createdAt: row.createdAt,
    hiddenAt: date(row.hiddenAt),
    trashedAt: date(row.trashedAt),
    outputs: outputKeys(row.outputs),
  }
}
export type HistoryRow = ReturnType<typeof historyRow>

export function outputVersion(link: Row, kind: HistoryKind) {
  const { assetId, platformVersionId: versionId, contentType, fileName } = link
  const byteSize = Number(link.byteSize)
  if (
    !isIdentifier(assetId) ||
    !isIdentifier(versionId) ||
    typeof fileName !== 'string' ||
    !Number.isSafeInteger(byteSize) ||
    byteSize < 1
  )
    return
  if (
    typeof contentType !== 'string' ||
    !MP005_MEDIA_TYPE.test(contentType) ||
    !contentType.startsWith(kind + '/')
  )
    return
  return { assetId, versionId, fileName, byteSize, contentType }
}
type Version = NonNullable<ReturnType<typeof outputVersion>>
export type Resources = { versions: Map<string, Version>; referenced: Map<string, string> }

export function protection(row: HistoryRow, referenced: Map<string, string>) {
  if (row.pending) return 'pending'
  return row.outputs.some((o) => referenced.get(o.versionId) === o.assetId) ? 'referenced' : null
}
export function historyItem(row: HistoryRow, scope: HistoryScope, { versions, referenced }: Resources) {
  const { id, version, userId, createdAt, model, state, trashedAt } = row
  const outputs = row.outputs.flatMap((o) => {
    const version = versions.get(o.versionId)
    return version?.assetId === o.assetId ? [version] : []
  })
  return {
    id,
    version,
    mine: userId === scope.userId,
    createdAt: createdAt.toISOString(),
    model,
    state,
    protectedReason: protection(row, referenced),
    trashedAt: trashedAt?.toISOString() ?? null,
    reviewAfter: trashedAt ? new Date(trashedAt.getTime() + 30 * 86400000).toISOString() : null,
    outputs,
  }
}

export function personal(action: HistoryChange['action']) {
  return action === 'hide' || action === 'unhide'
}
export function planChange(scope: HistoryScope, row: HistoryRow, action: HistoryChange['action']) {
  if (personal(action)) {
    if (row.userId !== scope.userId) return forbidden()
    if (row.trashedAt || row.pending) return conflict()
    return { field: 'hiddenAt', set: action === 'hide', current: row.hiddenAt }
  }
  if (!scope.canManage) return forbidden()
  if (action === 'trash' && row.pending) return conflict()
  return { field: 'trashedAt', set: action === 'trash', current: row.trashedAt }
}
