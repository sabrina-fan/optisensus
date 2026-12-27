import type { ConnectedBusinessClient } from '@optisensus/database'
import type {
  DeliveryArchiveRecord,
  DeliveryGrantRecord,
  DeliveryItemRecord,
  DeliveryScope,
} from './delivery/index.js'
import { archiveOf, grantOf, itemOf, scopeWhere, type Row } from './delivery-store-records.js'
import type { DeliveryStore } from './delivery-store-types.js'

export async function createArchive(
  deliveryClient: ConnectedBusinessClient,
  input: Parameters<DeliveryStore['createArchive']>[0],
): Promise<{ archive: DeliveryArchiveRecord; items: DeliveryItemRecord[] }> {
  return deliveryClient.$transaction(async (transaction) => {
    const archiveRow = await transaction.deliveryArchive.create({
      data: {
        id: input.id,
        ...scopeWhere(input.scope),
        archiveDate: input.archiveDate,
        archiveKey: input.archiveKey ?? null,
        requestHash: input.requestHash,
        status: 'archiving',
        createdByUserId: input.createdByUserId,
        manifestSha256: null,
        generatedAt: null,
        createdAt: input.now,
        updatedAt: input.now,
      },
    })
    const itemRows: Row[] = []
    for (const [position, item] of input.items.entries()) {
      itemRows.push(
        await transaction.deliveryItem.create({
          data: {
            id: item.id,
            archiveId: input.id,
            ...scopeWhere(input.scope),
            position,
            itemKey: item.itemKey,
            kind: item.kind,
            fileName: item.fileName,
            contentType: item.contentType,
            byteSize: BigInt(item.byteSize),
            sha256: item.sha256,
            content: item.content,
            status: 'pending',
            platformVersionId: item.platformVersionId ?? null,
            attempts: 0,
            lastErrorCode: null,
            createdAt: input.now,
            updatedAt: input.now,
          },
        }),
      )
    }
    return { archive: archiveOf(archiveRow), items: itemRows.map(itemOf) }
  })
}

export async function archiveRows(
  deliveryClient: ConnectedBusinessClient,
  archiveId: string,
  scope: DeliveryScope,
): Promise<Row | null> {
  return deliveryClient.deliveryArchive.findFirst({ where: { id: archiveId, ...scopeWhere(scope) } })
}

export async function listItems(
  deliveryClient: ConnectedBusinessClient,
  archiveId: string,
  scope: DeliveryScope,
): Promise<DeliveryItemRecord[]> {
  const rows = await deliveryClient.deliveryItem.findMany({
    where: { archiveId, ...scopeWhere(scope) },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  })
  return rows.map(itemOf)
}

export async function archiveByKey(
  deliveryClient: ConnectedBusinessClient,
  archiveKey: string,
  scope: DeliveryScope,
): Promise<DeliveryArchiveRecord | null> {
  const row = await deliveryClient.deliveryArchive.findFirst({
    where: { archiveKey, ...scopeWhere(scope) },
  })
  return row ? archiveOf(row) : null
}

// 两张表没有 Prisma 关联。先取有限的已上传图片元数据，再一次匹配最新完整归档。
export async function coverItem(client: ConnectedBusinessClient, scope: DeliveryScope, maxBytes: number) {
  const kinds = { ic: ['canvas', 'media'], cy: ['video'], jm: ['final'] }
  const rows = await client.deliveryItem.findMany({
    where: {
      ...scopeWhere(scope),
      status: 'uploaded',
      kind: { in: kinds[scope.workbench] },
      contentType: { in: ['image/png', 'image/jpeg', 'image/webp'] },
      platformVersionId: { not: null },
      byteSize: { gt: 0, lte: BigInt(maxBytes) },
    },
    omit: { content: true },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: 8,
  })
  if (!rows.length) return null
  const items = rows.map(itemOf)
  const archive = await client.deliveryArchive.findFirst({
    where: {
      ...scopeWhere(scope),
      status: 'complete',
      manifestSha256: { not: null },
      id: { in: items.map((item) => item.archiveId) },
    },
    select: { id: true, manifest: true, manifestSha256: true },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
  })
  if (!archive || typeof archive.manifestSha256 !== 'string') return null
  const item = items.find((entry) => entry.archiveId === archive.id)
  if (!item) return null
  return { item, manifest: archive.manifest, manifestSha256: archive.manifestSha256 }
}

