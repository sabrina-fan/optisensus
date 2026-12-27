import { AccessError } from '../access-policy.ts'
import { JmError } from './errors.ts'
import { originalCallerOf } from './generation-reconcile-context.ts'
import type { JmGenerationRecord, JmGenerationReferenceRecord } from './generation-types.ts'
import { checkGenerationReady } from './model.ops.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { processPersonVideo, PORTRAIT_VERSION } from './reference-media-video.ts'
import { uploadGeneratedVersion } from './reference-platform.ts'
import { downloadVersionBytes } from './review-media.ts'
import { generationReferencesOf } from './generation-hydration.ts'
import type { JmTaskRecord } from './types.ts'

type PortraitInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  source: JmGenerationReferenceRecord
}

function invalid(): never {
  throw new JmError('JM_GENERATION_REFERENCE_INVALID', '带看人物参考版本已失效，请核对素材后重试')
}

async function libraryPerson({ deps, context, task, source }: PortraitInput) {
  const media = (await deps.store.taskMediaFor(task.id, context.scope)).find((item) => item.role === 'person')
  if (
    !media ||
    media.taskId !== task.id ||
    media.sourceLibraryId !== task.libraryId ||
    media.platformVersionId !== source.platformVersionId ||
    media.sha256 !== source.digest
  )
    invalid()
  return media
}

function cachedPortrait({ context, task, source }: PortraitInput) {
  for (const record of (task.generationState?.records ?? []).toReversed()) {
    if (
      record.origin?.actorId !== context.userId ||
      record.origin.ownerNamespace !== context.scope.ownerNamespace ||
      record.origin.projectId !== task.projectId
    )
      continue
    const cached = record.references.find(
      (r) =>
        r.label === 'person' &&
        r.sourceVersionId === source.platformVersionId &&
        r.cropVersion === PORTRAIT_VERSION &&
        !r.referenceId,
    )
    if (cached) return cached
  }
  return null
}

async function readCachedVersion(
  { deps, context, source }: PortraitInput,
  cached: JmGenerationReferenceRecord,
) {
  const caller = callerOf(context)
  let asset
  try {
    asset = await deps.platform.getVersion(caller, cached.platformVersionId)
  } catch (error) {
    // A denied read can also map to ASSET_VERSION_UNAVAILABLE. Never retry that as a miss.
    if (error instanceof AccessError && error.reason === 'platform_version_unavailable') return null
    throw error
  }
  if (asset.versionId !== cached.platformVersionId || asset.versionId === source.platformVersionId) invalid()
  if (['pending_delete', 'deleted', 'expired'].includes(asset.status)) return null
  if (asset.status !== 'ready' || asset.sha256 !== cached.digest || asset.contentType !== cached.mediaType)
    invalid()
  return cached
}

// Only the confirmed submission materializes a library portrait. The signed preview
// identifies the immutable library input. It must never create an upload or a hold.
async function preparePortrait(input: PortraitInput): Promise<JmGenerationReferenceRecord> {
  const { deps, context } = input
  const caller = callerOf(context)
  const media = await libraryPerson(input)
  const version = await deps.platform.getVersion(caller, media.platformVersionId)
  if (
    version.versionId !== media.platformVersionId ||
    version.status !== 'ready' ||
    version.sha256 !== media.sha256 ||
    version.byteSize !== media.byteSize ||
    version.contentType !== media.contentType
  )
    invalid()
  const cached = cachedPortrait(input)
  const valid = cached && (await readCachedVersion(input, cached))
  if (valid) return valid
  const bytes = await downloadVersionBytes(deps.platform, caller, media.platformVersionId, media)
  const portrait = await processPersonVideo({
    role: 'person',
    autoPortrait: true,
    bytes,
    fileName: media.fileName,
    crop: null,
    trim: null,
  })
  const uploaded = await uploadGeneratedVersion({
    platform: deps.platform,
    caller,
    bytes: portrait.bytes,
    fileName: portrait.fileName,
    contentType: portrait.contentType,
    retentionClass: 'result',
  })
  return {
    role: 'reference',
    label: 'person',
    platformVersionId: uploaded.versionId,
    digest: uploaded.sha256,
    mediaType: uploaded.contentType,
    sourceVersionId: media.platformVersionId,
    cropVersion: portrait.version,
  }
}

export function portraitHold(
  record: Pick<JmGenerationRecord, 'attemptId'> & {
    references?: JmGenerationReferenceRecord[] | null
  },
) {
  const portrait = generationReferencesOf(record).find(
    (r) => r.label === 'person' && !r.referenceId && r.sourceVersionId && r.cropVersion === PORTRAIT_VERSION,
  )
  if (!portrait) return null
  return {
    id: 'jmpr_' + record.attemptId,
    holderId: 'jm-portrait:' + record.attemptId,
    platformVersionId: portrait.platformVersionId,
  }
}

// Share only in-flight work. Durable reuse is limited to this task's generation history.
const preparing = new Map<string, Promise<JmGenerationReferenceRecord>>()

export async function prepareTourPortrait(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  references: JmGenerationReferenceRecord[],
) {
  if (task.kind !== 'tour') return
  const source = references.find((r) => r.label === 'person')
  if (!source) invalid()
  if (source.referenceId) return
  const key = JSON.stringify([
    deps.tenantId,
    context.scope.workspaceId,
    context.scope.ownerNamespace,
    context.scope.projectId,
    context.userId,
    task.id,
    task.version,
    source.platformVersionId,
    source.digest,
  ])
  let pending = preparing.get(key)
  if (!pending) {
    pending = preparePortrait({ deps, context, task, source }).finally(() => preparing.delete(key))
    preparing.set(key, pending)
  }
  references[references.indexOf(source)] = await pending
}

// The durable attempt owns the hold through pending and uncertain states. A later
// segment may reuse the same result but must never release a different order's hold.
export async function acquirePortraitHold(
  deps: JmOperationDeps,
  context: JmProjectContext,
  record: JmGenerationRecord,
  taskId: string,
) {
  const hold = portraitHold(record)
  if (!hold) return
  const portrait = record.references.find((r) => r.label === 'person')!
  const caller = originalCallerOf(record, context)
  await deps.platform.acquireHold(caller, hold.platformVersionId, hold.holderId)
  // Source transfer, face detection and asset upload can outlive a grant.
  const task = await deps.store.taskById(taskId, context.scope)
  if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
  const media = await deps.store.taskMediaFor(taskId, context.scope)
  await checkGenerationReady(deps, context, task, media)
  if (!media.some((item) => item.role === 'person' && item.platformVersionId === portrait.sourceVersionId))
    invalid()
}
