import type { DirectorAsset } from './model.ts'

export const bodies = {
  standard: '男性素体',
  female: '女性素体',
  broad: '宽厚素体',
  muscular: '健壮素体',
  slim: '纤细素体',
  teen: '少年素体',
  child: '儿童素体',
  chibi: '二头身',
}
export type Body = keyof typeof bodies
export const poses = {
  stand: '站立',
  t: 'T 型',
  walk: '行走',
  run: '跑步',
  sit: '坐姿',
  squat: '蹲下',
  kneel: '单膝跪',
  both: '双膝跪',
  hips: '叉腰',
  lean: '倚靠',
  bow: '鞠躬',
  think: '思考',
  guard: '格斗',
  kick: '踢球',
  throw: '投掷',
  push: '推进',
  wave: '招手',
  reach: '伸手',
  cross: '抱臂',
  phone: '看手机',
}
export type Pose = keyof typeof poses
export const prefix = 'ue/1/'
export const defaultRig = prefix + 'standard/stand'
export type Spec = { body: Body; pose: Pose; changes: Record<string, number> }
const axes = {
  pitch: '俯仰',
  roll: '侧倾',
  yaw: '转向',
  spread: '外展',
  twist: '扭转',
  bend: '弯曲',
  offsetY: '升降',
}
const groups = {
  body: ['身体', 'pitch yaw roll offsetY'],
  torso: ['躯干', 'pitch yaw roll'],
  head: ['头部', 'pitch yaw roll'],
  Shoulder: ['肩', 'pitch spread twist'],
  Elbow: ['肘', 'bend'],
  Hand: ['手', 'pitch roll twist'],
  Hip: ['髋', 'pitch spread twist'],
  Knee: ['膝', 'bend'],
  Foot: ['脚', 'pitch roll twist'],
} as const
// v1 的关节序号用于回读已保存的工程，新增字段只能追加。
const slots = Object.entries(groups).flatMap(([group, [label, fields]]) => {
  const sides = /^[A-Z]/u.test(group) ? ['left', 'right'] : ['']
  return sides.flatMap((side) =>
    fields.split(' ').map((axis) => ({
      key: side + group + '.' + axis,
      label: (side === 'left' ? '左' : side ? '右' : '') + label + axes[axis as keyof typeof axes],
    })),
  )
})
const labels: Record<string, string> = {
  'body.pitch': '身体前倾',
  'body.yaw': '身体转身',
  'torso.pitch': '躯干前倾',
  'torso.yaw': '躯干扭转',
  'head.pitch': '头部点头',
  'head.roll': '头部歪头',
  'head.yaw': '头部转头',
  'leftShoulder.pitch': '左肩前举',
  'rightShoulder.pitch': '右肩前举',
  'leftHip.pitch': '左髋前抬',
  'rightHip.pitch': '右髋前抬',
}
export const controls = slots
  .filter((item) => !/(Hand|Foot|offsetY)/u.test(item.key))
  .map(({ key, label }) => ({ key, label: labels[key] ?? label }))
export function limit(body: Body) {
  return body === 'chibi' ? 58 : body === 'child' ? 72 : 90
}
function validChange(key: string, value: number) {
  const max = key === 'body.offsetY' ? 1 : 90
  if (!Number.isFinite(value) || Math.abs(value) > max || !slots.some((item) => item.key === key))
    throw new Error('无效关节参数')
}
function encode(spec: Spec) {
  const values = slots
    .map(({ key }) => spec.changes[key] ?? '')
    .join(',')
    .replace(/,+$/u, '')
  return prefix + spec.body + '/' + spec.pose + (values ? '/' + values : '')
}
export function readSpec(sourceRef = ''): Spec {
  const [scheme, version, body, pose, values = '', ...extra] = sourceRef.split('/')
  if (
    scheme !== 'ue' ||
    version !== '1' ||
    !body ||
    !Object.hasOwn(bodies, body) ||
    !pose ||
    !Object.hasOwn(poses, pose) ||
    extra.length
  )
    throw new Error('未知的 UE 人偶版本、体型或姿势')
  const changes: Record<string, number> = {}
  values.split(',').forEach((value, index) => {
    if (!value) return
    const key = slots[index]?.key ?? ''
    validChange(key, Number(value))
    changes[key] = Number(value)
  })
  return { body: body as Body, pose: pose as Pose, changes }
}
export function updateSpec(
  asset: DirectorAsset,
  patch: { body?: string; pose?: string; joint?: string; degrees?: number },
) {
  const current = readSpec(asset.sourceRef)
  const spec = readSpec(prefix + (patch.body ?? current.body) + '/' + (patch.pose ?? current.pose))
  if (!patch.pose) spec.changes = current.changes
  if (patch.joint !== undefined) {
    const v = patch.degrees ?? NaN
    validChange(patch.joint, v)
    spec.changes[patch.joint] = v
  }
  return { sourceRef: encode(spec), name: bodies[spec.body] + ' · ' + poses[spec.pose] }
}