export async function listArchives(
  deliveryClient: ConnectedBusinessClient,
  scope: DeliveryScope,
  archiveDate?: string,
): Promise<Array<{ archive: DeliveryArchiveRecord; items: DeliveryItemRecord[] }>> {
  const rows = await deliveryClient.deliveryArchive.findMany({
    where: { ...scopeWhere(scope), ...(archiveDate === undefined ? {} : { archiveDate }) },
    orderBy: [{ archiveDate: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
  })
  const result: Array<{ archive: DeliveryArchiveRecord; items: DeliveryItemRecord[] }> = []
  for (const row of rows) {
    const archive = archiveOf(row)
    result.push({ archive, items: await listItems(deliveryClient, archive.id, scope) })
  }
  return result
}

export async function itemById(
  deliveryClient: ConnectedBusinessClient,
  archiveId: string,
  itemId: string,
  scope: DeliveryScope,
): Promise<DeliveryItemRecord | null> {
  const row = await deliveryClient.deliveryItem.findFirst({
    where: { id: itemId, archiveId, ...scopeWhere(scope) },
  })
  return row ? itemOf(row) : null
}

export async function claimItem(
  deliveryClient: ConnectedBusinessClient,
  item: DeliveryItemRecord,
): Promise<boolean> {
  const claimed = await deliveryClient.deliveryItem.updateMany({
    where: {
      id: item.id,
      archiveId: item.archiveId,
      workspaceId: item.workspaceId,
      ownerNamespace: item.ownerNamespace,
      workbench: item.workbench,
      projectId: item.projectId,
      attempts: item.attempts,
      status: { in: ['pending', 'failed'] },
    },
    data: { attempts: item.attempts + 1, updatedAt: new Date() },
  })
  return claimed.count === 1
}

async function updateItem(
  deliveryClient: ConnectedBusinessClient,
  item: DeliveryItemRecord,
  data: Parameters<ConnectedBusinessClient['deliveryItem']['updateMany']>[0]['data'],
): Promise<DeliveryItemRecord> {
  const scope = {
    workspaceId: item.workspaceId,
    ownerNamespace: item.ownerNamespace,
    workbench: item.workbench,
    projectId: item.projectId,
  }
  await deliveryClient.deliveryItem.updateMany({
    where: { id: item.id, archiveId: item.archiveId, ...scopeWhere(scope) },
    data,
  })
  const updated = await itemById(deliveryClient, item.archiveId, item.id, scope)
  if (!updated) throw new Error('交付项更新后丢失')
  return updated
}

export async function markItemUploaded(
  deliveryClient: ConnectedBusinessClient,
  input: Parameters<DeliveryStore['markItemUploaded']>[0],
): Promise<DeliveryItemRecord> {
  const { item, platformVersionId, now } = input
  return updateItem(deliveryClient, item, {
    status: 'uploaded',
    platformVersionId,
    content: null,
    lastErrorCode: null,
    updatedAt: now,
  })
}

export async function markItemFailed(
  deliveryClient: ConnectedBusinessClient,
  input: Parameters<DeliveryStore['markItemFailed']>[0],
): Promise<DeliveryItemRecord> {
  const { item, code, platformVersionId, now } = input
  return updateItem(deliveryClient, item, {
    status: 'failed',
    lastErrorCode: code,
    ...(platformVersionId === undefined ? {} : { platformVersionId }),
    updatedAt: now,
  })
}

async function reloadArchive(
  deliveryClient: ConnectedBusinessClient,
  archiveId: string,
  scope: DeliveryScope,
): Promise<DeliveryArchiveRecord> {
  const row = await deliveryClient.deliveryArchive.findFirst({
    where: { id: archiveId, ...scopeWhere(scope) },
  })
  if (!row) throw new Error('交付归档更新后丢失')
  return archiveOf(row)
}

export async function markArchivePartial(
  deliveryClient: ConnectedBusinessClient,
  archiveId: string,
  scope: DeliveryScope,
  now: Date,
): Promise<DeliveryArchiveRecord> {
  await deliveryClient.deliveryArchive.updateMany({
    where: { id: archiveId, ...scopeWhere(scope), status: { not: 'complete' }, manifestSha256: null },
    data: { status: 'partial_failure', updatedAt: now },
  })
  return reloadArchive(deliveryClient, archiveId, scope)
}

export async function completeArchive(
  deliveryClient: ConnectedBusinessClient,
  input: Parameters<DeliveryStore['completeArchive']>[0],
): Promise<DeliveryArchiveRecord> {
  const { archiveId, scope, manifest, manifestSha256, generatedAt, now } = input
  await deliveryClient.deliveryArchive.updateMany({
    where: { id: archiveId, ...scopeWhere(scope), status: { not: 'complete' }, manifestSha256: null },
    data: { status: 'complete', manifest, manifestSha256, generatedAt, updatedAt: now },
  })
  return reloadArchive(deliveryClient, archiveId, scope)
}

export async function createGrant(
  deliveryClient: ConnectedBusinessClient,
  input: Parameters<DeliveryStore['createGrant']>[0],
): Promise<DeliveryGrantRecord> {
  const { archive, item } = input
  const row = await deliveryClient.deliveryDownloadGrant.create({
    data: {
      id: input.id,
      archiveId: archive.id,
      itemId: item.id,
      workspaceId: archive.workspaceId,
      ownerNamespace: archive.ownerNamespace,
      workbench: archive.workbench,
      projectId: archive.projectId,
      platformVersionId: input.platformVersionId,
      expiresAt: input.expiresAt,
      createdByUserId: input.createdByUserId,
      renewedFromGrantId: input.renewedFromGrantId ?? null,
      createdAt: input.now,
    },
  })
  return grantOf(row)
}

export async function grantById(
  deliveryClient: ConnectedBusinessClient,
  archiveId: string,
  itemId: string,
  grantId: string,
  scope: DeliveryScope,
): Promise<DeliveryGrantRecord | null> {
  const row = await deliveryClient.deliveryDownloadGrant.findFirst({
    where: { id: grantId, archiveId, itemId, ...scopeWhere(scope) },
  })
  return row ? grantOf(row) : null
}
