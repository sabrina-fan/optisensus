import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import {
  conflict,
  denied,
  digest,
  fields,
  identifier,
  invalid,
  missing,
  title,
  type Row,
  type CatalogContext,
} from './policy.js'

export function data(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}
export function capability(row: Row) {
  const rights = data(row.rights)
  const summary = rights.basis === 'reference-summary'
  const original = rights.basis === 'own-upload'
  return {
    summary,
    canPublish: !row.publicationId && (original || (summary && rights.publishSummary === true)),
    original,
  }
}
export function versionOf(row: Row) {
  return row.assetVersionId ?? data(row.source).version
}
export async function lockEntry(tx: BusinessModels, row: Row) {
  const updated = await tx.assetCatalogEntry.updateMany({
    where: { id: row.id, userId: row.userId, status: 'active', assetVersionId: row.assetVersionId },
    data: { status: 'active' },
  })
  if (!updated.count) conflict()
}
export async function lockPublication(tx: BusinessModels, id: string) {
  const updated = await tx.assetCatalogPublication.updateMany({
    where: { id, status: 'active' },
    data: { status: 'active' },
  })
  if (!updated.count) missing()
}
function publicText(value: unknown) {
  return safeContent(title(value))
}
function safeContent(text: unknown) {
  if (typeof text !== 'string' || !text.trim()) invalid()
  if (/(?:https?:|file:|[a-z]:[\\/]|\/Users\/|\/home\/|[?&](?:token|signature)=)/iu.test(text)) invalid()
  return text
}
function declaration(value: unknown) {
  const body = fields(value, ['version', 'title', 'description', 'declareRights', 'download'])
  if (body.declareRights !== true) denied()
  if (typeof body.download !== 'boolean') invalid()
  return {
    requestId: identifier(body.requestId),
    version: identifier(body.version),
    title: publicText(body.title),
    description: body.description === '' ? '' : publicText(body.description),
    download: body.download,
  }
}
function publication(row: Row, input: ReturnType<typeof declaration>) {
  const { canPublish, summary } = capability(row)
  if (!canPublish || (summary && input.download)) denied()
  if (input.version !== versionOf(row)) conflict()
  const source = data(row.source)
  const snapshot = {
    kind: row.kind,
    title: input.title,
    description: input.description,
    source: row.workbench,
    content: summary ? safeContent(source.summary) : null,
    contentType: summary ? null : source.contentType,
    sourceLabel: summary ? publicText(source.sourceLabel) : '本人上传',
  }
  const rights = {
    declared: true,
    visible: true,
    reference: !summary,
    download: input.download,
    generation: false,
    republish: false,
  }
  return {
    snapshot,
    rights,
    sourceDigest: digest(row.userId, row.workspaceId, row.id, input.version, source.sha256, snapshot),
  }
}
export function publishedView(row: Row, userId: string) {
  const snap = data(row.snapshot)
  const rights = data(row.rights)
  return {
    id: row.id,
    version: row.version,
    kind: snap.kind,
    title: snap.title,
    source: snap.source,
    description: snap.description,
    sourceLabel: snap.sourceLabel,
    content: snap.content,
    contentType: snap.contentType,
    category: null,
    tags: [],
    public: true,
    mine: row.userId === userId,
    rights: {
      reference: rights.reference === true,
      download: rights.download === true,
      generation: false,
      republish: false,
    },
  }
}
export async function publish(ctx: CatalogContext, id: string, value: unknown) {
  const input = declaration(value)
  const { userId } = ctx.actor
  const requestDigest = digest(id, input)
  const result = await ctx.db.$transaction(async (tx) => {
    const row = await tx.assetCatalogEntry.findFirst({ where: { id, userId, status: 'active' } })
    if (!row) missing()
    await lockEntry(tx, row)
    const record = publication(row, input)
    const prior = await tx.assetCatalogPublication.findFirst({
      where: { userId, requestId: input.requestId },
    })
    if (prior) {
      if (prior.status !== 'active' || prior.requestDigest !== requestDigest) conflict()
      return prior
    }
    const active = await tx.assetCatalogPublication.findFirst({
      where: { entryId: id, version: input.version, status: 'active' },
    })
    if (active) {
      if (active.sourceDigest !== record.sourceDigest || data(active.rights).download !== input.download)
        conflict()
      return active
    }
    return tx.assetCatalogPublication.create({
      data: {
        ...record,
        id: 'pub_' + randomUUID(),
        userId,
        entryId: id,
        workspaceId: row.workspaceId,
        requestId: input.requestId,
        requestDigest,
        version: input.version,
        status: 'active',
      },
    })
  })
  return { status: 201, body: { status: 'ok', entry: publishedView(result, userId) } }
}
export async function withdraw(ctx: CatalogContext, id: string, value: unknown) {
  identifier(fields(value, []).requestId)
  const where = { id, userId: ctx.actor.userId }
  if (!(await ctx.db.assetCatalogPublication.findFirst({ where }))) denied()
  await ctx.db.assetCatalogPublication.updateMany({
    where: { ...where, status: 'active' },
    data: { status: 'withdrawn', withdrawnAt: new Date() },
  })
  return { status: 200, body: { status: 'ok', id } }
}
