import { isIdentifier, type AccessResult } from '../access-policy.js'
import type { DeliveryStore } from '../delivery-store-types.js'
import { archiveView, DeliveryError, type DeliveryArchiveRecord, type DeliveryScope } from './index.js'

export async function requireArchiveRecord(
  store: DeliveryStore,
  archiveId: string,
  scope: DeliveryScope,
): Promise<DeliveryArchiveRecord> {
  const archive = isIdentifier(archiveId) ? await store.archiveById(archiveId, scope) : null
  if (!archive) {
    throw new DeliveryError('DELIVERY_ARCHIVE_NOT_FOUND', '交付归档不存在')
  }
  return archive
}

export async function reusedArchiveResult(
  store: DeliveryStore,
  existing: DeliveryArchiveRecord,
  requestHash: string,
  scope: DeliveryScope,
): Promise<AccessResult> {
  if (existing.requestHash !== requestHash) {
    throw new DeliveryError('DELIVERY_ARCHIVE_CONFLICT', '归档请求与已有归档冲突')
  }
  const items = await store.itemsFor(existing.id, scope)
  return {
    status: 200,
    body: { status: 'ok', reused: true, archive: archiveView(existing, items) },
  }
}
