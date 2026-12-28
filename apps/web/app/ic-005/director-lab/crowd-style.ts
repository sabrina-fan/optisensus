import { UE_ACTOR } from './fixtures.ts'
import type { DirectorProject } from './model.ts'
import { itemKey } from './object-actions.ts'
import { ensureFixtureAsset, mutateProject } from './project.ts'
import { bodies, poses, prefix, readSpec, type Pose, type Body } from './ue-controls.ts'

export type Appearance = {
  body: Body
  pose: Pose
  height: number
  randomBody: boolean
  randomPose: boolean
  randomHeight: boolean
}
export const defaultLook: Appearance = {
  body: 'standard',
  pose: 'stand',
  height: 1,
  randomBody: false,
  randomPose: false,
  randomHeight: false,
}
export function validHeight(height: number) {
  return Number.isFinite(height) && height >= 0.5 && height <= 2
}

function actor(project: DirectorProject, body: Body, pose: Pose) {
  const path = prefix + body + '/' + pose
  readSpec(path)
  return ensureFixtureAsset(project, { ...UE_ACTOR, path, label: bodies[body] + ' · ' + poses[pose] })
}

// 每轮抽完所有选项再补齐，避免小阵列随机后仍全部相同。
function draw<T>(choices: T[]) {
  const pool: T[] = []
  return () => {
    if (!pool.length) pool.push(...choices)
    return pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!
  }
}
export function createSampler(style: Appearance) {
  if (!validHeight(style.height)) throw new Error('身高倍率须在 0.5 至 2 之间')
  const body = draw(Object.keys(bodies) as Body[])
  const pose = draw(Object.keys(poses) as Pose[])
  const variation = draw(Array.from({ length: 21 }, (_, i) => 90 + i))
  return (project: DirectorProject) => ({
    asset: actor(project, style.randomBody ? body() : style.body, style.randomPose ? pose() : style.pose),
    height: style.randomHeight ? Math.round(style.height * variation() * 100) / 10000 : style.height,
  })
}

export function selectedActors(project: DirectorProject, selection: string[]) {
  const ids = new Set(
    project.assets.filter((a) => a.source === 'builtin' && a.kind === 'character').map((a) => a.id),
  )
  const keys = new Set(selection)
  return project.objects.filter((o) => !o.locked && keys.has(itemKey(o)) && ids.has(o.assetId))
}

export type BatchEdit = { yaw: number } | { pose: Pose }
export function editCrowd(project: DirectorProject, selection: string[], edit: BatchEdit) {
  return mutateProject(project, (draft) => {
    const selected = selectedActors(draft, selection)
    if (!selected.length) throw new Error('请选择未锁定的人偶')
    if ('yaw' in edit) {
      if (!Number.isFinite(edit.yaw)) throw new Error('朝向无效')
      for (const o of selected) o.transform.rotation[1] = edit.yaw
      return
    }
    const sources = new Map(draft.assets.map((a) => [a.id, a.sourceRef]))
    const changed = new Set<string>()
    for (const o of selected) {
      changed.add(o.assetId)
      const { body } = readSpec(sources.get(o.assetId))
      o.assetId = actor(draft, body, edit.pose).id
    }
    const used = new Set(draft.objects.map((o) => o.assetId))
    draft.assets = draft.assets.filter((a) => !changed.has(a.id) || used.has(a.id))
  })
}
