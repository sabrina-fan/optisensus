import type { AccessStore } from '../access-store.js'
import { forOpening } from '../access-records.js'
import type { BusinessModels } from '@optisensus/database'

type Row = Record<string, unknown>
function versionKey(row: Row) {
  return JSON.stringify([row.workspaceId, row.ownerNamespace, row.userId, row.workbench, row.assetVersionId])
}

function knownOwner(row: Row, userId: string) {
  return (
    row.userId === userId &&
    userId.length > 0 &&
    row.workbench === 'ic' &&
    typeof row.workspaceId === 'string' &&
    row.workspaceId.trim() !== '' &&
    typeof row.ownerNamespace === 'string' &&
    /^ns_[a-f0-9]{32}$/u.test(row.ownerNamespace)
  )
}

async function verifiedSources(rows: Row[], access: AccessStore, userId: string) {
  const verified = new Map<string, string>()
  const workspaces = new Set(rows.map((row) => row.workspaceId))
  for (const id of workspaces) {
    if (typeof id !== 'string' || !id) continue
    const opening = await access.entitlementFor(id, 'ic')
    if (opening && forOpening(await access.membershipFor(id, userId), opening))
      verified.set(id, opening.ownerNamespace)
  }
  return verified
}
function eligible(row: Row, userId: string, verified: Map<string, string>, versions: Set<string>) {
  if (
    !knownOwner(row, userId) ||
    typeof row.id !== 'string' ||
    !row.id ||
    verified.get(String(row.workspaceId)) !== row.ownerNamespace
  )
    return false
  if (row.kind === 'text') return row.assetVersionId === null && typeof row.content === 'string'
  return (
    ['image', 'video', 'audio', 'model'].includes(String(row.kind)) &&
    !!row.assetVersionId &&
    versions.has(versionKey(row))
  )
}

// 只投影已明确归属的旧记录。关闭目录入口即可回退，不复制文件或建立第二份持有。
export async function legacyDirectory(db: BusinessModels, userId: string, access: AccessStore) {
  const where = { userId, workbench: 'ic' }
  const rows = await db.personalAsset.findMany({
    where: { ...where, status: 'active' },
    orderBy: { id: 'asc' },
  })
  const verified = await verifiedSources(rows, access, userId)
  const files = await db.personalAssetVersion.findMany({
    where,
    select: { workspaceId: true, ownerNamespace: true, userId: true, workbench: true, assetVersionId: true },
  })
  const refs = await db.personalAssetReference.findMany({ where: { ...where, state: 'active' } })
  const versions = new Set(files.map(versionKey))
  const held = new Map<string, string>()
  const entries = []
  for (const row of rows) {
    if (!eligible(row, userId, verified, versions)) continue
    if (row.assetVersionId) held.set(String(row.id), versionKey(row))
    entries.push({
      id: 'legacy_' + row.id,
      kind: row.kind,
      title: row.title,
      category: row.category,
      tags: row.tags,
      content: row.kind === 'text' ? row.content : null,
      version: row.assetVersionId,
      source: 'ic',
    })
  }
  const holds = held.size + refs.filter((r) => held.get(String(r.entryId)) === versionKey(r)).length
  return {
    entries,
    preflight: {
      entries: rows.length,
      versions: files.length,
      holds,
      unresolved: rows.length - entries.length,
    },
  }
}
