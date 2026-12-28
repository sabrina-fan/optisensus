import {
  cloneJson,
  type DirectorObject,
  type DirectorCamera,
  type DirectorProject,
  type Vec3,
} from './model.ts'
import { mutateProject } from './project.ts'
import { add3 } from './math.ts'

export type Item = DirectorObject | DirectorCamera
export type Operation =
  | 'lock'
  | 'unlock'
  | 'group'
  | 'ungroup'
  | 'hide'
  | 'show'
  | 'delete'
  | 'copy'
  | { name: string }
  | { move: Vec3 }
export function itemKey(item: Item) {
  return ('assetId' in item ? 'object:' : 'camera:') + item.id
}

export function sceneItems(project: DirectorProject): Item[] {
  return [...project.objects, ...project.cameras]
}

export function selectItems(project: DirectorProject, keys: string[], item: Item, mode: 'toggle' | 'group') {
  const key = itemKey(item)
  if (mode === 'toggle') return keys.includes(key) ? keys.filter((k) => k !== key) : [key, ...keys]
  if (!item.groupId) return [key]
  return [
    key,
    ...sceneItems(project)
      .filter((o) => o.groupId === item.groupId && itemKey(o) !== key)
      .map(itemKey),
  ]
}

function removeItems(project: DirectorProject, items: Item[]) {
  const keys = new Set(items.map(itemKey))
  project.objects = project.objects.filter((o) => !keys.has(itemKey(o)))
  project.cameras = project.cameras.filter((c) => !keys.has(itemKey(c)))
  const first = project.cameras[0]
  if (!first) throw new Error('请至少保留一个机位')
  const remaining = new Set(project.cameras.map((c) => c.id))
  if (!remaining.has(project.activeCameraId)) project.activeCameraId = first.id
  if (project.selectedCameraIds)
    project.selectedCameraIds = project.selectedCameraIds.filter((id) => remaining.has(id))
  const assets = new Set(project.objects.map((o) => o.assetId))
  const removed = new Set(items.flatMap((item) => ('assetId' in item ? [item.assetId] : [])))
  project.assets = project.assets.filter((a) => !removed.has(a.id) || assets.has(a.id))
}

function copyItems(project: DirectorProject, items: Item[]) {
  const groups = new Map<string, string>()
  const copies = items.map((item) => {
    const copy = cloneJson(item)
    copy.id = 'copy_' + crypto.randomUUID()
    copy.name = copy.name.slice(0, 196) + ' 副本'
    copy.transform.position[0] += 0.5
    if (copy.groupId) {
      const group = groups.get(copy.groupId) ?? crypto.randomUUID()
      groups.set(copy.groupId, group)
      copy.groupId = group
    }
    if ('assetId' in copy) project.objects.push(copy)
    else {
      project.cameras.push(copy)
      project.selectedCameraIds?.push(copy.id)
    }
    return copy
  })
  if (project.cameras.length > 32) throw new Error('最多保存 32 个机位')
  return copies.map(itemKey)
}

function translated(start: Vec3, move: Vec3) {
  const position = add3(start, move)
  if (!position.every(Number.isFinite)) throw new Error('移动距离无效')
  return position
}

function modify(item: Item, change: Operation, group: string) {
  if (change === 'lock') item.locked = true
  else if (change === 'unlock') delete item.locked
  else if (change === 'group') item.groupId = group
  else if (change === 'ungroup') delete item.groupId
  else if (change === 'show' || change === 'hide') {
    if ('assetId' in item) item.visible = change === 'show'
    else item.markerHidden = change === 'hide'
  } else if (typeof change === 'object' && 'move' in change) {
    item.transform.position = translated(item.transform.position, change.move)
  }
}

function renameItem(items: Item[], input: string) {
  const name = input.trim()
  if (items.length !== 1 || !name || name.length > 200) throw new Error('请选择一项并输入 1 至 200 字的名称')
  items[0]!.name = name
}

function applyItems(draft: DirectorProject, items: Item[], change: Operation) {
  if (!items.length) throw new Error('请先选择未锁定的对象')
  if (change === 'delete') {
    removeItems(draft, items)
    return []
  }
  if (change === 'copy') return copyItems(draft, items)
  if (typeof change === 'object' && 'name' in change) {
    renameItem(items, change.name)
    return
  }
  if (change === 'group' && items.length < 2) throw new Error('编组至少需要两项未锁定对象')
  const group = change === 'group' ? crypto.randomUUID() : ''
  for (const item of items) modify(item, change, group)
  return undefined
}

export function changeItems(project: DirectorProject, keys: string[], change: Operation) {
  let selection = keys
  const next = mutateProject(project, (draft) => {
    const items = sceneItems(draft).filter(
      (item) => keys.includes(itemKey(item)) && (!item.locked || change === 'unlock'),
    )
    selection = applyItems(draft, items, change) ?? keys
    const camera = draft.cameras.find((c) => itemKey(c) === selection[0])
    if (camera) draft.activeCameraId = camera.id
  })
  return { project: next, selection }
}
