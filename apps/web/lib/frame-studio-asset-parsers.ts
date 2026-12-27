import { directGrant } from './upload-grant.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import type { StudioAsset, StudioAssetVersion, StudioUpload } from './frame-studio-api-types.ts'
import { missing, numberField, stringOf } from './frame-studio-api-primitives.ts'

type UploadedPart = StudioUpload['uploadedParts'][number]

function uploadedPartOf(entry: unknown): UploadedPart | undefined {
  const part = asRecord(entry)
  if (!part) return undefined
  const partNumber = numberField(part.partNumber)
  const byteSize = numberField(part.byteSize)
  const sha256 = stringOf(part.sha256)
  if (missing([partNumber, byteSize, sha256])) return undefined
  return { partNumber: partNumber!, byteSize: byteSize!, sha256: sha256! }
}

function uploadedPartsOf(value: unknown): readonly UploadedPart[] {
  if (!Array.isArray(value)) return []
  const parts: UploadedPart[] = []
  for (const entry of value) {
    const part = uploadedPartOf(entry)
    if (part !== undefined) parts.push(part)
  }
  return parts
}

function uploadFieldsOf(row: JsonRecord): Omit<StudioUpload, 'uploadedParts' | 'versionId'> | undefined {
  const uploadId = stringOf(row.uploadId)
  const status = stringOf(row.status)
  const fileName = stringOf(row.fileName)
  const contentType = stringOf(row.contentType)
  const byteSize = numberField(row.byteSize)
  const partSizeBytes = numberField(row.partSizeBytes)
  const partCount = numberField(row.partCount)
  const expiresAt = stringOf(row.expiresAt)
  if (missing([uploadId, status, fileName, contentType, byteSize, partSizeBytes, partCount, expiresAt])) {
    return undefined
  }
  return {
    uploadId: uploadId!,
    status: status!,
    fileName: fileName!,
    contentType: contentType!,
    byteSize: byteSize!,
    partSizeBytes: partSizeBytes!,
    partCount: partCount!,
    expiresAt: expiresAt!,
  }
}

function uploadTarget(value: unknown): Pick<StudioUpload, 'direct'> | undefined {
  if (value === undefined) return {}
  const grant = asRecord(value)
  if (typeof grant?.url !== 'string') return undefined
  const direct = { url: grant.url, method: grant.method, expiresAt: grant.expiresAt }
  return directGrant(direct) ? { direct } : undefined
}

export function parseStudioUpload(payload: unknown): StudioUpload | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  const upload = asRecord(row.upload)
  if (!upload) return undefined
  const fields = uploadFieldsOf(upload)
  if (!fields) return undefined
  const target = uploadTarget(upload.uploadGrant)
  if (!target) return undefined
  const versionId = stringOf(upload.versionId)
  return {
    ...fields,
    ...target,
    uploadedParts: uploadedPartsOf(upload.uploadedParts),
    ...(versionId === undefined ? {} : { versionId }),
  }
}

function parseAssetVersion(value: unknown): StudioAssetVersion | undefined {
  const row = asRecord(value)
  if (!row) return undefined
  const versionId = stringOf(row.versionId)
  const fileName = stringOf(row.fileName)
  const sha256 = stringOf(row.sha256)
  const byteSize = numberField(row.byteSize)
  const contentType = stringOf(row.contentType)
  const versionNumber = numberField(row.versionNumber)
  if (missing([versionId, fileName, sha256, byteSize, contentType, versionNumber])) return undefined
  return {
    versionId: versionId!,
    fileName: fileName!,
    sha256: sha256!,
    byteSize: byteSize!,
    contentType: contentType!,
    versionNumber: versionNumber!,
  }
}

function assetFieldsOf(row: JsonRecord): Omit<StudioAsset, 'currentVersion'> | undefined {
  const id = stringOf(row.id)
  const name = stringOf(row.name)
  const category = stringOf(row.category)
  const purpose = stringOf(row.purpose)
  const status = stringOf(row.status)
  const versionCount = numberField(row.versionCount)
  if (missing([id, name, category, purpose, status, versionCount])) return undefined
  return {
    id: id!,
    name: name!,
    category: category!,
    purpose: purpose!,
    status: status!,
    versionCount: versionCount!,
  }
}

function currentVersionOf(value: unknown): StudioAssetVersion | null | undefined {
  return value === null ? null : parseAssetVersion(value)
}

function assetOf(entry: unknown): StudioAsset | undefined {
  const asset = asRecord(entry)
  if (!asset) return undefined
  const fields = assetFieldsOf(asset)
  if (!fields) return undefined
  const currentVersion = currentVersionOf(asset.currentVersion)
  if (currentVersion === undefined) return undefined
  return { ...fields, currentVersion }
}

export function parseStudioAssets(payload: unknown): StudioAsset[] | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  if (!Array.isArray(row.assets)) return undefined
  const assets: StudioAsset[] = []
  for (const entry of row.assets) {
    const asset = assetOf(entry)
    if (asset === undefined) return undefined
    assets.push(asset)
  }
  return assets
}

export function parseCompletedUpload(
  payload: unknown,
): { asset: StudioAsset; version: StudioAssetVersion } | undefined {
  const row = asRecord(payload)
  if (row?.status !== 'ok') return undefined
  const assetRow = asRecord(row.asset)
  const version = parseAssetVersion(row.version)
  if (!assetRow || version === undefined) return undefined
  const fields = assetFieldsOf(assetRow)
  if (!fields) return undefined
  return {
    asset: {
      ...fields,
      versionCount: numberField(assetRow.versionCount) ?? 1,
      currentVersion: version,
    },
    version,
  }
}
