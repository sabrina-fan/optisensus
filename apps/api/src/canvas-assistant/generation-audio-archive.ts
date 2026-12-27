import type { RegisterGeneratedArtifactInput, OutboxInput } from '../asset-store-types.js'
import type { PlatformAssetsGateway } from '../platform-assets-gateway.js'
import { randomUUID } from 'node:crypto'
import { assetLibraryHolderId, type AssetRecord, type VersionLinkRecord } from '../asset-records.js'
import type { SpeechSynthesisView } from '../mp-006-synthesis-views.js'
import type { GenerationArtifact } from './generation-types.js'
import type { MediaRequest } from './media-action.js'
import { deniedMedia } from './media-fields.js'

type Audio = NonNullable<SpeechSynthesisView['audio']>

export type AudioAsset = Pick<
  AssetRecord,
  'id' | 'workspaceId' | 'ownerNamespace' | 'projectId' | 'status' | 'category' | 'purpose'
>
export type AudioLink = Pick<
  VersionLinkRecord,
  'assetId' | 'workspaceId' | 'ownerNamespace' | 'platformVersionId' | 'sha256' | 'byteSize' | 'contentType'
>
type AudioStore = {
  assetById(id: string, workspace: string, owner: string): Promise<AudioAsset | null>
  versionLinkByPlatformId(id: string, workspace: string, owner: string): Promise<AudioLink | null>
  enqueueReleaseOutbox(row: OutboxInput): Promise<unknown>
  registerGeneratedArtifact(
    row: RegisterGeneratedArtifactInput,
  ): Promise<{ asset: AudioAsset; link: AudioLink }>
}
export type ArchiveServices = {
  assets: { store(): Promise<AudioStore> }
  gateway: { forAssets(): Pick<PlatformAssetsGateway, 'acquireHold' | 'releaseHold'> }
}
type ArchiveRequest = { scope: MediaRequest['scope']; services: ArchiveServices }

function matchesVersion(scope: ArchiveRequest['scope'], audio: Audio, link: AudioLink) {
  return (
    link.workspaceId === scope.workspaceId &&
    link.ownerNamespace === scope.ownerNamespace &&
    link.platformVersionId === audio.versionId &&
    link.sha256 === audio.sha256 &&
    link.byteSize === audio.byteSize &&
    link.contentType === audio.contentType
  )
}

function checkedArtifact(scope: ArchiveRequest['scope'], audio: Audio) {
  const { workspaceId, ownerNamespace, projectId } = scope
  const { versionId, sha256: digest, contentType: mediaType, byteSize } = audio
  const durationMs = Math.round(
    (1000 * audio.durationPts * audio.timeBaseNumerator) / audio.timeBaseDenominator,
  )
  if (!Number.isSafeInteger(durationMs) || durationMs < 1) deniedMedia()

  return (asset: AudioAsset | null, link: AudioLink) => {
    if (
      !asset ||
      asset.id !== link.assetId ||
      asset.projectId !== projectId ||
      asset.workspaceId !== workspaceId ||
      asset.ownerNamespace !== ownerNamespace ||
      asset.status !== 'active' ||
      asset.category !== 'audio' ||
      asset.purpose !== 'output' ||
      !matchesVersion(scope, audio, link)
    )
      deniedMedia()
    return { assetId: asset.id, versionId, digest, mediaType, byteSize, durationMs }
  }
}

export async function archiveAudio(req: ArchiveRequest, audio: Audio): Promise<GenerationArtifact> {
  const { workspaceId, ownerNamespace, projectId, userId } = req.scope
  const { versionId, sha256: digest, contentType: mediaType, byteSize } = audio

  const artifact = checkedArtifact(req.scope, audio)
  const store = await req.services.assets.store()
  const existing = await store.versionLinkByPlatformId(versionId, workspaceId, ownerNamespace)
  if (existing)
    return artifact(await store.assetById(existing.assetId, workspaceId, ownerNamespace), existing)

  const platform = req.services.gateway.forAssets()
  const caller = { ownerNamespace, actorId: userId }
  const assetId = `ast_${randomUUID()}`
  const holder = assetLibraryHolderId(assetId)
  async function releaseCandidate() {
    try {
      await platform.releaseHold(caller, versionId, holder)
    } catch {
      await store.enqueueReleaseOutbox({
        id: `obx_${randomUUID()}`,
        workspaceId,
        ownerNamespace,
        platformVersionId: versionId,
        holderId: holder,
      })
    }
  }
  try {
    await platform.acquireHold(caller, versionId, holder)
  } catch (error) {
    await releaseCandidate()
    throw error
  }
  let result
  try {
    result = await store.registerGeneratedArtifact({
      workspaceId,
      ownerNamespace,
      projectId,
      assetId,
      linkId: `alv_${randomUUID()}`,
      assetName: '合成音频',
      category: 'audio',
      purpose: 'output',
      platformVersionId: versionId,
      digest,
      byteSize,
      mediaType,
      fileName: `${assetId}.${audio.format}`,
    })
  } catch (error) {
    // 登记可能已经提交。只有确认本次候选未被采用才释放它。
    const link = await store.versionLinkByPlatformId(versionId, workspaceId, ownerNamespace)
    if (link?.assetId !== assetId) await releaseCandidate()
    if (!link) throw error
    return artifact(await store.assetById(link.assetId, workspaceId, ownerNamespace), link)
  }
  if (result.asset.id !== assetId) await releaseCandidate()
  return artifact(result.asset, result.link)
}
