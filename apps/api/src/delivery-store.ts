import { connectGeneratedClient } from '@optisensus/database'
import {
  archiveByKey as archiveByKeyOp,
  archiveRows,
  claimItem as claimItemOp,
  completeArchive as completeArchiveOp,
  coverItem,
  createArchive as createArchiveOp,
  createGrant as createGrantOp,
  grantById as grantByIdOp,
  itemById as itemByIdOp,
  listArchives as listArchivesOp,
  listItems as listItemsOp,
  markArchivePartial as markArchivePartialOp,
  markItemFailed as markItemFailedOp,
  markItemUploaded as markItemUploadedOp,
} from './delivery-store-ops.js'
import { archiveOf } from './delivery-store-records.js'
import type { DeliveryStore } from './delivery-store-types.js'

export type { DeliveryStore } from './delivery-store-types.js'

export async function connectDeliveryStore(deliveryUrl: string): Promise<DeliveryStore> {
  const deliveryClient = await connectGeneratedClient('business', deliveryUrl)
  return {
    createArchive: (input) => createArchiveOp(deliveryClient, input),
    async archiveById(id, scope) {
      const row = await archiveRows(deliveryClient, id, scope)
      return row ? archiveOf(row) : null
    },
    archiveByKey: (archiveKey, scope) => archiveByKeyOp(deliveryClient, archiveKey, scope),
    coverItem: (scope, maxBytes) => coverItem(deliveryClient, scope, maxBytes),
    listArchives: (scope, archiveDate) => listArchivesOp(deliveryClient, scope, archiveDate),
    itemsFor: (archiveId, scope) => listItemsOp(deliveryClient, archiveId, scope),
    itemById: (archiveId, itemId, scope) => itemByIdOp(deliveryClient, archiveId, itemId, scope),
    claimItem: (item) => claimItemOp(deliveryClient, item),
    markItemUploaded: (input) => markItemUploadedOp(deliveryClient, input),
    markItemFailed: (input) => markItemFailedOp(deliveryClient, input),
    markArchivePartial: (archiveId, scope, now) =>
      markArchivePartialOp(deliveryClient, archiveId, scope, now),
    completeArchive: (input) => completeArchiveOp(deliveryClient, input),
    createGrant: (input) => createGrantOp(deliveryClient, input),
    grantById: (archiveId, itemId, grantId, scope) =>
      grantByIdOp(deliveryClient, archiveId, itemId, grantId, scope),
    disconnect: () => deliveryClient.$disconnect(),
  }
}
