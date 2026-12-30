import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import { issuePersonalReadGrant } from '../personal-assets/storage.js'
import {
  conflict,
  denied,
  digest,
  fields,
  identifier,
  missing,
  type CatalogContext,
  type Row,
} from './policy.js'
import { capability, data, lockPublication, publishedView, versionOf } from './publications.js'

export function personalView(row: Row) {
  const source = data(row.source)
  const { summary, canPublish } = capability(row)
  const reference = data(row.rights).reference === true
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    source: row.workbench,
    category: row.category,
    content: summary ? source.summary : row.content,
    version: versionOf(row),
    tags: [],
    managed: true,
    canPublish,
    isReference: summary,
    sourceLabel: summary ? source.sourceLabel : undefined,
    contentType: source.contentType ?? null,
    rights: { reference, download: data(row.rights).download === true, generation: false, republish: false },
  }
}
export async function privateList(db: BusinessModels, userId: string) {
  const rows = await db.assetCatalogEntry.findMany({
    where: { userId, status: 'active' },
    orderBy: { createdAt: 'desc' },
  })
  const active = await db.assetCatalogPublication.findMany({
    where: {
      status: 'active',
      OR: [
        { userId },
        { id: { in: rows.flatMap((r) => (typeof r.publicationId === 'string' ? [r.publicationId] : [])) } },
      ],
    },
  })
  const byId = new Map(active.filter(visible).map((p) => [p.id, p]))
  const owned = new Map(active.filter(visible).map((p) => [p.entryId, p.id]))
  return rows.map((row) => {
    const item = personalView(row)
    if (!row.publicationId) return { ...item, publishedId: owned.get(row.id) ?? null }
    const pub = byId.get(row.publicationId)
    if (!pub)
      return {
        ...item,
        unavailable: true,
        content: null,
        rights: { ...item.rights, download: false, reference: false },
      }
    return { ...publishedView(pub, userId), id: row.id, public: false, managed: true, favorite: true }
  })
}
export async function publicList(db: BusinessModels, userId: string, id: string) {
  const rows = await db.assetCatalogPublication.findMany({
    where: { status: 'active', ...(id ? { id } : {}) },
    orderBy: { createdAt: 'desc' },
  })
  return rows.filter(visible).map((row) => publishedView(row, userId))
}
export async function collect(ctx: CatalogContext, id: string, value: unknown) {
  const requestId = identifier(fields(value, []).requestId)
  const { userId, workspaceId, ownerNamespace, workbench } = ctx.actor
  const requestDigest = digest('collect', id)
  const result = await ctx.db.$transaction(async (tx) => {
    await lockPublication(tx, id)
    const pub = await tx.assetCatalogPublication.findFirst({ where: { id, status: 'active' } })
    if (!pub || !visible(pub)) missing()
    const prior = await tx.assetCatalogEntry.findFirst({ where: { userId, requestId } })
    if (prior && (prior.status !== 'active' || prior.requestDigest !== requestDigest)) conflict()
    const existing = await tx.assetCatalogEntry.findFirst({
      where: { userId, publicationId: id, status: 'active' },
    })
    const snap = data(pub.snapshot)
    const row =
      existing ??
      (await tx.assetCatalogEntry.create({
        data: {
          id: 'cat_' + randomUUID(),
          workspaceId,
          ownerNamespace,
          workbench,
          userId,
          requestId,
          requestDigest,
          kind: snap.kind,
          title: snap.title,
          source: { version: pub.version, contentType: snap.contentType },
          rights: { basis: 'favorite' },
          publicationId: id,
          status: 'active',
        },
      }))
    return { ...publishedView(pub, userId), id: row.id, public: false, managed: true, favorite: true }
  })
  return { status: 201, body: { status: 'ok', entry: result } }
}
export async function authorized(
  db: BusinessModels,
  userId: string,
  id: string,
  use: 'reference' | 'download',
): Promise<Row> {
  const own = id.startsWith('pub_')
    ? null
    : await db.assetCatalogEntry.findFirst({ where: { id, userId, status: 'active' } })
  if (!own && !id.startsWith('pub_')) missing()
  const publicationId = own ? own.publicationId : id
  if (!publicationId) {
    if (!own || data(own.rights)[use] !== true) denied()
    return own
  }
  return publicOrigin(db, identifier(publicationId), use)
}
function visible(row: Row) {
  const rights = data(row.rights)
  return rights.visible === true && rights.declared === true
}
async function publicOrigin(db: BusinessModels, publicationId: string, use: 'download' | 'reference') {
  const pub = await db.assetCatalogPublication.findFirst({ where: { id: publicationId, status: 'active' } })
  if (!pub || !visible(pub)) missing()
  const rights = data(pub.rights)
  if (rights.visible !== true || rights[use] !== true) denied()
  const origin = await db.assetCatalogEntry.findFirst({
    where: {
      id: pub.entryId,
      userId: pub.userId,
      workspaceId: pub.workspaceId,
      assetVersionId: pub.version,
      status: 'active',
    },
  })
  if (!origin || !capability(origin).original) denied()
  return { ...origin, title: data(pub.snapshot).title, publicationId }
}
export async function read(ctx: CatalogContext, id: string, value: unknown) {
  identifier(fields(value, []).requestId)
  const grant = await ctx.db.$transaction(async (tx) => {
    const row = await authorized(tx, ctx.actor.userId, id, 'download')
    if (typeof row.publicationId === 'string') await lockPublication(tx, row.publicationId)
    return issuePersonalReadGrant(
      ctx.platform,
      { ownerNamespace: identifier(row.ownerNamespace), actorId: identifier(row.userId) },
      identifier(row.assetVersionId),
      'transfer',
    )
  })
  return { status: 201, body: { status: 'ok', grant: { url: grant.url, expiresAt: grant.expiresAt } } }
}
