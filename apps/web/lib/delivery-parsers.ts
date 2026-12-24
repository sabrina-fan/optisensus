import type {
  DeliveryArchiveSummaryView,
  DeliveryArchiveView,
  DeliveryGrantView,
  DeliveryItemStatus,
  DeliveryItemView,
  DeliveryKind,
  DeliveryManifestItemView,
  DeliveryManifestView,
  DeliveryStatus,
  DeliveryWorkbenchKind,
} from './delivery-model.ts'

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function stringOf(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' ? value : undefined
}

function requiredStrings<K extends string>(
  record: Record<string, unknown>,
  keys: readonly K[],
): Record<K, string> | undefined {
  const result = {} as Record<K, string>
  for (const key of keys) {
    const value = stringOf(record, key)
    if (!value) return undefined
    result[key] = value
  }
  return result
}

function nullableStringOf(record: Record<string, unknown>, key: string): string | null | undefined {
  const value = record[key]
  return value === null ? null : typeof value === 'string' ? value : undefined
}

function numberOf(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function isWorkbenchKind(value: string): value is DeliveryWorkbenchKind {
  return value === 'ic' || value === 'cy' || value === 'jm'
}

function isDeliveryStatus(value: unknown): value is DeliveryStatus {
  return value === 'archiving' || value === 'partial_failure' || value === 'complete'
}

function isDeliveryItemStatus(value: unknown): value is DeliveryItemStatus {
  return value === 'pending' || value === 'uploaded' || value === 'failed'
}

function itemMetaOf(
  item: Record<string, unknown>,
): Pick<DeliveryItemView, 'versionId' | 'lastErrorCode' | 'byteSize' | 'attempts'> | undefined {
  const versionId = nullableStringOf(item, 'versionId')
  const lastErrorCode = nullableStringOf(item, 'lastErrorCode')
  const byteSize = numberOf(item, 'byteSize')
  const attempts = numberOf(item, 'attempts')
  if (versionId === undefined) return undefined
  if (lastErrorCode === undefined) return undefined
  if (byteSize === undefined) return undefined
  if (attempts === undefined) return undefined
  return { versionId, lastErrorCode, byteSize, attempts }
}

function parseItem(value: unknown): DeliveryItemView | undefined {
  const item = recordOf(value)
  if (!item) return undefined
  const core = requiredStrings(item, [
    'id',
    'itemKey',
    'kind',
    'kindLabel',
    'fileName',
    'contentType',
    'sha256',
    'updatedAt',
  ])
  if (!core) return undefined
  const status = item.status
  if (!isDeliveryItemStatus(status)) return undefined
  const meta = itemMetaOf(item)
  if (!meta) return undefined
  return {
    ...core,
    kind: core.kind as DeliveryKind,
    status,
    ...meta,
  }
}

function parseManifestItem(value: unknown): DeliveryManifestItemView | undefined {
  const item = recordOf(value)
  if (!item) return undefined
  const core = requiredStrings(item, ['itemKey', 'kind', 'fileName', 'contentType', 'sha256', 'versionId'])
  const byteSize = numberOf(item, 'byteSize')
  if (!core || byteSize === undefined) return undefined
  return { ...core, kind: core.kind as DeliveryKind, byteSize }
}

function parseManifestItems(value: unknown): DeliveryManifestItemView[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: DeliveryManifestItemView[] = []
  for (const raw of value) {
    const item = parseManifestItem(raw)
    if (!item) return undefined
    items.push(item)
  }
  return items
}

function parseManifest(value: unknown): DeliveryManifestView | undefined {
  const manifest = recordOf(value)
  if (!manifest) return undefined
  const core = requiredStrings(manifest, [
    'schema',
    'archiveId',
    'workbench',
    'projectId',
    'archiveDate',
    'generatedAt',
  ])
  if (!core || !isWorkbenchKind(core.workbench)) return undefined
  const totalByteSize = numberOf(manifest, 'totalByteSize')
  const items = parseManifestItems(manifest.items)
  if (totalByteSize === undefined || !items) return undefined
  return {
    ...core,
    workbench: core.workbench,
    totalByteSize,
    items,
  }
}

function archiveNullables(
  record: Record<string, unknown>,
): Pick<DeliveryArchiveSummaryView, 'archiveKey' | 'manifestSha256' | 'generatedAt'> | undefined {
  const archiveKey = nullableStringOf(record, 'archiveKey')
  const manifestSha256 = nullableStringOf(record, 'manifestSha256')
  const generatedAt = nullableStringOf(record, 'generatedAt')
  if (archiveKey === undefined) return undefined
  if (manifestSha256 === undefined) return undefined
  if (generatedAt === undefined) return undefined
  return { archiveKey, manifestSha256, generatedAt }
}

function parseArchiveFields(record: Record<string, unknown>): DeliveryArchiveSummaryView | undefined {
  const core = requiredStrings(record, [
    'id',
    'projectId',
    'workbench',
    'archiveDate',
    'createdAt',
    'updatedAt',
  ])
  if (!core || !isWorkbenchKind(core.workbench)) return undefined
  const status = record.status
  if (!isDeliveryStatus(status)) return undefined
  const nullable = archiveNullables(record)
  const itemCount = numberOf(record, 'itemCount')
  const uploadedCount = numberOf(record, 'uploadedCount')
  if (!nullable || itemCount === undefined || uploadedCount === undefined) return undefined
  return {
    ...core,
    workbench: core.workbench,
    status,
    ...nullable,
    itemCount,
    uploadedCount,
  }
}

export function parseArchiveView(payload: unknown): DeliveryArchiveView | undefined {
  const body = recordOf(payload)
  if (!body || body.status !== 'ok') return undefined
  const record = recordOf(body.archive)
  if (!record) return undefined
  const summary = parseArchiveFields(record)
  if (!summary) return undefined
  const manifestRaw = record.manifest
  let manifest: DeliveryManifestView | null = null
  if (manifestRaw !== null) {
    const parsedManifest = parseManifest(manifestRaw)
    if (!parsedManifest) return undefined
    manifest = parsedManifest
  }
  if (!Array.isArray(record.items)) return undefined
  const items: DeliveryItemView[] = []
  for (const raw of record.items) {
    const item = parseItem(raw)
    if (!item) return undefined
    items.push(item)
  }
  return { ...summary, manifest, items }
}

export function parseArchiveList(payload: unknown): DeliveryArchiveSummaryView[] | undefined {
  const body = recordOf(payload)
  if (!body || body.status !== 'ok' || !Array.isArray(body.archives)) return undefined
  const archives: DeliveryArchiveSummaryView[] = []
  for (const raw of body.archives) {
    const record = recordOf(raw)
    const summary = record ? parseArchiveFields(record) : undefined
    if (!summary) return undefined
    archives.push(summary)
  }
  return archives
}

export function parseGrantView(payload: unknown): DeliveryGrantView | undefined {
  const body = recordOf(payload)
  if (!body || body.status !== 'ok') return undefined
  const grant = recordOf(body.grant)
  if (!grant) return undefined
  const core = requiredStrings(grant, [
    'grantId',
    'archiveId',
    'itemId',
    'versionId',
    'url',
    'purpose',
    'expiresAt',
  ])
  if (!core || grant.method !== 'GET') return undefined
  const renewedFromGrantId = nullableStringOf(grant, 'renewedFromGrantId')
  if (renewedFromGrantId === undefined) return undefined
  return { ...core, method: 'GET', renewedFromGrantId }
}

export function parseRetryResult(
  payload: unknown,
): { archive: DeliveryArchiveView; retriedItemKeys: string[] } | undefined {
  const archive = parseArchiveView(payload)
  const body = recordOf(payload)
  if (!archive || !body || !Array.isArray(body.retriedItemKeys)) return undefined
  const keys = body.retriedItemKeys.filter((value): value is string => typeof value === 'string')
  if (keys.length !== body.retriedItemKeys.length) return undefined
  return { archive, retriedItemKeys: keys }
}

export function errorMessageOf(payload: unknown, fallback: string): string {
  const record = recordOf(payload)
  const message = record ? stringOf(record, 'message') : undefined
  return message && message.trim().length > 0 && message.length <= 200 ? message : fallback
}
