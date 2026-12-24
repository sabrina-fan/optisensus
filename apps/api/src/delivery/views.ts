import { parseManifest } from './manifest.ts'
import { DeliveryError } from './errors.ts'
import {
  DELIVERY_KIND_LABELS,
  type DeliveryArchiveRecord,
  type DeliveryArchiveSummaryView,
  type DeliveryArchiveView,
  type DeliveryItemRecord,
  type DeliveryItemView,
  type DeliveryManifest,
} from './types.ts'

function iso(value: Date): string {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new DeliveryError('DELIVERY_STATE_INCONSISTENT', '交付记录时间字段异常')
  }
  return value.toISOString()
}

function manifestOf(archive: DeliveryArchiveRecord): DeliveryManifest | null {
  if (archive.status !== 'complete') return null
  if (archive.manifest === null || archive.manifestSha256 === null || archive.generatedAt === null) {
    throw new DeliveryError('DELIVERY_STATE_INCONSISTENT', '交付归档状态异常')
  }
  return parseManifest(archive.manifest, archive.manifestSha256)
}

export function itemView(item: DeliveryItemRecord): DeliveryItemView {
  return {
    id: item.id,
    itemKey: item.itemKey,
    kind: item.kind,
    kindLabel:
      DELIVERY_KIND_LABELS[item.workbench][item.kind] ??
      DELIVERY_KIND_LABELS[item.workbench].canvas ??
      item.kind,
    fileName: item.fileName,
    contentType: item.contentType,
    byteSize: item.byteSize,
    sha256: item.sha256,
    status: item.status,
    versionId: item.platformVersionId,
    attempts: item.attempts,
    lastErrorCode: item.lastErrorCode,
    createdAt: iso(item.createdAt),
    updatedAt: iso(item.updatedAt),
  }
}

export function summaryView(
  archive: DeliveryArchiveRecord,
  items: readonly DeliveryItemRecord[],
): DeliveryArchiveSummaryView {
  return {
    id: archive.id,
    projectId: archive.projectId,
    workbench: archive.workbench,
    archiveDate: archive.archiveDate,
    archiveKey: archive.archiveKey,
    status: archive.status,
    manifestSha256: archive.manifestSha256,
    generatedAt: archive.generatedAt === null ? null : iso(archive.generatedAt),
    itemCount: items.length,
    uploadedCount: items.filter((item) => item.status === 'uploaded').length,
    createdAt: iso(archive.createdAt),
    updatedAt: iso(archive.updatedAt),
  }
}

export function archiveView(
  archive: DeliveryArchiveRecord,
  items: readonly DeliveryItemRecord[],
): DeliveryArchiveView {
  const ordered = [...items].sort((a, b) => a.position - b.position)
  return {
    ...summaryView(archive, ordered),
    manifest: manifestOf(archive),
    items: ordered.map(itemView),
  }
}
