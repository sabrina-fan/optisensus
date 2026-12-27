import { createHash } from 'node:crypto'
import type { EditorDeliveryPlatformService, PlatformActor } from './editor-delivery-platform.service.js'
import { accessFail } from './access-policy.js'
import { EditorDeliveryError } from './editor-delivery/errors.js'
import { decodableEditorMedia } from './editor-media-validation.js'
import { EditorError } from './editor/errors.js'
import type { EditorAssetRef, EditorSnapshot } from './editor/types.js'
import { MAX_LIBRARY_BYTES } from './library/categories.js'

function unavailable(): never {
  throw new EditorError('EDITOR_ASSET_VERSION_UNAVAILABLE', '素材版本不可读取，请重新核对。')
}

async function readMedia(
  platform: EditorDeliveryPlatformService,
  actor: PlatformActor,
  ref: EditorAssetRef,
  signal: AbortSignal | undefined,
) {
  if (ref.byteSize <= 0 || ref.byteSize > MAX_LIBRARY_BYTES) unavailable()
  const bytes = await platform
    .downloadBytes(platform.callerOf(actor), ref.versionId, 'EXPORT_ASSET_MISSING', ref.byteSize, {
      contentType: ref.contentType,
      signal,
    })
    .catch((error: unknown) => {
      if (!(error instanceof EditorDeliveryError)) throw error
      if (error.code === 'DELIVERY_PLATFORM_UNAVAILABLE')
        accessFail(
          'PLATFORM_UNAVAILABLE',
          '素材读取暂不可用，请稍后重试。',
          503,
          'editor_asset_read_unavailable',
        )
      return unavailable()
    })
  if (bytes.length !== ref.byteSize || createHash('sha256').update(bytes).digest('hex') !== ref.sha256)
    unavailable()
  return bytes
}

export async function verifyEditorMedia(
  platform: EditorDeliveryPlatformService,
  actor: PlatformActor,
  snapshot: EditorSnapshot,
  signal: AbortSignal | undefined,
) {
  const source = snapshot.source.asset
  const checked = new Map<string, EditorAssetRef>()
  for (const ref of [source, ...snapshot.replacements.map((row) => row.asset)]) {
    if (checked.has(ref.versionId)) continue
    signal?.throwIfAborted()
    const bytes = await readMedia(platform, actor, ref, signal)
    if (!(await decodableEditorMedia(ref.contentType, bytes))) {
      const code = ref === source ? 'EDITOR_SOURCE_UNSUPPORTED' : 'EDITOR_REPLACEMENT_ASSET_INVALID'
      throw new EditorError(code, '素材损坏或没有可解码的画面，请重新选择。')
    }
    checked.set(ref.versionId, ref)
  }
  return checked.values()
}
