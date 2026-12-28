import type { JmComposeInput } from './composition-policy.ts'
import { AccessError } from '../access-policy.ts'
import { assetLibraryHolderId } from '../asset-records.ts'
import type { PlatformCaller } from '../platform-assets.client.ts'
import { JmError } from './errors.ts'
import {
  registerCompositionAsset,
  releaseTrackedHolds,
  uploadCompositionOutput,
  type ArtifactTracker,
} from './final-composition-artifacts.ts'
import type { ComposedMedia } from './composition-media.ts'
import {
  callerOf,
  type JmFinalArchiveResult,
  type JmOperationDeps,
  type JmProjectContext,
} from './ops-shared.ts'
import type { JmFinalCompositionRecord } from './composition-types.ts'
import type { JmTaskRecord } from './types.ts'

export type PublishCompositionInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  authorization: JmComposeInput
  compositionId: string
  versionNumber: number
  media: ComposedMedia
  now: Date
}

type BoundArtifacts = {
  versionId: string
  holderId: string
  asset: { assetId: string; assetLinkId: string; assetName: string }
}

function outputNames(task: JmTaskRecord, versionNumber: number): { fileName: string; assetName: string } {
  const base = task.name.trim().slice(0, 80) || '未命名'
  return {
    fileName: `即梦成片-${task.id}-v${versionNumber}.mp4`,
    assetName: `即梦成片-${base}-v${versionNumber}`,
  }
}

async function bindUploadAndAsset(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  tracker: ArtifactTracker
  names: { fileName: string; assetName: string }
  media: ComposedMedia
  compositionId: string
}): Promise<{ versionId: string; holderId: string; asset: BoundArtifacts['asset'] }> {
  const caller: PlatformCaller = callerOf(input.context)
  const versionId = await uploadCompositionOutput(input.deps.platform, caller, {
    fileName: input.names.fileName,
    contentType: 'video/mp4',
    byteSize: input.media.bytes.length,
    sha256: input.media.sha256,
    bytes: input.media.bytes,
  })
  input.tracker.versionId = versionId
  const holderId = `jm-final:${input.compositionId}`
  await input.deps.platform.acquireHold(caller, versionId, holderId)
  input.tracker.holderIds.push(holderId)
  const assets = await input.deps.assets()
  const asset = await registerCompositionAsset({
    assets,
    platform: input.deps.platform,
    caller,
    scope: input.context.scope,
    assetName: input.names.assetName,
    platformVersionId: versionId,
    digest: input.media.sha256,
    byteSize: input.media.bytes.length,
    fileName: input.names.fileName,
  })
  input.tracker.holderIds.push(assetLibraryHolderId(asset.assetId))
  return { versionId, holderId, asset }
}

async function archiveBound(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  tracker: ArtifactTracker
  compositionId: string
  fileName: string
  byteSize: number
  sha256: string
  versionId: string
  archiveDate: string
}): Promise<JmFinalArchiveResult> {
  let archived: JmFinalArchiveResult
  try {
    archived = await input.deps.archiveFinal({
      userId: input.context.userId,
      scope: input.context.scope,
      archiveKey: `jm-final-${input.compositionId}`,
      archiveDate: input.archiveDate,
      item: {
        itemKey: 'final',
        kind: 'final',
        fileName: input.fileName,
        contentType: 'video/mp4',
        byteSize: input.byteSize,
        sha256: input.sha256,
        versionId: input.versionId,
      },
    })
  } catch (error) {
    if (error instanceof AccessError) throw error
    throw new JmError('JM_COMPOSITION_ARCHIVE_FAILED', '成片归档失败，请稍后重试')
  }
  input.tracker.holderIds.push(`delivery:${archived.archiveId}:${archived.itemId}`)
  if (
    archived.status !== 'complete' ||
    archived.manifestSha256 === null ||
    !/^[0-9a-f]{64}$/u.test(archived.manifestSha256)
  ) {
    throw new JmError('JM_COMPOSITION_ARCHIVE_FAILED', '成片归档未完成，请稍后重试')
  }
  return archived
}

async function persistedComposition(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  authorization: JmComposeInput
  compositionId: string
  versionNumber: number
  media: ComposedMedia
  now: Date
  fileName: string
  bound: BoundArtifacts
  archive: JmFinalArchiveResult
}): Promise<JmFinalCompositionRecord> {
  const output = input.media.output
  const { bound, archive } = input
  return input.deps.store.createFinalComposition({
    id: input.compositionId,
    taskId: input.task.id,
    scope: input.context.scope,
    expectedVersion: input.authorization.expectedVersion,
    versionNumber: input.versionNumber,
    sourceSegments: input.media.sources,
    fileName: input.fileName,
    contentType: 'video/mp4',
    byteSize: input.media.bytes.length,
    sha256: input.media.sha256,
    durationSeconds: output.durationSeconds,
    width: output.width,
    height: output.height,
    fps: output.fps,
    frameCount: output.frameCount,
    videoCodec: output.videoCodec,
    pixelFormat: output.pixelFormat,
    audioCodec: output.audioCodec,
    audioChannels: output.audioChannels,
    audioSampleRate: output.audioSampleRate,
    platformVersionId: bound.versionId,
    holderId: bound.holderId,
    assetId: bound.asset.assetId,
    assetLinkId: bound.asset.assetLinkId,
    assetName: bound.asset.assetName,
    archiveId: archive.archiveId,
    archiveItemId: archive.itemId,
    archiveKey: archive.archiveKey,
    archiveDate: archive.archiveDate,
    archiveManifestSha256: archive.manifestSha256!,
    licenseProvider: input.authorization.licenseAuthorized ? 'jimeng' : 'source_material',
    licenseAuthorized: input.authorization.licenseAuthorized,
    watermarkErase: false,
    createdByUserId: input.context.userId,
    now: input.now,
  })
}

export async function publishComposition(input: PublishCompositionInput): Promise<JmFinalCompositionRecord> {
  const caller = callerOf(input.context)
  const tracker: ArtifactTracker = { versionId: null, holderIds: [] }
  try {
    const names = outputNames(input.task, input.versionNumber)
    const bound = await bindUploadAndAsset({
      deps: input.deps,
      context: input.context,
      tracker,
      names,
      media: input.media,
      compositionId: input.compositionId,
    })
    const archive = await archiveBound({
      deps: input.deps,
      context: input.context,
      tracker,
      compositionId: input.compositionId,
      fileName: names.fileName,
      byteSize: input.media.bytes.length,
      sha256: input.media.sha256,
      versionId: bound.versionId,
      archiveDate: input.now.toISOString().slice(0, 10),
    })
    return await persistedComposition({
      deps: input.deps,
      context: input.context,
      task: input.task,
      authorization: input.authorization,
      compositionId: input.compositionId,
      versionNumber: input.versionNumber,
      media: input.media,
      now: input.now,
      fileName: names.fileName,
      bound,
      archive,
    })
  } catch (error) {
    await releaseTrackedHolds(input.deps, caller, tracker)
    throw error
  }
}
