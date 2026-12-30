import type { ConnectedBusinessClient } from '@optisensus/database'
import { accessFail, isIdentifier } from '../access-policy.js'
import type { AuthorizedWorkbenchScope } from '../workbench-access.service.js'
import type { PlatformAssetsClient } from '../platform-assets.client.js'
import type { AssetStore } from '../asset-store.js'
import { sha256Hex } from '../personal-assets/canonical.js'

export type Row = Record<string, unknown>
export type CatalogContext = {
  db: ConnectedBusinessClient
  actor: AuthorizedWorkbenchScope
  platform: PlatformAssetsClient
  assetStore: AssetStore
  project: (id: string) => Promise<void>
}
export function invalid(): never {
  return accessFail('CATALOG_INPUT', '请检查素材和版本信息', 400, 'catalog_input')
}
export function missing(): never {
  return accessFail('CATALOG_NOT_FOUND', '素材不存在或已移除', 404, 'catalog_missing')
}
export function denied(): never {
  return accessFail('CATALOG_FORBIDDEN', '当前素材未授权此用途', 403, 'catalog_rights')
}
export function conflict(): never {
  return accessFail('CATALOG_CONFLICT', '素材状态已变更，请刷新后重试', 409, 'catalog_conflict')
}
export function fields(value: unknown, allowed: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  const row = value as Row
  if (Object.keys(row).some((key) => !allowed.includes(key) && key !== 'requestId')) invalid()
  return row
}
export function identifier(value: unknown) {
  if (!isIdentifier(value) || value === '.' || value === '..') invalid()
  return value
}
export function title(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) invalid()
  return value.trim()
}
export function digest(...values: unknown[]) {
  return sha256Hex(JSON.stringify(values))
}
export function entryView(row: Row) {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    source: row.workbench,
    category: row.category,
    content: row.content,
    version: row.assetVersionId,
    tags: [],
    managed: true,
  }
}
export function matches(row: Row, q: string, category: string) {
  const tags: unknown[] = Array.isArray(row.tags) ? row.tags : []
  return (
    (!category || row.category === category) &&
    [row.title, row.category, row.content, ...tags].some(
      (value) => typeof value === 'string' && value.toLowerCase().includes(q.toLowerCase()),
    )
  )
}
