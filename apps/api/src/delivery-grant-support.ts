import { isIdentifier } from './access-policy.js'
import type { DeliveryGrantRecord, DeliveryItemRecord } from './delivery/index.js'
import type { DeliveryManifestItem } from './delivery/types.js'

export type GrantResult = {
  record: DeliveryGrantRecord
  url: string
  method: string
}

export function manifestItemMatches(
  item: DeliveryItemRecord,
  manifestItem: DeliveryManifestItem | undefined,
): boolean {
  if (!manifestItem) return false
  return (
    manifestItem.kind === item.kind &&
    manifestItem.fileName === item.fileName &&
    manifestItem.contentType === item.contentType &&
    manifestItem.byteSize === item.byteSize &&
    manifestItem.sha256 === item.sha256 &&
    manifestItem.versionId === item.platformVersionId
  )
}

export function grantTargetItem(
  items: readonly DeliveryItemRecord[],
  itemId: string,
): DeliveryItemRecord | undefined {
  return isIdentifier(itemId) ? items.find((candidate) => candidate.id === itemId) : undefined
}

export function readGrantExpiry(
  grant: {
    versionId: string
    purpose: string
    method: string
    url: string
    expiresAt: string
  },
  versionId: string,
): Date | undefined {
  const expiresAt = new Date(grant.expiresAt)
  const valid =
    grant.versionId === versionId &&
    grant.purpose === 'transfer' &&
    grant.method === 'GET' &&
    grant.url.length > 0 &&
    !Number.isNaN(expiresAt.getTime())
  return valid ? expiresAt : undefined
}

export function grantView(grant: GrantResult) {
  return {
    grantId: grant.record.id,
    archiveId: grant.record.archiveId,
    itemId: grant.record.itemId,
    versionId: grant.record.platformVersionId,
    url: grant.url,
    method: grant.method,
    purpose: 'transfer' as const,
    expiresAt: grant.record.expiresAt.toISOString(),
    renewedFromGrantId: grant.record.renewedFromGrantId,
  }
}
