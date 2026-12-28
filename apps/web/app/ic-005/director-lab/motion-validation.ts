import { curves } from './model.ts'
function invalid(): never {
  throw new Error('保存的数据无效：导演台关键帧无效')
}
function record(v: unknown, n: number) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== n) invalid()
  return v as Record<string, unknown>
}
function inRange(x: unknown, max: number): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max
}
function checkValue(field: unknown, value: unknown, camera: boolean) {
  if (field === 'fov' && camera) {
    if (typeof value !== 'number' || !(value >= 10 && value <= 120)) invalid()
    return
  }
  if (field !== 'position' && field !== 'rotation' && (camera || field !== 'scale')) invalid()
  checkVector(value, field === 'scale')
}
function checkVector(value: unknown, positive: boolean) {
  if (!Array.isArray(value) || value.length !== 3) invalid()
  for (const n of value) if (typeof n !== 'number' || !Number.isFinite(n) || (positive && n <= 0)) invalid()
}

export function validateMotion(raw: unknown, objects: Set<string>, cameras: Set<string>) {
  const { frames, keys } = timeRange(raw)

  const seen = new Set<string>()
  for (const entry of keys) {
    const { target, frame, field, value, easing } = record(entry, 5)
    if (typeof target !== 'string' || typeof field !== 'string' || !inRange(frame, frames)) invalid()
    if (!curves.some((c) => c === easing)) invalid()
    const camera = checkTarget(target, objects, cameras)
    checkValue(field, value, camera)
    const id = target + ':' + field + ':' + frame
    if (seen.has(id)) invalid()
    seen.add(id)
  }
}

function checkTarget(target: string, objects: Set<string>, cameras: Set<string>) {
  const camera = target.startsWith('camera:')
  if (camera ? !cameras.has(target.slice(7)) : !target.startsWith('object:') || !objects.has(target.slice(7)))
    invalid()
  return camera
}

function timeRange(raw: unknown) {
  const { frames, keys } = record(raw, 2)
  if (!inRange(frames, 18000) || !frames || !Array.isArray(keys) || keys.length > 4096) invalid()
  return { frames, keys: keys as unknown[] }
}
