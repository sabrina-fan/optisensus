import { LIBRARY_LABELS, type GalleryLibrary } from '../../../lib/gallery-model.ts'
import type { BundleResource } from '../../../lib/bundles.ts'

const usable = new Set(['native', 'source', 'official', 'catalog'])
function knownLibrary(value: unknown): value is GalleryLibrary {
  return typeof value === 'string' && Object.hasOwn(LIBRARY_LABELS, value)
}
export function sourceLabel(value: unknown) {
  return knownLibrary(value) ? LIBRARY_LABELS[value] : '未知来源'
}
export function variants(p: BundleResource['payload']) {
  const labels = []
  if (typeof p.template === 'string' && p.template)
    labels.push(p.editable === true ? '旧版模板 · 可编辑排版' : '旧版模板')
  if (typeof p.implementation === 'string' && p.implementation) labels.push('旧版适配 · 仅资料')
  if (typeof p.effect === 'string' && p.effect) labels.push('旧版动效资料')
  return labels.join(' · ')
}
function allowed(p: BundleResource['payload']) {
  return (
    knownLibrary(p.library) &&
    p.referenceAllowed === true &&
    typeof p.previewSource === 'string' &&
    usable.has(p.previewSource)
  )
}
export function referencePreview(item: BundleResource) {
  const p = item.payload
  if (item.kind !== 'cy-style' || item.source !== 'cy' || item.visibility !== 'shared' || !allowed(p))
    return undefined
  const previews = item.media.filter((m) => m.key === 'preview')
  const preview = previews[0]
  return previews.length === 1 && preview?.contentType === 'video/mp4' && preview.bytes > 0
    ? preview
    : undefined
}
