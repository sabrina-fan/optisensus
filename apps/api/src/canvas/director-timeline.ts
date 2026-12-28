import {
  assertKeys,
  failDocument,
  plainRecord,
  integerAtLeast,
  finiteNumber,
  stringValue,
} from './validate.ts'

type Target = { id: string }

function keyValue(raw: unknown, field: string) {
  if (field === 'fov') {
    const n = finiteNumber(raw, '机位视野', failDocument)
    if (n < 10 || n > 120) failDocument('关键帧机位视野超出范围')
    return n
  }
  if (!Array.isArray(raw) || raw.length !== 3) return failDocument('关键帧需要三维向量')
  return raw.map((item) => {
    const n = finiteNumber(item, '关键帧属性', failDocument)
    if (field === 'scale' && n <= 0) failDocument('关键帧缩放必须大于零')
    return n
  })
}

function readKey(raw: unknown, frames: number, targets: Set<string>) {
  const row = plainRecord(raw, '关键帧', failDocument)
  assertKeys(row, ['target', 'field', 'frame', 'easing', 'value'], [], '关键帧', failDocument)
  const target = stringValue(row.target, '关键帧对象', failDocument)
  const field = stringValue(row.field, '关键帧属性', failDocument)
  const frame = integerAtLeast(row.frame, '关键帧时间', failDocument, 0)
  const easing = stringValue(row.easing, '速度预设', failDocument)
  if (!targets.has(target) || frame > frames) failDocument('关键帧对象或时间无效')
  const allowed = ['position', 'rotation', target.startsWith('object:') ? 'scale' : 'fov']
  if (!allowed.includes(field)) failDocument('关键帧属性与对象不符')
  if (!['linear', 'ease-in', 'ease-out', 'ease-in-out'].includes(easing)) failDocument('无效的速度预设')
  return { target, field, frame, easing, value: keyValue(row.value, field) }
}

export function parseTimeline(raw: unknown, objects: Target[], cameras: Target[]) {
  const data = plainRecord(raw, '时间轴', failDocument)
  assertKeys(data, ['frames', 'keys'], [], '时间轴', failDocument)
  const frames = integerAtLeast(data.frames, '时长', failDocument, 1)
  if (frames > 18000 || !Array.isArray(data.keys) || data.keys.length > 4096)
    return failDocument('时间轴超出容量')
  const targets = new Set([...objects.map((o) => 'object:' + o.id), ...cameras.map((c) => 'camera:' + c.id)])
  const unique = new Set<string>()
  const keys = data.keys.map((rawKey) => {
    const key = readKey(rawKey, frames, targets)
    const name = key.target + ':' + key.field + ':' + key.frame
    if (unique.has(name)) failDocument('相同时间同一属性只能有一个关键帧')
    unique.add(name)
    return key
  })
  return { frames, keys }
}
