import { referencePreview } from '../../../../gallery/style-access.ts'
import { bundleClient, type BundleResource } from '../../../../../../lib/bundles.ts'
import { currentCyActor } from '../../../../../../lib/cy-attempt.ts'
import { referenceAssetKey, videoAssetOptions } from '../../../../../../lib/reference-proposal-model.ts'
import { fetchPreviewAssets } from '../../../../../../lib/preview-client.ts'
import { projectMedia, readMedia } from '../../../../../../lib/cy-assets.ts'

type Scope = { workspaceId: string; projectId: string; actor: string; assetsBase: string }
function slot(s: Scope) {
  return 'cy-gallery-reference:' + s.actor + ':' + s.assetsBase
}
export function forgetChoice(s: Scope, key: string) {
  try {
    const raw = readSlot(s)
    if (!key || !raw || (JSON.parse(raw) as { key?: unknown }).key !== key) return
    localStorage.removeItem(slot(s))
  } catch {
    return
  }
}
function previewOf(item: BundleResource) {
  const preview = referencePreview(item)
  if (!preview) throw new Error('该样片不可用作参考')
  return preview
}
async function assertActor(s: Scope) {
  if (!s.actor || (await currentCyActor()) !== s.actor) throw new Error('账号已切换，请刷新后重试')
}
async function assertLive(s: Scope, item: BundleResource) {
  const latest = await bundleClient(s.workspaceId, 'cy').detail(item.id)
  if (
    latest.version !== item.version ||
    latest.revision !== item.revision ||
    latest.key !== item.key ||
    previewOf(latest).sha256 !== previewOf(item).sha256
  )
    throw new Error('样片已变化，请重新选择')
  await assertActor(s)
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
async function copyOrReuse(s: Scope, item: BundleResource) {
  await assertActor(s)
  let current = await validate(s, item)
  if (!current) {
    const blob = await readMedia(s.workspaceId, item, 'preview')
    await assertLive(s, item)
    const uploaded = await projectMedia(s.workspaceId, s.projectId, item, blob, 'video')
    current = await validate(s, item, referenceAssetKey(uploaded))
  }
  if (!current) throw new Error('素材版本无法核对，请刷新后重试')
  await assertLive(s, item)
  return current
}
function readSlot(s: Scope) {
  try {
    return localStorage.getItem(slot(s))
  } catch {
    return null
  }
}
export async function applyChoice(s: Scope, item: BundleResource) {
  const previous = readSlot(s)
  const lock = 'cy-style:' + s.assetsBase + ':' + previewOf(item).sha256
  async function select() {
    const current = await copyOrReuse(s, item)
    const { id, version, key } = current
    const next = JSON.stringify({ id, version, key })
    const saved = readSlot(s)
    if (saved !== previous && saved !== next) throw new Error('其他窗口已更换参考片，请重新选择')
    try {
      localStorage.setItem(slot(s), next)
    } catch {
      return { ...current, temporary: true }
    }
    return { ...current, temporary: false }
  }
  return navigator.locks ? navigator.locks.request(lock, select) : select()
}
export async function recoverChoice(s: Scope) {
  const raw = readSlot(s)
  if (!raw) return null
  const { id, version, key } = JSON.parse(raw) as { id: string; version: number; key: string }
  const item = await bundleClient(s.workspaceId, 'cy').detail(id)
  if (item.version !== version || typeof key !== 'string' || !key) throw new Error()
  const choice = await validate(s, item, key)
  if (!choice) throw new Error()
  await assertLive(s, item)
  return readSlot(s) === raw ? choice : null
}
