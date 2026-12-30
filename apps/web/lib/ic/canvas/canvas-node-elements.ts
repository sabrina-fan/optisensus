import { asRecord } from '../../identity-client.ts'
import { referenceMode } from './canvas-node-shots.ts'
import { readVideoElements } from '../../video-generation-task-parse.ts'
import type { VideoAsset, VideoGenerationRequestBody } from '../../video-generation-types.ts'
export type ElementItem = NonNullable<VideoGenerationRequestBody['elements']>[number]
function words(raw: unknown) {
  return Array.isArray(raw)
    ? raw.filter((s: unknown): s is string => typeof s === 'string' && !!s.trim())
    : []
}
export function elementLimits(profile: unknown) {
  const config = asRecord(asRecord(profile)?.generation)
  const limits = asRecord(asRecord(config?.videoControls)?.elements)
  if (!limits) return
  return {
    roles: words(limits.roles),
    modes: words(limits.modes),
    mediaKinds: words(limits.mediaKinds),
    maxCount: Number(limits.maxCount),
    maxReferences: Number(config?.maxReferences),
    perItem: Number(limits.maxReferencesPerElement),
  }
}
export function elementRequest(
  meta: Record<string, unknown>,
  profile: unknown,
  refs: readonly { role: string }[],
) {
  if (meta.elements === undefined) return {}
  if (meta.shots !== undefined) throw Error('元素与分镜不能同时使用')
  const limits = elementLimits(profile)
  if (!limits?.modes.includes(referenceMode(refs))) throw Error('当前模型或参考模式不支持元素')
  const elements = readVideoElements(meta.elements)
  if (!elements) throw Error('元素名称、角色或素材版本缺失')
  checkLimits(elements, limits, refs.length)
  return { elements }
}
function checkLimits(
  elements: ElementItem[],
  limits: NonNullable<ReturnType<typeof elementLimits>>,
  ordinary: number,
) {
  if (elements.length > limits.maxCount) throw Error('元素数量超出模型上限')
  let total = ordinary
  for (const [i, item] of elements.entries()) {
    total += item.references.length
    const label = '第 ' + (i + 1) + ' 个元素'
    if (!limits.roles.includes(item.role)) throw Error(label + '角色不支持')
    if (item.references.length > limits.perItem || total > limits.maxReferences)
      throw Error(label + '超出参考总量')
  }
}
export function checkAssets(rows: ElementItem[], assets: VideoAsset[], profile: unknown) {
  const limits = elementLimits(profile)
  for (const [i, item] of rows.entries()) {
    const label = '第 ' + (i + 1) + ' 个元素'
    if (!item.name.trim() || !item.references.length) throw Error(label + '请填写名称并绑定素材')
    for (const ref of item.references) {
      const asset = assets.find(
        (a) => a.id === ref.assetId && a.versionId === ref.versionId && a.status === 'active',
      )
      if (!asset) throw Error(label + '素材已断开或未授权')
      if (!limits?.mediaKinds.some((k) => asset.contentType.startsWith(k + '/')))
        throw Error(label + '素材类别不支持')
    }
  }
}
