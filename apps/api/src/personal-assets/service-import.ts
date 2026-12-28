import type { PlatformAssetsClient, PlatformCaller } from '../platform-assets.client.js'
import {
  entryHolder,
  newEntryId,
  newReceiptId,
  newVersionRecordId,
  type PersonalAssetOperations,
} from './common.js'
import { PersonalAssetError } from './errors.js'
import type { ParsedAssetPackage, ParsedPackageEntry } from './package.js'
import type { CreateEntriesResult } from './store.js'
import { acquirePersonalHold, releasePersonalHoldQuietly, uploadPersonalBytes } from './storage.js'
import { validateModel } from './model.js'
import type { PersonalAssetEntryWrite, PersonalAssetUploadedFile } from './types.js'

type ImportSlot = {
  entryId: string
  parsed: ParsedPackageEntry
}

type UploadTarget = {
  storageKey: string
  representative: ParsedPackageEntry
  bytes: Buffer
}

type AcquiredHold = { versionId: string; holderId: string }

type ImportedUpload = {
  uploaded: PersonalAssetUploadedFile
  versionRecordId: string
}

export type ImportOutcome = {
  created: CreateEntriesResult
  parsed: ParsedAssetPackage
}

function packageInvalid(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_PACKAGE_INVALID')
}

function mediaSignature(entry: ParsedPackageEntry): string {
  return JSON.stringify([entry.fileName, entry.contentType, entry.width, entry.height, entry.durationMs])
}

function uploadTargets(parsed: ParsedAssetPackage): UploadTarget[] {
  const targets = new Map<string, UploadTarget>()
  for (const entry of parsed.entries) {
    if (entry.kind === 'text' || entry.storageKey === null) continue
    if (entry.fileName === null || entry.contentType === null) packageInvalid()
    const bytes = parsed.fileBytes.get(entry.storageKey)
    if (!bytes) packageInvalid()
    if (entry.kind === 'model') validateModel(bytes, entry.contentType, entry.metadata)
    const existing = targets.get(entry.storageKey)
    if (existing) {
      if (mediaSignature(existing.representative) !== mediaSignature(entry)) packageInvalid()
      continue
    }
    targets.set(entry.storageKey, { storageKey: entry.storageKey, representative: entry, bytes })
  }
  return [...targets.values()]
}

async function uploadPackageFiles(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  parsed: ParsedAssetPackage,
): Promise<Map<string, ImportedUpload>> {
  const uploads = new Map<string, ImportedUpload>()
  for (const target of uploadTargets(parsed)) {
    const representative = target.representative
    const uploaded = await uploadPersonalBytes(platform, caller, {
      fileName: representative.fileName!,
      contentType: representative.contentType!,
      bytes: target.bytes,
    })
    uploads.set(target.storageKey, { uploaded, versionRecordId: newVersionRecordId() })
  }
  return uploads
}

async function releaseAcquired(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  acquired: AcquiredHold[],
): Promise<void> {
  for (const hold of acquired) {
    await releasePersonalHoldQuietly(platform, caller, hold.versionId, hold.holderId)
  }
}

async function acquireImportHolds(
  platform: PlatformAssetsClient,
  caller: PlatformCaller,
  slots: readonly ImportSlot[],
  uploads: ReadonlyMap<string, ImportedUpload>,
): Promise<AcquiredHold[]> {
  const acquired: AcquiredHold[] = []
  try {
    for (const slot of slots) {
      const storageKey = slot.parsed.storageKey
      if (storageKey === null || slot.parsed.kind === 'text') continue
      const upload = uploads.get(storageKey)
      if (!upload) packageInvalid()
      const holderId = entryHolder(slot.entryId)
      await acquirePersonalHold(platform, caller, upload.uploaded.assetVersionId, holderId)
      acquired.push({ versionId: upload.uploaded.assetVersionId, holderId })
    }
  } catch (error) {
    await releaseAcquired(platform, caller, acquired)
    throw error
  }
  return acquired
}

function entryWrite(slot: ImportSlot, uploads: ReadonlyMap<string, ImportedUpload>): PersonalAssetEntryWrite {
  const parsed = slot.parsed
  const base: PersonalAssetEntryWrite = {
    entryId: slot.entryId,
    kind: parsed.kind,
    title: parsed.title,
    content: parsed.content,
    tags: parsed.tags,
    category: parsed.category,
    source: parsed.source,
    metadata: parsed.metadata,
    file: null,
  }
  if (parsed.kind === 'text' || parsed.storageKey === null) return base
  const upload = uploads.get(parsed.storageKey)
  if (!upload) packageInvalid()
  return {
    ...base,
    file: {
      versionRecordId: upload.versionRecordId,
      assetVersionId: upload.uploaded.assetVersionId,
      platformUploadId: upload.uploaded.platformUploadId,
      fileName: parsed.fileName!,
      contentType: parsed.contentType!,
      byteSize: upload.uploaded.byteSize,
      sha256: upload.uploaded.sha256,
      width: parsed.width,
      height: parsed.height,
      durationMs: parsed.durationMs,
    },
  }
}

export async function importPersonalPackage(
  ops: PersonalAssetOperations,
  parsed: ParsedAssetPackage,
  now: Date,
): Promise<ImportOutcome> {
  const { platform, caller, store, scope } = ops
  const uploads = await uploadPackageFiles(platform, caller, parsed)
  const slots = parsed.entries.map((entry) => ({ entryId: newEntryId(), parsed: entry }))
  const acquired = await acquireImportHolds(platform, caller, slots, uploads)
  try {
    const created = await store.createEntries({
      scope,
      entries: slots.map((slot) => entryWrite(slot, uploads)),
      now,
      receiptId: newReceiptId(),
    })
    return { created, parsed }
  } catch (error) {
    await releaseAcquired(platform, caller, acquired)
    throw error
  }
}
