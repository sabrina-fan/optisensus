import { updateSpec } from './ue-controls.ts'
import { cloneJson, type DirectorProject, type DirectorObject, type DirectorAsset } from './model.ts'

import { mutateProject, uniqueAssetId } from './project.ts'
export type ObjectEdit = {
  transform?: DirectorObject['transform']
  color?: string | null
  body?: string
  pose?: string
  joint?: string
  degrees?: number
}
export function editObject(previous: DirectorProject, id: string, patch: ObjectEdit): DirectorProject {
  return mutateProject(previous, (draft) => {
    const object = draft.objects.find((entry) => entry.id === id)
    if (!object) throw new Error('所选对象不存在')
    if (object.locked) throw new Error('请先解锁对象')
    if (patch.transform) {
      const { position, rotation, scale } = patch.transform
      if (![...position, ...rotation, ...scale].every(Number.isFinite) || scale.some((n) => n <= 0))
        throw new Error('对象变换或缩放无效')
      object.transform = cloneJson(patch.transform)
    }
    if (patch.color === null) delete object.color
    else if (patch.color !== undefined) {
      if (!/^#[0-9a-f]{6}$/iu.test(patch.color)) throw new Error('对象颜色无效')
      object.color = patch.color
    }
    if (![patch.pose, patch.body, patch.joint].some(Boolean)) return
    changePose(draft, object, patch)
  })
}
function changePose(draft: DirectorProject, object: DirectorObject, patch: ObjectEdit) {
  const asset = draft.assets.find((a) => a.id === object.assetId)
  if (asset?.kind !== 'character') throw new Error('仅内置角色支持摆姿')
  if (asset.source !== 'builtin') throw new Error('仅内置角色支持摆姿')
  const { name, sourceRef } = updateSpec(asset, patch)
  assignPose(draft, object, asset, name, sourceRef)
}
function assignPose(
  draft: DirectorProject,
  object: DirectorObject,
  asset: DirectorAsset,
  name: string,
  sourceRef: string,
) {
  const id = object.id

  // Keep the same asset for this actor, without changing any other actor sharing its previous pose.
  if (asset.source === 'builtin' && !draft.objects.some((o) => o.id !== id && o.assetId === asset.id)) {
    if (asset.sourceRef !== sourceRef) {
      asset.version += 1
      asset.name = name
      asset.sourceRef = sourceRef
    }
    return
  }
  if (draft.assets.length >= 128) throw new Error('角色素材数量已达上限')
  const assetId = uniqueAssetId(draft.assets, 'ue_actor')
  draft.assets.push({ ...asset, id: assetId, name, version: 1, sourceRef })
  object.assetId = assetId
}
