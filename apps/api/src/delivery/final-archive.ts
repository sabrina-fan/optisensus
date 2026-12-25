import { createHash } from 'node:crypto'
import type { DeliveryStore } from '../delivery-store-types.js'
import { canonicalJson, DeliveryError, type DeliveryArchiveRecord, type DeliveryScope } from './index.js'

export type DeliveryFinalArchiveItem = {
  itemKey: string
  kind: 'final'
  fileName: string
  contentType: string
  byteSize: number
  sha256: string
  versionId: string
}

export type DeliveryFinalArchiveRequest = {
  userId: string
  scope: DeliveryScope
  archiveKey: string
  archiveDate: string
  item: DeliveryFinalArchiveItem
}

export type DeliveryFinalArchiveResult = {
  archiveId: string
  itemId: string
  archiveKey: string
  archiveDate: string
  status: 'archiving' | 'partial_failure' | 'complete'
  manifestSha256: string | null
}

export type FinalArchiveIds = { archiveId: string; itemId: string }

export function finalArchiveRequestHash(input: DeliveryFinalArchiveRequest): string {
  return createHash('sha256')
    .update(
      canonicalJson({
        kind: 'jm-final-composition',
        archiveKey: input.archiveKey,
        archiveDate: input.archiveDate,
        item: input.item,
      }),
    )
    .digest('hex')
}

export async function existingFinalArchive(
  store: DeliveryStore,
  scope: DeliveryScope,
  input: DeliveryFinalArchiveRequest,
): Promise<DeliveryFinalArchiveResult | null> {
  const existing = await store.archiveByKey(input.archiveKey, scope)
  if (!existing) return null
  const items = await store.itemsFor(existing.id, scope)
  const item = items.find((entry) => entry.itemKey === input.item.itemKey)
  if (!item || item.platformVersionId !== input.item.versionId || item.sha256 !== input.item.sha256) {
    throw new DeliveryError('DELIVERY_ARCHIVE_CONFLICT', '归档请求与已有归档冲突')
  }
  return finalArchiveResult(existing, item.id, input.archiveKey)
}

export function finalArchiveCreateInput(
  input: DeliveryFinalArchiveRequest,
  userId: string,
  ids: FinalArchiveIds,
  requestHash: string,
  now: Date,
): Parameters<DeliveryStore['createArchive']>[0] {
  return {
    id: ids.archiveId,
    scope: input.scope,
    archiveDate: input.archiveDate,
    archiveKey: input.archiveKey,
    requestHash,
    createdByUserId: userId,
    items: [
      {
        id: ids.itemId,
        itemKey: input.item.itemKey,
        kind: input.item.kind,
        fileName: input.item.fileName,
        contentType: input.item.contentType,
        byteSize: input.item.byteSize,
        sha256: input.item.sha256,
        content: null,
        platformVersionId: input.item.versionId,
      },
    ],
    now,
  }
}

export function finalArchiveResult(
  archive: DeliveryArchiveRecord,
  itemId: string,
  fallbackKey: string,
): DeliveryFinalArchiveResult {
  return {
    archiveId: archive.id,
    itemId,
    archiveKey: archive.archiveKey ?? fallbackKey,
    archiveDate: archive.archiveDate,
    status: archive.status,
    manifestSha256: archive.manifestSha256,
  }
}
