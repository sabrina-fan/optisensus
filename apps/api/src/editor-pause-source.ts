import { createHash } from 'node:crypto'
import type { AssetStore } from './asset-store.js'
import type { EditorDeliveryPlatformService } from './editor-delivery-platform.service.js'
import { EditorError } from './editor/errors.js'
import { EDITOR_PAUSE_MIN_DURATION_MS, EDITOR_PAUSE_NOISE_DB } from './editor/pause-types.js'
import type { EditorAssetRef, EditorScope, EditorPauseTrimEvidence } from './editor/types.js'
import { MAX_LIBRARY_BYTES } from './library/categories.js'
import { isRenderError } from './render/errors.js'
import { detectSilence } from './render/detect-silence.js'

function unavailable(): never {
  throw new EditorError('EDITOR_ASSET_VERSION_UNAVAILABLE', '无法核实原片版本，请检查素材与访问权限。')
}

async function requireAsset(assets: AssetStore, scope: EditorScope, source: EditorAssetRef) {
  const { workspaceId, ownerNamespace, projectId } = scope
  const asset = await assets.assetById(source.assetId, workspaceId, ownerNamespace)
  if (!asset || asset.status !== 'active') unavailable()
  if (asset.projectId !== projectId) {
    const ref = await assets.referenceFor(projectId, asset.id, workspaceId, ownerNamespace)
    if (ref?.state !== 'active' || ref.platformVersionId !== source.versionId) unavailable()
  }
}

async function requireAccess(assets: AssetStore, scope: EditorScope, source: EditorAssetRef) {
  await requireAsset(assets, scope, source)
  const link = await assets.versionLinkByPlatformId(source.versionId, scope.workspaceId, scope.ownerNamespace)
  if (
    link?.assetId !== source.assetId ||
    link.sha256 !== source.sha256 ||
    link.byteSize !== source.byteSize ||
    link.contentType !== source.contentType
  )
    unavailable()
}

async function readOriginal(
  media: EditorDeliveryPlatformService,
  actor: EditorScope & { userId: string },
  source: EditorAssetRef,
  signal?: AbortSignal,
) {
  const { byteSize, contentType, versionId } = source
  if (
    source.kind !== 'video' ||
    !Number.isSafeInteger(byteSize) ||
    byteSize <= 0 ||
    byteSize > MAX_LIBRARY_BYTES
  )
    unavailable()
  const bytes = await media
    .downloadBytes(media.callerOf(actor), versionId, 'EXPORT_ASSET_MISSING', byteSize, {
      contentType,
      signal,
    })
    .catch(unavailable)
  if (bytes.length !== byteSize || createHash('sha256').update(bytes).digest('hex') !== source.sha256)
    unavailable()
  return bytes
}

export async function analyzePauseSource(
  assets: AssetStore,
  media: EditorDeliveryPlatformService,
  actor: EditorScope & { userId: string },
  source: EditorAssetRef,
  signal?: AbortSignal,
): Promise<EditorPauseTrimEvidence> {
  await requireAccess(assets, actor, source)
  const bytes = await readOriginal(media, actor, source, signal)
  const settings = { noiseDb: EDITOR_PAUSE_NOISE_DB, minDurationMs: EDITOR_PAUSE_MIN_DURATION_MS }
  const { durationMs, intervals } = await detectSilence(bytes, settings).catch((error: unknown) => {
    if (isRenderError(error) && error.code === 'RENDER_AUDIO_INVALID')
      throw new EditorError('EDITOR_SOURCE_UNSUPPORTED', '原片没有可解码的音轨，无法检测停顿。')
    throw error
  })
  signal?.throwIfAborted()
  await requireAccess(assets, actor, source)
  return {
    engine: 'ffmpeg',
    schemaVersion: 'ffmpeg.silence.v1',
    timeBase: 'milliseconds',
    audio: { original: { durationMs } },
    silence: {
      ...settings,
      intervals,
      totalMs: intervals.reduce((sum, interval) => sum + (interval.endMs - interval.beginMs), 0),
    },
    review: { required: false, reasons: [] },
  }
}
