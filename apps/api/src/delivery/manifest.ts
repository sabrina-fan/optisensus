import { createHash } from 'node:crypto'
import { DeliveryError } from './errors.ts'
import type {
  DeliveryItemKind,
  DeliveryItemRecord,
  DeliveryManifest,
  DeliveryManifestItem,
  DeliveryWorkbench,
} from './types.ts'

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`
}

export function sha256Hex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

export function createManifest(input: {
  archiveId: string
  workbench: DeliveryWorkbench
  projectId: string
  archiveDate: string
  generatedAt: string
  items: readonly DeliveryItemRecord[]
}): { manifest: DeliveryManifest; manifestSha256: string } {
  const items: DeliveryManifestItem[] = [...input.items]
    .sort((a, b) => a.position - b.position)
    .map((item) => {
      if (item.platformVersionId === null) {
        throw new DeliveryError('DELIVERY_ARCHIVE_INCOMPLETE', '归档项尚未上传完成')
      }
      return {
        itemKey: item.itemKey,
        kind: item.kind,
        fileName: item.fileName,
        contentType: item.contentType,
        byteSize: item.byteSize,
        sha256: item.sha256,
        versionId: item.platformVersionId,
      }
    })
  const manifest: DeliveryManifest = {
    schema: 'optisensus.delivery-manifest.v1',
    archiveId: input.archiveId,
    workbench: input.workbench,
    projectId: input.projectId,
    archiveDate: input.archiveDate,
    generatedAt: input.generatedAt,
    totalByteSize: items.reduce((total, item) => total + item.byteSize, 0),
    items,
  }
  return { manifest, manifestSha256: sha256Hex(Buffer.from(canonicalJson(manifest), 'utf8')) }
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isManifestByteSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isManifestSha(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value)
}

function manifestItem(value: unknown): DeliveryManifestItem | undefined {
  const item = recordOf(value)
  if (!item) return undefined
  const { itemKey, kind, fileName, contentType, byteSize, sha256, versionId } = item
  if (
    !isNonEmptyText(itemKey) ||
    !isText(kind) ||
    !isText(fileName) ||
    !isText(contentType) ||
    !isManifestByteSize(byteSize) ||
    !isManifestSha(sha256) ||
    !isNonEmptyText(versionId)
  ) {
    return undefined
  }
  return {
    itemKey,
    kind: kind as DeliveryItemKind,
    fileName,
    contentType,
    byteSize,
    sha256,
    versionId,
  }
}

const MANIFEST_SCHEMA = 'optisensus.delivery-manifest.v1'

function isManifestWorkbench(value: unknown): value is DeliveryWorkbench {
  return value === 'ic' || value === 'cy' || value === 'jm'
}

type ManifestHeader = {
  archiveId: string
  workbench: DeliveryWorkbench
  projectId: string
  archiveDate: string
  generatedAt: string
  totalByteSize: number
  items: unknown[]
}

function manifestHeaderOf(body: Record<string, unknown>): ManifestHeader | undefined {
  const { archiveId, workbench, projectId, archiveDate, generatedAt, totalByteSize, items } = body
  if (
    !isNonEmptyText(archiveId) ||
    !isManifestWorkbench(workbench) ||
    !isNonEmptyText(projectId) ||
    !isNonEmptyText(archiveDate) ||
    !isNonEmptyText(generatedAt) ||
    typeof totalByteSize !== 'number' ||
    !Array.isArray(items)
  ) {
    return undefined
  }
  return { archiveId, workbench, projectId, archiveDate, generatedAt, totalByteSize, items }
}

export function parseManifest(value: unknown, expectedSha256: string): DeliveryManifest {
  const body = recordOf(value)
  if (!body || body.schema !== MANIFEST_SCHEMA) {
    throw new DeliveryError('DELIVERY_STATE_INCONSISTENT', '交付清单格式异常')
  }
  const header = manifestHeaderOf(body)
  if (!header) throw new DeliveryError('DELIVERY_STATE_INCONSISTENT', '交付清单格式异常')
  const parsedItems: DeliveryManifestItem[] = []
  for (const raw of header.items) {
    const item = manifestItem(raw)
    if (!item) throw new DeliveryError('DELIVERY_STATE_INCONSISTENT', '交付清单项格式异常')
    parsedItems.push(item)
  }
  const manifest: DeliveryManifest = {
    schema: MANIFEST_SCHEMA,
    archiveId: header.archiveId,
    workbench: header.workbench,
    projectId: header.projectId,
    archiveDate: header.archiveDate,
    generatedAt: header.generatedAt,
    totalByteSize: header.totalByteSize,
    items: parsedItems,
  }
  const digest = sha256Hex(Buffer.from(canonicalJson(manifest), 'utf8'))
  if (digest !== expectedSha256) {
    throw new DeliveryError('DELIVERY_STATE_INCONSISTENT', '交付清单摘要不一致')
  }
  return manifest
}
