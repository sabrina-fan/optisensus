import { personalView } from './public-access.js'
import { randomUUID } from 'node:crypto'
import { toVersionLinkRecord } from '../asset-records.js'
import {
  conflict,
  denied,
  digest,
  fields,
  identifier,
  missing,
  title,
  type CatalogContext,
  type Row,
} from './policy.js'
import { flush, releaseRow, reserve } from './holds.js'

function saveInput(value: unknown) {
  const body = fields(value, ['projectId', 'assetId', 'version', 'title', 'category'])
  return {
    requestId: identifier(body.requestId),
    projectId: identifier(body.projectId),
    assetId: identifier(body.assetId),
    version: identifier(body.version),
    title: title(body.title),
    category: body.category ? title(body.category) : null,
  }
}
async function provenance(ctx: CatalogContext, input: ReturnType<typeof saveInput>) {
  const { actor, db } = ctx
  const { workspaceId, ownerNamespace, userId, workbench } = actor
  const { projectId, assetId, version: platformVersionId } = input
  const where = { workspaceId, ownerNamespace, projectId, assetId, platformVersionId }
  const intent = await db.assetUploadIntent.findFirst({
    where: { ...where, workbench, createdByUserId: userId, status: 'registered' },
  })
  const receipt = intent
    ? null
    : await db.generationHistory.findFirst({
        where: {
          workspaceId,
          ownerNamespace,
          projectId,
          userId,
          state: 'succeeded',
          pendingReview: false,
          trashedAt: null,
          outputs: { array_contains: [{ assetId, versionId: platformVersionId }] },
        },
        select: { id: true },
      })
  if (!intent && !receipt) denied()
  return intent ? { uploadId: intent.id } : { receiptId: receipt?.id }
}
async function original(ctx: CatalogContext, input: ReturnType<typeof saveInput>) {
  const { workspaceId, ownerNamespace } = ctx.actor
  const { db } = ctx
  const { projectId, assetId, version: platformVersionId } = input
  const proof = await provenance(ctx, input)
  const asset = await db.asset.findFirst({
    where: { workspaceId, ownerNamespace, projectId, id: assetId, status: 'active' },
  })
  const row = await db.assetVersionLink.findFirst({
    where: {
      workspaceId,
      ownerNamespace,
      assetId,
      platformVersionId,
      platformUploadId: proof.uploadId ?? null,
    },
  })
  if (!asset || !row) missing()
  const link = toVersionLinkRecord(row)
  const kind = link.contentType.split('/')[0]
  if (!kind || !['audio', 'video', 'image'].includes(kind)) denied()
  return {
    kind,
    source: {
      projectId,
      assetId,
      ...proof,
      sha256: link.sha256,
      byteSize: link.byteSize,
      contentType: link.contentType,
    },
  }
}
function saved(row: Row, requestDigest: string) {
  if (row.status !== 'active' || row.requestDigest !== requestDigest) conflict()
  return { status: 201, body: { status: 'ok', entry: personalView(row) } }
}
export async function save(ctx: CatalogContext, value: unknown) {
  const input = saveInput(value)
  const { requestId, projectId, version: assetVersionId, title, category } = input
  await ctx.project(projectId)
  const { db, actor } = ctx
  const { userId, workspaceId, ownerNamespace, workbench } = actor
  const requestDigest = digest(ownerNamespace, input)
  const where = { userId, requestId }
  const prior = await db.assetCatalogEntry.findFirst({ where })
  if (prior) return saved(prior, requestDigest)
  const originalData = await original(ctx, input)
  const id = 'cat_' + randomUUID()
  const hold = await reserve(ctx, 'catalog:' + id, assetVersionId)
  try {
    const result = await db.$transaction(async (tx) => {
      const row = await tx.assetCatalogEntry.create({
        data: {
          id,
          ...where,
          workspaceId,
          ownerNamespace,
          workbench,
          requestDigest,
          title,
          category,
          assetVersionId,
          ...originalData,
          status: 'active',
          rights: {
            basis: 'uploadId' in originalData.source ? 'own-upload' : 'generation-receipt',
            reference: true,
            download: true,
            generation: false,
          },
        },
      })
      await hold.bind(tx)
      return row
    })
    return saved(result, requestDigest)
  } catch (error) {
    await hold.cancel()
    const concurrent = await db.assetCatalogEntry.findFirst({ where })
    if (concurrent) return saved(concurrent, requestDigest)
    throw error
  }
}
export async function remove(ctx: CatalogContext, id: string, value: unknown) {
  identifier(fields(value, []).requestId)
  const { db, actor } = ctx
  const where = { id, userId: actor.userId }
  const release = await db.$transaction(async (tx) => {
    const row = await tx.assetCatalogEntry.findFirst({ where })
    if (!row) missing()
    if (row.status === 'removed') return
    const change = await tx.assetCatalogEntry.updateMany({
      where: { ...where, status: 'active' },
      data: { status: 'removed' },
    })
    if (await tx.assetCatalogPublication.findFirst({ where: { entryId: id, status: 'active' } })) conflict()
    if (!change.count || !row.assetVersionId) return
    return releaseRow(
      tx,
      { ...actor, workspaceId: String(row.workspaceId), ownerNamespace: String(row.ownerNamespace) },
      'catalog:' + id,
      identifier(row.assetVersionId),
    )
  })
  if (release) await flush(ctx, release)
  return { status: 200, body: { status: 'ok', id } }
}
