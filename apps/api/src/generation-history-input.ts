import { createHash } from 'node:crypto'
import { accessFail, isIdentifier } from './access-policy.js'
import { isRecord } from './mp-005-contract-base.js'

export type HistoryKind = 'image' | 'video'
export type HistoryScope = {
  workspaceId: string
  ownerNamespace: string
  projectId: string
  userId: string
  canManage: boolean
  canWrite: boolean
}
type View = 'normal' | 'hidden' | 'trash'
export type HistoryPage = { kind: HistoryKind; view: View; cursor: string | undefined }
export type HistoryChange = {
  kind: HistoryKind
  action: 'hide' | 'unhide' | 'trash' | 'restore'
  items: { id: string; version: number }[]
}

export function forbidden(): never {
  return accessFail('GENERATION_HISTORY_FORBIDDEN', '无权访问此生成历史', 403, 'history_forbidden')
}
export function conflict(): never {
  return accessFail(
    'GENERATION_HISTORY_CONFLICT',
    '历史状态已变化或有受保护的记录，请刷新后重试',
    409,
    'history_conflict',
  )
}
function invalid(): never {
  return accessFail('INVALID_GENERATION_HISTORY_INPUT', '生成历史参数无效', 400, 'history_invalid')
}
function exact(value: unknown, keys: string[]) {
  if (!isRecord(value) || Object.keys(value).some((k) => !keys.includes(k))) return invalid()
  return value
}
function kindOf(kind: unknown): HistoryKind {
  if (kind === 'image' || kind === 'video') return kind
  return invalid()
}
export function readPage(query: unknown): HistoryPage {
  const { kind, view, cursor } = exact(query, ['kind', 'view', 'cursor'])
  if (view !== 'normal' && view !== 'hidden' && view !== 'trash') return invalid()
  if (cursor !== undefined && (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/u.test(cursor)))
    return invalid()
  return { kind: kindOf(kind), view, cursor }
}
function target(value: unknown) {
  const { id, version } = exact(value, ['id', 'version'])
  if (
    !isIdentifier(id) ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    version > 2147483647
  )
    return invalid()
  return { id, version }
}
export function readChange(value: unknown): HistoryChange {
  const { action, kind, items } = exact(value, ['action', 'kind', 'items'])
  if (action !== 'hide' && action !== 'unhide' && action !== 'trash' && action !== 'restore') return invalid()
  if (!Array.isArray(items) || !items.length || items.length > 50) return invalid()
  const targets = items.map(target)
  if (new Set(targets.map((t) => t.id)).size !== targets.length) return invalid()
  return { kind: kindOf(kind), action, items: targets }
}
export function readVisibility(value: unknown) {
  const { ids, kind } = exact(value, ['ids', 'kind'])
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 100 ||
    !ids.every(isIdentifier) ||
    new Set(ids).size !== ids.length
  )
    return invalid()
  return { kind: kindOf(kind), ids }
}

// 只携带上页尾行的位置。过滤条件和用户参与摘要，每页仍独立鉴权。
export function pageToken(scope: HistoryScope, page: HistoryPage, createdAt: Date, id: string) {
  const { workspaceId, ownerNamespace, projectId, userId } = scope
  const digest = createHash('sha256')
    .update(
      JSON.stringify([workspaceId, ownerNamespace, projectId, userId, page.kind, page.view, createdAt, id]),
    )
    .digest('base64url')
  return Buffer.from(JSON.stringify([createdAt, id, digest])).toString('base64url')
}
export function pagePosition(scope: HistoryScope, page: HistoryPage) {
  if (!page.cursor) return {}
  let position: unknown
  try {
    position = JSON.parse(Buffer.from(page.cursor, 'base64url').toString())
  } catch {
    return invalid()
  }
  if (!Array.isArray(position) || typeof position[0] !== 'string' || !isIdentifier(position[1]))
    return invalid()
  const createdAt = new Date(position[0])
  const id = position[1]
  if (!Number.isFinite(createdAt.getTime()) || pageToken(scope, page, createdAt, id) !== page.cursor)
    return invalid()
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] }
}
