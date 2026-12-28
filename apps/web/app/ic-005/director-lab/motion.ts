import type { Curve, Field, Key, Timeline } from './model.ts'
import { syncCameraTargets } from './camera-target.ts'
import { cloneJson, type DirectorProject, type Vec3 } from './model.ts'
import { itemKey, type Item } from './object-actions.ts'
import { mutateProject } from './project.ts'

export const defaultTimeline: Timeline = { frames: 300, keys: [] }
export function channels(item: Item): Field[] {
  return ['position', 'rotation', 'fov' in item ? 'fov' : 'scale']
}
export function valueAt(item: Item, field: Field) {
  if (field === 'fov' && 'fov' in item) return item.fov
  if (field === 'scale' && 'assetId' in item) return item.transform.scale
  if (field === 'position' || field === 'rotation') return item.transform[field]
  throw new Error('对象无此轨道')
}
function assign(item: Item, field: Field, value: number | Vec3) {
  if (typeof value === 'number') {
    if ('fov' in item) item.fov = value
  } else if (field === 'scale' && 'assetId' in item) item.transform.scale = value
  else if (field === 'position' || field === 'rotation') item.transform[field] = value
}

function bezier(t: number, x1: number, x2: number) {
  const u = 1 - t
  return 3 * t * u * (x1 * u + x2 * t) + t * t * t
}
function ease(x: number, curve: Curve) {
  if (curve === 'linear' || x === 0 || x === 1) return x
  const x1 = curve === 'ease-out' ? 0 : 0.42
  const x2 = curve === 'ease-in' ? 1 : 0.58
  let low = 0,
    high = 1
  for (let i = 0; i < 22; i++) {
    const mid = (low + high) / 2
    if (bezier(mid, x1, x2) < x) low = mid
    else high = mid
  }
  return bezier((low + high) / 2, 0, 1)
}

function between(item: Item, keys: Key[], frame: number) {
  let time = 0
  let from = valueAt(item, keys[0]!.field)
  for (const key of keys) {
    const to = key.value
    if (key.frame > frame) {
      const t = ease((frame - time) / (key.frame - time), key.easing)
      if (typeof to === 'number' && typeof from === 'number') return from + (to - from) * t
      if (Array.isArray(to) && Array.isArray(from)) return from.map((n, i) => n + (to[i]! - n) * t) as Vec3
      throw new Error('关键帧值无效')
    }
    from = to
    time = key.frame
  }
  return from
}

function items(p: DirectorProject) {
  return new Map([...p.objects, ...p.cameras].map((item) => [itemKey(item), item]))
}
export function sampleMotion(base: DirectorProject, frame: number) {
  if (!base.timeline?.keys.length) return base
  if (!Number.isFinite(frame) || frame < 0 || frame > base.timeline.frames)
    throw new Error('取景时间超出范围')
  const tracks = new Map<string, Key[]>()
  for (const key of base.timeline.keys) {
    const name = key.target + ':' + key.field
    const list = tracks.get(name) ?? []
    list.push(key)
    tracks.set(name, list)
  }
  const result = { ...base, objects: cloneJson(base.objects), cameras: cloneJson(base.cameras) }
  const targets = items(result)
  for (const keys of tracks.values()) {
    const key = keys[0]!
    const item = targets.get(key.target)!
    assign(
      item,
      key.field,
      between(
        item,
        keys.sort((a, b) => a.frame - b.frame),
        frame,
      ),
    )
  }
  syncCameraTargets(result)
  return result
}

function put(t: Timeline, key: Key, replace: boolean) {
  if (key.frame < 0 || key.frame > t.frames || !Number.isInteger(key.frame)) throw new Error('时间超出范围')
  const i = t.keys.findIndex((k) => k.target === key.target && k.field === key.field && k.frame === key.frame)
  if (i !== -1) {
    if (!replace) throw new Error('此处已有关键帧')
    t.keys[i] = cloneJson(key)
  } else {
    if (t.keys.length >= 4096) throw new Error('关键帧数量已达上限')
    t.keys.push(cloneJson(key))
  }
}

export function editKey(
  base: DirectorProject,
  key: Key,
  action: 'set' | 'copy' | 'move' | 'delete',
  frame = key.frame,
) {
  const item = items(base).get(key.target)
  if (!item || item.locked) throw new Error('请选择未锁定的对象')
  return mutateProject(base, (p) => {
    const t = (p.timeline ??= cloneJson(defaultTimeline))
    if (action === 'delete' || action === 'move') {
      t.keys = t.keys.filter(
        (k) => !(k.target === key.target && k.field === key.field && k.frame === key.frame),
      )
    }
    if (action !== 'delete') put(t, { ...key, frame }, action === 'set')
  })
}

export function recordMotion(
  base: DirectorProject,
  prior: DirectorProject,
  changed: DirectorProject,
  frame: number,
  easing: Curve,
) {
  const old = items(prior)
  const initial = items(base)
  const result = cloneJson(changed)
  for (const [name, item] of items(result)) {
    const before = old.get(name)
    const origin = initial.get(name)
    if (!before || !origin) continue
    for (const field of channels(item)) {
      const value = valueAt(item, field)
      if (changedChannel(item, before, field)) {
        put(
          (result.timeline ??= cloneJson(defaultTimeline)),
          { target: name, field, frame, easing, value },
          true,
        )
      }
      assign(item, field, cloneJson(valueAt(origin, field)))
    }
  }
  syncCameraTargets(result)
  return result
}

function changedChannel(item: Item, prior: Item, field: Field) {
  if (item.locked) return false
  // 注视自动产生俯仰和偏航。仅手调滚转时记录旋转轨。
  if (field === 'rotation' && 'fov' in item && item.targetObjectId) {
    return item.transform.rotation[2] !== prior.transform.rotation[2]
  }
  return JSON.stringify(valueAt(item, field)) !== JSON.stringify(valueAt(prior, field))
}
