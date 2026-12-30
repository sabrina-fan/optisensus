import { randomUUID } from 'node:crypto'
import type { BusinessModels } from '@optisensus/database'
import { assetLibraryHolderId, referenceHolderId } from '../asset-records.js'
import { insertAsset, insertReference, insertVersionLink } from '../asset-store-tx.js'
import { fetchPersonalVersionBytes, uploadPersonalBytes } from '../personal-assets/storage.js'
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
import { reserve } from './holds.js'

export function sourceFile(row: Row) {
  const source = row.source as Row
  const version = String(row.assetVersionId)
  if (
    !version ||
    typeof source.sha256 !== 'string' ||
    typeof source.contentType !== 'string' ||
    typeof source.byteSize !== 'number'
  )
    denied()
  const fileName = 'asset.' + source.contentType.split('/')[1]?.replace(/[^a-z0-9]/gu, '')
  return {
    assetVersionId: version,
    platformUploadId: null,
    sha256: source.sha256,
    contentType: source.contentType,
    byteSize: source.byteSize,
    fileName,
    width: null,
    height: null,
    durationMs: null,
    createdAt: '',
    updatedAt: '',
  }
}
export async function own(ctx: CatalogContext, id: string) {
  const row = await ctx.db.assetCatalogEntry.findFirst({
    where: { id, userId: ctx.actor.userId, status: 'active' },
  })
  if (!row) missing()
  if ((row.rights as Row).reference !== true) denied()
  return row
}
export async function lockEntry(tx: BusinessModels, row: Row) {
  const updated = await tx.assetCatalogEntry.updateMany({
    where: { id: row.id, userId: row.userId, status: 'active', assetVersionId: row.assetVersionId },
    data: { status: 'active' },
  })
  if (!updated.count) conflict()
}
function selectionInput(value: unknown) {
  const body = fields(value, ['projectId', 'purpose'])
  if (body.purpose !== 'reference') denied()
  return { projectId: identifier(body.projectId), requestId: identifier(body.requestId) }
}
function receipt(assetId: string, version: string) {
  return { status: 201, body: { status: 'ok', assetId, version } }
}
async function copy(ctx: CatalogContext, row: Row) {
  const file = sourceFile(row)
  const bytes = await fetchPersonalVersionBytes(
    ctx.platform,
    { ownerNamespace: String(row.ownerNamespace), actorId: String(row.userId) },
    file,
  )
  return uploadPersonalBytes(
    ctx.platform,
    { ownerNamespace: ctx.actor.ownerNamespace, actorId: ctx.actor.userId },
    { fileName: file.fileName, contentType: file.contentType, bytes },
  )
}
async function bindCopy(
  ctx: CatalogContext,
  row: Row,
  projectId: string,
  assetId: string,
  referenceId: string,
) {
  const upload = await copy(ctx, row)
  await ctx.project(projectId)
  const { ownerNamespace, workspaceId } = ctx.actor
  const platformVersionId = upload.assetVersionId
  const holderId = referenceHolderId(referenceId)
  const input = {
    workspaceId,
    ownerNamespace,
    assetId,
    referenceId,
    holderId,
    projectId,
    platformVersionId,
    linkId: 'alv_' + randomUUID(),
    uploadId: upload.platformUploadId,
    sha256: upload.sha256,
    byteSize: upload.byteSize,
    contentType: upload.contentType,
    fileName: upload.fileName,
    versionNumber: 1,
    name: String(row.title),
    category: String(row.kind),
    purpose: 'reference',
  }
  const holds: Awaited<ReturnType<typeof reserve>>[] = []
  try {
    for (const holder of [assetLibraryHolderId(assetId), holderId])
      holds.push(await reserve(ctx, holder, platformVersionId))
    await ctx.db.$transaction(async (tx) => {
      await lockEntry(tx, row)
      const now = new Date()
      await insertAsset(tx, input, now)
      await insertVersionLink(tx, input, now)
      await insertReference(tx, input, now)
      for (const hold of holds) await hold.bind(tx)
    })
    return receipt(assetId, platformVersionId)
  } catch (error) {
    for (const hold of holds) await hold.cancel()
    throw error
  }
}
export async function select(ctx: CatalogContext, id: string, value: unknown) {
  const { projectId, requestId } = selectionInput(value)
  await ctx.project(projectId)
  const { userId, workspaceId, ownerNamespace } = ctx.actor
  const row = await own(ctx, id)
  const referenceId = 'ref_' + digest(userId, requestId).slice(0, 32)
  const assetId = 'ast_' + digest(referenceId, ownerNamespace, projectId, id).slice(0, 32)
  const previous = await ctx.db.assetReference.findFirst({ where: { id: referenceId } })
  if (previous) {
    if (previous.assetId !== assetId || previous.workspaceId !== workspaceId || previous.state !== 'active')
      conflict()
    return receipt(assetId, String(previous.platformVersionId))
  }
  return bindCopy(ctx, row, projectId, assetId, referenceId)
}
