import { uploadMediaVersion } from '../imports-upload.ts'
import { callerOf, entryHolder } from '../personal-assets/common.ts'
import type { CreateEntryInput } from '../personal-assets/policy.ts'
import type { PersonalAssetStore } from '../personal-assets/store.ts'
import type {
  PersonalAssetEntryWrite,
  PersonalAssetScope,
  PersonalAssetRecord,
} from '../personal-assets/types.ts'
import type { AdapterContext } from './adapter-types.ts'
import { ownerNamespaceFor } from './types.ts'
import { deterministicId, digestJson } from './util.ts'

export type PersonalStore = Pick<PersonalAssetStore, 'entry' | 'createEntries'>

export function personalScope(context: AdapterContext): PersonalAssetScope {
  const { userId, workspaceId } = context.scope
  return { userId, workspaceId, ownerNamespace: ownerNamespaceFor(context.scope, 'ic'), workbench: 'ic' }
}

async function writeOf(
  context: AdapterContext,
  entryId: string,
  input: CreateEntryInput,
): Promise<PersonalAssetEntryWrite> {
  const { title, tags, metadata, source, category, kind } = input
  const common = { title, tags, metadata, source, category, kind, entryId }
  if (input.kind === 'text') return { ...common, content: input.content, file: null }
  const { fileName, bytes, sha256, contentType, width, height, durationMs } = input
  const caller = callerOf(personalScope(context))
  const { platform } = context.deps
  const media = await uploadMediaVersion(
    platform,
    caller,
    { name: fileName, mimeType: contentType, bytes: bytes.length, sha256, data: bytes },
    platform.uploadPart,
    { retentionClass: 'original' },
  )
  const versionRecordId = deterministicId(
    'pav',
    digestJson([personalScope(context), media.platformVersionId]),
    32,
  )
  const file = {
    versionRecordId,
    assetVersionId: media.platformVersionId,
    platformUploadId: media.uploadId,
    fileName,
    contentType,
    byteSize: bytes.length,
    sha256,
    width,
    height,
    durationMs,
  }
  await platform.acquireHold(caller, file.assetVersionId, entryHolder(entryId))
  return { ...common, content: null, file }
}

export async function persistPersonal(
  context: AdapterContext,
  store: PersonalStore,
  entryId: string,
  input: CreateEntryInput,
) {
  const scope = personalScope(context)
  const existing = await store.entry(scope, entryId)
  if (existing) return 'reused'
  const write = await writeOf(context, entryId, input)
  try {
    await store.createEntries({
      scope,
      entries: [write],
      now: context.now,
      receiptId: deterministicId('prc', digestJson([context.batchId, entryId]), 32),
    })
  } catch (error) {
    // 并发确认或提交后连接中断时，不能释放已经被实际记录使用的持有。
    const committed = await store.entry(scope, entryId)
    if (committed) return 'reused'
    if (write.file)
      await context.deps.platform.releaseHold(
        callerOf(scope),
        write.file.assetVersionId,
        entryHolder(entryId),
      )
    throw error
  }
  verifyReadback(await store.entry(scope, entryId), write)
  return 'created'
}

function verifyReadback(record: PersonalAssetRecord | null, write: PersonalAssetEntryWrite) {
  if (
    !record ||
    record.kind !== write.kind ||
    record.content !== write.content ||
    record.file?.sha256 !== write.file?.sha256 ||
    record.assetVersionId !== (write.file?.assetVersionId ?? null)
  )
    throw new Error('PERSONAL_READBACK_FAILED')
}
