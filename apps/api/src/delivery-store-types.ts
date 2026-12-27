import type {
  DeliveryArchiveRecord,
  DeliveryArchiveItemInput,
  DeliveryGrantRecord,
  DeliveryItemRecord,
  DeliveryManifest,
  DeliveryScope,
} from './delivery/index.js'

export type DeliveryStore = {
  createArchive(input: {
    id: string
    scope: DeliveryScope
    archiveDate: string
    archiveKey?: string
    requestHash: string
    createdByUserId: string
    items: Array<DeliveryArchiveItemInput & { id: string }>
    now: Date
  }): Promise<{ archive: DeliveryArchiveRecord; items: DeliveryItemRecord[] }>
  archiveById(id: string, scope: DeliveryScope): Promise<DeliveryArchiveRecord | null>
  archiveByKey(archiveKey: string, scope: DeliveryScope): Promise<DeliveryArchiveRecord | null>
  coverItem(
    scope: DeliveryScope,
    maxBytes: number,
  ): Promise<{
    item: DeliveryItemRecord
    manifest: unknown
    manifestSha256: string
  } | null>
  listArchives(
    scope: DeliveryScope,
    archiveDate?: string,
  ): Promise<Array<{ archive: DeliveryArchiveRecord; items: DeliveryItemRecord[] }>>
  itemsFor(archiveId: string, scope: DeliveryScope): Promise<DeliveryItemRecord[]>
  itemById(archiveId: string, itemId: string, scope: DeliveryScope): Promise<DeliveryItemRecord | null>
  claimItem(item: DeliveryItemRecord): Promise<boolean>
  markItemUploaded(input: {
    item: DeliveryItemRecord
    platformVersionId: string
    now: Date
  }): Promise<DeliveryItemRecord>
  markItemFailed(input: {
    item: DeliveryItemRecord
    code: string
    platformVersionId?: string
    now: Date
  }): Promise<DeliveryItemRecord>
  markArchivePartial(archiveId: string, scope: DeliveryScope, now: Date): Promise<DeliveryArchiveRecord>
  completeArchive(input: {
    archiveId: string
    scope: DeliveryScope
    manifest: DeliveryManifest
    manifestSha256: string
    generatedAt: Date
    now: Date
  }): Promise<DeliveryArchiveRecord>
  createGrant(input: {
    id: string
    archive: DeliveryArchiveRecord
    item: DeliveryItemRecord
    platformVersionId: string
    expiresAt: Date
    createdByUserId: string
    renewedFromGrantId?: string
    now: Date
  }): Promise<DeliveryGrantRecord>
  grantById(
    archiveId: string,
    itemId: string,
    grantId: string,
    scope: DeliveryScope,
  ): Promise<DeliveryGrantRecord | null>
  disconnect(): Promise<void>
}
