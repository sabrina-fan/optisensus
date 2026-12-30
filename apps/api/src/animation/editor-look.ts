import { createHash } from 'node:crypto'
import type { AssetStore } from '../asset-store.js'
import type { AnimationPlatformService } from '../animation-platform.service.js'
import { animationScopeOf, type AnimationHttpScope } from '../animation-http-support.js'
import { probeOriginal, withOriginal } from '../edit-approval-original-media.js'
import type { EditorDatabaseService } from '../editor-database.service.js'
import { layersOf } from '../editor/layers.js'
import { resolveAuthorizedSample } from '../mp-005-sample.js'
import type { LookAsset, AnimationLook } from '../render/card-look.js'
import { AnimationError } from './errors.js'
import type { AnimationOutputInput } from './policy.js'
import { animationImageType } from './values.js'

function unavailable(): never {
  throw new AnimationError('ANIMATION_ASSET_UNAVAILABLE', '工程素材版本不可用，请重新选择')
}
function binding({ assetId, versionId, sha256, byteSize }: LookAsset) {
  return { assetId, versionId, sha256, byteSize }
}
export async function authorizeLook(assets: AssetStore, scope: AnimationHttpScope, look: AnimationLook) {
  for (const item of look.illustrations ?? []) {
    const sample = await resolveAuthorizedSample(assets, scope, item.assetId, item.versionId).catch(
      unavailable,
    )
    if (sample.digest !== item.sha256 || sample.mediaType !== item.contentType) unavailable()
  }
  const source = look.original
  if (!source) return
  const sample = await resolveAuthorizedSample(assets, scope, source.assetId, source.versionId).catch(
    unavailable,
  )
  if (sample.digest !== source.sha256 || sample.mediaType !== 'video/mp4') unavailable()
}
export async function loadLookMedia(
  platform: AnimationPlatformService,
  scope: AnimationHttpScope,
  look: AnimationLook,
) {
  const bytes = new Map<string, Buffer>()
  const caller = platform.callerOf(scope)
  async function load(asset: LookAsset, limit: number) {
    if (asset.byteSize > limit) unavailable()
    const data = await platform.downloadInput(caller, asset.versionId, limit)
    if (data.length !== asset.byteSize || createHash('sha256').update(data).digest('hex') !== asset.sha256)
      unavailable()
    bytes.set(asset.sha256, data)
    return data
  }
  if (look.original) await load(look.original, 33554432)
  for (const item of look.illustrations ?? [])
    if (!item.hidden && !bytes.has(item.sha256)) await load(item, 8388608)
  return bytes
}

function editorIllustrations(current: { snapshot: import('../editor/types.js').EditorSnapshot }) {
  const layers = layersOf(current.snapshot)
  const illustrations = current.snapshot.replacements
    .filter((r) => r.asset.kind === 'image')
    .map((r) => {
      const { nodeId, instance, fromFrame, toFrame } = r
      const contentType = animationImageType(r.asset.contentType)
      if (
        !contentType ||
        !layers.some(
          (l) =>
            l.kind === 'image' &&
            l.nodeId === nodeId &&
            l.instance === instance &&
            fromFrame >= l.fromFrame &&
            toFrame <= l.toFrame,
        )
      )
        unavailable()
      return { ...binding(r.asset), nodeId, instance, fromFrame, toFrame, contentType }
    })
  return illustrations
}

async function verifyOriginal(
  platform: AnimationPlatformService,
  scope: AnimationHttpScope,
  look: AnimationLook,
  source: import('../editor/types.js').EditorSnapshot['source'],
  output: AnimationOutputInput,
) {
  const media = await loadLookMedia(platform, scope, look)
  const bytes = media.get(source.asset.sha256)
  if (!bytes) unavailable()
  const timeline = await withOriginal(bytes, probeOriginal).catch(() => {
    throw new AnimationError('ANIMATION_TIMELINE_INVALID', '无法核实原片时间码和原声音轨')
  })
  if (
    timeline.frames !== output.frames ||
    timeline.fps !== output.fps ||
    timeline.width !== source.width ||
    timeline.height !== source.height
  )
    unavailable()
}

export async function editorLook(
  {
    editor,
    assets,
    platform,
  }: { editor: EditorDatabaseService; assets: AssetStore; platform: AnimationPlatformService },
  scope: AnimationHttpScope,
  editorRevision: number,
  output: AnimationOutputInput,
) {
  const store = await editor.store()
  const key = animationScopeOf(scope)
  const current = await store.findCurrent(key)
  if (!current || current.revision !== editorRevision) unavailable()
  const { source, audio, subtitles } = current.snapshot
  const { asset } = source
  if (!audio.preserved || audio.assetId !== asset.assetId || audio.versionId !== asset.versionId)
    unavailable()
  if (source.frameCount !== output.frames || source.fps !== output.fps)
    throw new AnimationError('ANIMATION_TIMELINE_INVALID', '原片与画面时间线不一致')
  const illustrations = editorIllustrations(current)
  const look: AnimationLook = {
    editorRevision,
    original: binding(asset),
    illustrations,
    subtitles: subtitles.map(({ text, fromFrame, toFrame }) => ({ text, fromFrame, toFrame })),
    motions: [{ fromFrame: 0, toFrame: output.frames }],
  }
  await authorizeLook(assets, scope, look)
  await verifyOriginal(platform, scope, look, source, output)
  if ((await store.findCurrent(key))?.revision !== editorRevision) unavailable()
  await authorizeLook(assets, scope, look)
  return look
}
