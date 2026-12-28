import { PersonalAssetError } from './errors.js'
import { validateModel } from './model.js'
import {
  newEntryId,
  newReceiptId,
  newVersionRecordId,
  entryHolder,
  type PersonalAssetOperations,
} from './common.js'
import type { PersonalAssetStore } from './store.js'
import { acquirePersonalHold, releasePersonalHoldQuietly, uploadPersonalBytes } from './storage.js'
import type { CreateEntryInput } from './policy.js'
import type { PersonalAssetEntryWrite, PersonalAssetScope, PersonalAssetUploadedFile } from './types.js'
import type { CreateEntriesResult } from './store.js'

type BaseFields = Pick<CreateEntryInput, 'title' | 'tags' | 'category' | 'source' | 'metadata'>

function baseWrite(entryId: string, input: CreateEntryInput): PersonalAssetEntryWrite {
  const base: BaseFields = input
  return {
    entryId,
    kind: input.kind,
    title: base.title,
    content: input.kind === 'text' ? input.content : null,
    tags: base.tags,
    category: base.category,
    source: base.source,
    metadata: base.metadata,
    file: null,
  }
}

export async function createTextEntry(
  store: PersonalAssetStore,
  scope: PersonalAssetScope,
  input: CreateEntryInput & { kind: 'text' },
  now: Date,
): Promise<CreateEntriesResult> {
  const entryId = newEntryId()
  return store.createEntries({
    scope,
    entries: [baseWrite(entryId, input)],
    now,
    receiptId: newReceiptId(),
  })
}

function mediaWrite(
  entryId: string,
  input: CreateEntryInput & { kind: 'image' | 'video' | 'audio' | 'model' },
  uploaded: PersonalAssetUploadedFile,
  versionRecordId: string,
): PersonalAssetEntryWrite {
  return {
    ...baseWrite(entryId, input),
    file: {
      versionRecordId,
      assetVersionId: uploaded.assetVersionId,
      platformUploadId: uploaded.platformUploadId,
      fileName: uploaded.fileName,
      contentType: uploaded.contentType,
      byteSize: uploaded.byteSize,
      sha256: uploaded.sha256,
      width: input.width,
      height: input.height,
      durationMs: input.durationMs,
    },
  }
}

async function savedModel({ store, scope }: PersonalAssetOperations, digest: unknown) {
  const current = await store.snapshot(scope)
  const existing = current.entries.find((e) => e.kind === 'model' && e.metadata?.digest === digest)
  if (existing && current.state) return { ...current, state: current.state, created: [existing] }
  return null
}

async function recoverModel(
  ops: PersonalAssetOperations,
  input: CreateEntryInput,
  error: unknown,
  recheck?: () => Promise<void>,
) {
  if (
    input.kind !== 'model' ||
    !(error instanceof PersonalAssetError) ||
    error.code !== 'PERSONAL_ASSET_CONFLICT'
  )
    throw error
  await recheck?.()
  const existing = await savedModel(ops, input.metadata?.digest)
  if (!existing) throw error
  return existing
}

export async function createMediaEntry(
  ops: PersonalAssetOperations,
  input: CreateEntryInput & { kind: 'image' | 'video' | 'audio' | 'model' },
  now: Date,
  recheck?: () => Promise<void>,
): Promise<CreateEntriesResult> {
  const { platform, caller, store, scope } = ops
  if (input.kind === 'model') {
    validateModel(input.bytes, input.contentType, input.metadata)
    const existing = await savedModel(ops, input.metadata?.digest)
    if (existing) return existing
  }
  const entryId = newEntryId()
  const uploaded = await uploadPersonalBytes(platform, caller, {
    fileName: input.fileName,
    contentType: input.contentType,
    bytes: input.bytes,
  })
  const holderId = entryHolder(entryId)
  await acquirePersonalHold(platform, caller, uploaded.assetVersionId, holderId)
  try {
    if (input.kind === 'model') await recheck?.()
    return await store.createEntries({
      scope,
      entries: [mediaWrite(entryId, input, uploaded, newVersionRecordId())],
      now,
      receiptId: newReceiptId(),
    })
  } catch (error) {
    await releasePersonalHoldQuietly(platform, caller, uploaded.assetVersionId, holderId)
    // A concurrent save may have committed after the initial lookup.
    return recoverModel(ops, input, error, recheck)
  }
}
