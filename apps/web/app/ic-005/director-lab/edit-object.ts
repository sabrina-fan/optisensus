import { isBody, isPose, bodies, poses, mannequinSpec } from './mannequin.ts'
import { cloneJson, type DirectorProject, type DirectorObject, type DirectorAsset } from './model.ts'
import { MANNEQUIN_FIXTURE } from './fixtures.ts'
import { mutateProject, ensureFixtureAsset, uniqueAssetId } from './project.ts'
export type ObjectEdit = {
  transform?: DirectorObject['transform']
  color?: string | null
  body?: string
  pose?: string
}
export function editObject(previous: DirectorProject, id: string, patch: ObjectEdit): DirectorProject {
  return mutateProject(previous, (draft) => {
    const object = draft.objects.find((entry) => entry.id === id)
    if (!object) throw new Error('所选对象不存在')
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
    if (!patch.pose && !patch.body) return
    changePose(draft, object, patch)
  })
}
function poseData(asset: DirectorAsset, patch: ObjectEdit) {
  const spec = mannequinSpec(asset.sourceRef)
  const pose = patch.pose ?? spec?.pose ?? 'stand'
  const body = patch.body ?? spec?.body ?? 'standard'
  if (!isPose(pose) || !isBody(body)) throw new Error('角色体型或姿势无效')
  const sourceRef = 'mannequin/v1/' + body + '/' + pose
  const name = bodies[body].label + ' · ' + poses[pose]
  return { name, sourceRef }
}
function changePose(draft: DirectorProject, object: DirectorObject, patch: ObjectEdit) {
  const asset = draft.assets.find((a) => a.id === object.assetId)
  if (asset?.kind !== 'character') throw new Error('仅内置角色支持摆姿')
  if (patch.body === 'fixture' || patch.pose === 'fixture') {
    object.assetId = ensureFixtureAsset(draft, MANNEQUIN_FIXTURE).id
    return
  }
  const { name, sourceRef } = poseData(asset, patch)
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
  const spec = mannequinSpec(asset.sourceRef)
  // Keep the same asset for this actor, without changing any other actor sharing its previous pose.
  if (
    asset.source === 'builtin' &&
    spec &&
    !draft.objects.some((o) => o.id !== id && o.assetId === asset.id)
  ) {
    if (asset.sourceRef !== sourceRef) {
      asset.version += 1
      asset.name = name
      asset.sourceRef = sourceRef
    }
    return
  }
  if (draft.assets.length >= 128) throw new Error('角色素材数量已达上限')
  const assetId = uniqueAssetId(draft.assets, 'mannequin_pose')
  draft.assets.push({ id: assetId, kind: 'character', name, version: 1, source: 'builtin', sourceRef })
  object.assetId = assetId
}
