import { bundleClient, type BundleResource } from '../../../../../../lib/bundles.ts'
import { currentCyActor } from '../../../../../../lib/cy-attempt.ts'
import { referenceAssetKey, videoAssetOptions } from '../../../../../../lib/reference-proposal-model.ts'
import { fetchPreviewAssets } from '../../../../../../lib/preview-client.ts'
import { projectMedia, readMedia } from '../../../../gallery/cy-assets.ts'

type Scope = { workspaceId: string; projectId: string; actor: string; assetsBase: string }
function slot(s: Scope) {
  return 'cy-gallery-reference:' + s.actor + ':' + s.assetsBase
}
export function forgetChoice(s: Scope) {
  try {
    localStorage.removeItem(slot(s))
  } catch {
    return
  }
}
function previewOf(item: BundleResource) {
  const preview = item.media.find((m) => m.key === 'preview' && m.contentType === 'video/mp4')
  if (
    !preview ||
    item.payload.referenceAllowed !== true ||
    item.kind !== 'cy-style' ||
    item.visibility !== 'shared' ||
    item.source !== 'cy'
  )
    throw new Error('该样片不可用作参考')
  return preview
}
async function validate(s: Scope, item: BundleResource, key?: string) {
  const preview = previewOf(item)
  const rows = await fetchPreviewAssets(s.assetsBase)
  const found = rows.find(
    ({ id, currentVersion: v }) =>
      v &&
      v.sha256 === preview.sha256 &&
      v.fileName === item.key + '-v' + item.version + '.mp4' &&
      (!key || key === id + ':' + v.versionId),
  )
  const assets = videoAssetOptions(rows)
  const asset = assets.find((a) => a.assetId === found?.id)
  if (!asset) return null
  return { assets, key: referenceAssetKey(asset), title: item.title, id: item.id, version: item.version }
}
export async function applyChoice(s: Scope, item: BundleResource) {
  if (!s.actor || (await currentCyActor()) !== s.actor) throw new Error('账号已切换，请刷新后重试')
  let current = await validate(s, item)
  if (!current) {
    const blob = await readMedia(s.workspaceId, item, 'preview')
    const uploaded = await projectMedia(s.workspaceId, s.projectId, item, blob, 'video')
    current = await validate(s, item, referenceAssetKey(uploaded))
  }
  if (!current) throw new Error('素材版本无法核对，请刷新后重试')
  const { id, version, key } = current
  try {
    localStorage.setItem(slot(s), JSON.stringify({ id, version, key }))
  } catch {
    return { ...current, temporary: true }
  }
  return { ...current, temporary: false }
}
export async function recoverChoice(s: Scope) {
  let raw
  try {
    raw = localStorage.getItem(slot(s))
  } catch {
    return null
  }
  if (!raw) return null
  const { id, version, key } = JSON.parse(raw) as { id: string; version: number; key: string }
  const item = await bundleClient(s.workspaceId, 'cy').detail(id)
  if (item.version !== version || typeof key !== 'string' || !key) throw new Error()
  const choice = await validate(s, item, key)
  if (!choice) throw new Error()
  return choice
}
