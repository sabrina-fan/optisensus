import type { AssetRecord, ReferenceRecord, VersionLinkRecord } from './asset-records.js'
import type { PlatformUpload } from './platform-assets.client.js'

export type AssetRoute = {
  workspaceId: string
  workbench: string
  projectId: string
  cookieHeader: string | undefined
}

export function normalizedContentType(value: string): string {
  return value.split(';', 1)[0]!.trim().toLowerCase()
}

export function versionView(link: VersionLinkRecord): Record<string, unknown> {
  return {
    versionId: link.platformVersionId,
    sha256: link.sha256,
    byteSize: link.byteSize,
    contentType: link.contentType,
    fileName: link.fileName,
    versionNumber: link.versionNumber,
    createdAt: link.createdAt,
  }
}

export function referenceView(ref: ReferenceRecord): Record<string, unknown> {
  return {
    id: ref.id,
    assetId: ref.assetId,
    projectId: ref.projectId,
    versionId: ref.platformVersionId,
    state: ref.state,
    publishable: ref.state === 'active',
    createdAt: ref.createdAt,
    updatedAt: ref.updatedAt,
  }
}

export function assetView(
  asset: AssetRecord,
  links: readonly VersionLinkRecord[],
  canWrite: boolean,
): Record<string, unknown> {
  const current = links.find((link) => link.id === asset.currentVersionLinkId) ?? null
  return {
    id: asset.id,
    projectId: asset.projectId ?? '',
    name: asset.name,
    category: asset.category,
    purpose: asset.purpose,
    status: asset.status,
    versionCount: links.length,
    canWrite,
    currentVersion: current === null ? null : versionView(current),
  }
}

export function uploadView(upload: PlatformUpload, includeGrant: boolean): Record<string, unknown> {
  return {
    uploadId: upload.uploadId,
    status: upload.status,
    fileName: upload.fileName,
    contentType: upload.contentType,
    byteSize: upload.byteSize,
    partSizeBytes: upload.partSizeBytes,
    partCount: upload.partCount,
    uploadedParts: upload.uploadedParts.map((part) => ({
      partNumber: part.partNumber,
      byteSize: part.byteSize,
      sha256: part.sha256,
    })),
    expiresAt: upload.expiresAt,
    graceUntil: upload.graceUntil,
    ...(upload.versionId === undefined ? {} : { versionId: upload.versionId }),
    ...(includeGrant && upload.uploadGrant
      ? {
          uploadGrant: {
            url: upload.uploadGrant.url,
            method: upload.uploadGrant.method,
            expiresAt: upload.uploadGrant.expiresAt,
          },
        }
      : {}),
  }
}
