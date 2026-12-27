import type { Mesh } from './geometry.ts'
import type { Vec3 } from './model.ts'
import { normalize3 } from './math.ts'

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
export const bodies = {
  standard: { label: '男性素体', size: 1, chest: 1, hips: 1, build: 1, head: 1 },
  female: { label: '女性素体', size: 0.94, chest: 0.88, hips: 1.09, build: 0.91, head: 1 },
  broad: { label: '宽厚素体', size: 1, chest: 1.28, hips: 1.22, build: 1.26, head: 1 },
  muscular: { label: '健壮素体', size: 1.03, chest: 1.24, hips: 1.04, build: 1.42, head: 1 },
  slim: { label: '纤细素体', size: 1, chest: 0.81, hips: 0.86, build: 0.76, head: 1 },
  teen: { label: '少年素体', size: 0.84, chest: 0.89, hips: 0.94, build: 0.91, head: 1.16 },
  child: { label: '儿童素体', size: 0.63, chest: 0.9, hips: 0.96, build: 1, head: 1.44 },
  chibi: { label: '二头身', size: 0.39, chest: 1.16, hips: 1.2, build: 1.28, head: 5.6 },
}
export type Body = keyof typeof bodies
export function isBody(value: string): value is Body {
  return Object.hasOwn(bodies, value)
}
export function isPose(value: string): value is Pose {
  return Object.hasOwn(poses, value)
}
export function mannequinSpec(sourceRef?: string) {
  const [scheme, version, body, pose, ...extra] = sourceRef?.split('/') ?? []
  if (
    scheme !== 'mannequin' ||
    version !== 'v1' ||
    !body ||
    !isBody(body) ||
    !pose ||
    !isPose(pose) ||
    extra.length
  )
    return undefined
  return { pose, body }
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

// Build tapered rings perpendicular to the two joint centres.
function segment(mesh: Mesh, a: Vec3, b: Vec3, rx: number, ...shape: [number?, number?]) {
  const [rz = rx, taper = 0] = shape
  const start = mesh.vertices.length
  const axis = normalize3([b[0] - a[0], b[1] - a[1], b[2] - a[2]])
  const u = normalize3(cross(axis, Math.abs(axis[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]))
  const v = cross(axis, u)
  const sides = 10
  for (let j = 0; j <= 6; j++) {
    const angle = (j * Math.PI) / 6
    const t = (1 - Math.cos(angle)) / 2
    const r = Math.sin(angle) * (1 + taper * (0.5 - t))
    for (let i = 0; i < sides; i++) {
      const turn = (2 * Math.PI * i) / sides
      const x = rx * r * Math.cos(turn),
        z = rz * r * Math.sin(turn)
      const point = (k: 0 | 1 | 2) => a[k] + (b[k] - a[k]) * t + x * u[k] + z * v[k]
      mesh.vertices.push([point(0), point(1), point(2)])
      if (j === 0) continue
      const p = start + (j - 1) * sides + i,
        q = start + (j - 1) * sides + ((i + 1) % sides)
      if (j > 1) mesh.triangles.push([p, q, p + sides])
      if (j < 6) mesh.triangles.push([q, q + sides, p + sides])
    }
  }
}
function limb(mesh: Mesh, a: Vec3, b: Vec3, r: number) {
  const along = (t: number): Vec3 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ]
  segment(mesh, along(-0.12), along(1.12), r, r, 0.42)
  segment(mesh, [a[0], a[1] - r * 0.8, a[2]], [a[0], a[1] + r * 0.8, a[2]], r * 0.83)
}
// Elbow and wrist targets in metres, mirrored for the far arm.
function armTargets(pose: Pose, s: number): [Vec3, Vec3] | undefined {
  switch (pose) {
    case 'hips':
      return [
        [s * 0.43, 1.19, 0.02],
        [s * 0.2, 1.04, 0.06],
      ]
    case 'lean':
      return s > 0
        ? [
            [0.51, 1.35, 0],
            [0.56, 1.58, 0.11],
          ]
        : undefined
    case 'think':
      return s > 0
        ? [
            [0.22, 1.22, 0.23],
            [0.065, 1.45, 0.19],
          ]
        : [
            [-0.22, 1.1, 0.12],
            [0.04, 1.17, 0.18],
          ]
    case 'guard':
      return [
        [s * 0.26, 1.17, 0.21],
        [s * 0.15, 1.4, 0.31 + s * 0.05],
      ]
    case 'kick':
      return [
        [s * 0.42, 1.22, -s * 0.15],
        [s * 0.55, 1.04, -s * 0.29],
      ]
    default:
      return gesture(pose, s)
  }
}
function gesture(pose: Pose, s: number): [Vec3, Vec3] | undefined {
  switch (pose) {
    case 'throw':
      return s > 0
        ? [
            [0.48, 1.5, -0.09],
            [0.45, 1.73, -0.24],
          ]
        : [
            [-0.34, 1.43, 0.28],
            [-0.31, 1.39, 0.56],
          ]
    case 'push':
      return [
        [s * 0.28, 1.31, 0.29],
        [s * 0.19, 1.35, 0.55],
      ]
    case 'wave':
      return s > 0
        ? [
            [0.48, 1.52, 0],
            [0.41, 1.77, 0.07],
          ]
        : undefined
    case 'reach':
      return s > 0
        ? [
            [0.29, 1.36, 0.3],
            [0.27, 1.32, 0.58],
          ]
        : undefined
    case 'cross':
      return [
        [s * 0.23, 1.18, 0.19],
        [-s * 0.04, 1.26 + s * 0.055, 0.22],
      ]
    case 'phone':
      return [
        [s * 0.22, 1.12, 0.132],
        [s * 0.047, 1.26, 0.31],
      ]
    default:
      return undefined
  }
}

export function mannequin({ body, pose }: { body: Body; pose: Pose }): Mesh {
  const mesh: Mesh = { vertices: [], triangles: [] }
  const shape = stance(body, pose)
  const { chest, hips, head, size, y, lean } = shape
  segment(mesh, [0, 0.78 + y, 0], [0, 1.08 + y, 0], 0.176 * hips, 0.119 * hips)
  segment(mesh, [0, 0.94 + y, 0], [0, 1.36 + y, lean * 0.7], 0.142 * hips, 0.11 * hips)
  segment(mesh, [0, 1.1 + y, 0], [0, 1.51 + y, lean], 0.213 * chest, 0.133 * chest, -0.45)
  segment(mesh, [0, 1.4 + y, lean], [0, 1.61 + y, lean], 0.07)
  segment(
    mesh,
    [0, 1.54 + y, lean + 0.035],
    [0, 1.54 + 0.26 * head + y, lean],
    0.093 * head,
    0.11 * head,
    -0.32,
  )
  for (const side of [-1, 1]) {
    addArm(mesh, shape, side)
    addLeg(mesh, shape, side)
  }
  for (const vertex of mesh.vertices) {
    if (pose === 'bow' && vertex[1] > 0.9) {
      const h = vertex[1] - 0.9
      const z = vertex[2]
      vertex[1] = 0.9 + 0.8 * h - 0.6 * z
      vertex[2] = 0.6 * h + 0.8 * z
    }
    if (pose === 'lean') vertex[0] += 0.21 * vertex[1]
    if (pose === 'phone' && vertex[1] > 1.53) vertex[2] += 0.48 * (vertex[1] - 1.53)
    vertex[0] *= size
    vertex[1] *= size
    vertex[2] *= size
  }
  return mesh
}

function stance(body: Body, pose: Pose) {
  const down = ['sit', 'squat', 'kneel', 'both'].includes(pose)
  const run = pose === 'run',
    stride = run ? 0.29 : pose === 'walk' ? 0.18 : 0
  const y = down ? -0.39 : run ? -0.09 : stride ? -0.035 : 0
  const lean = pose === 'squat' ? 0.24 : run ? 0.13 : 0

  return { ...bodies[body], down, pose, run, stride, y, lean }
}
type Stance = ReturnType<typeof stance>
function addArm(mesh: Mesh, shape: Stance, side: number) {
  const { chest, y, build, pose, lean, run, down, stride } = shape
  const moving = side * stride
  const shoulder: Vec3 = [side * 0.211 * chest, 1.398 + y, lean]
  const targets = armTargets(pose, side)
  const elbow: Vec3 = targets
    ? targets[0]
    : pose === 't'
      ? [side * 0.514, 1.398, 0]
      : [side * 0.262 * chest, 1.09 + y + (run ? 0.1 : 0), lean - moving * 0.75]
  const wrist: Vec3 = targets
    ? targets[1]
    : pose === 't'
      ? [side * 0.79, 1.398, 0]
      : [
          side * 0.29 * chest,
          run ? 1.17 : (down ? 1.08 : 0.83) + y,
          elbow[2] + (down ? 0.28 : run ? 0.26 : 0.061 - moving * 0.44),
        ]
  limb(mesh, shoulder, elbow, 0.061 * build)
  limb(mesh, elbow, wrist, 0.049 * build)
  const hand = normalize3([wrist[0] - elbow[0], wrist[1] - elbow[1], wrist[2] - elbow[2]])
  limb(mesh, wrist, [wrist[0] + hand[0] * 0.14, wrist[1] + hand[1] * 0.14, wrist[2] + hand[2] * 0.14], 0.046)
}
function addLeg(mesh: Mesh, shape: Stance, side: number) {
  const { hips, y, build, pose, down, stride } = shape
  const moving = side * stride
  const hip: Vec3 = [side * 0.09 * hips, 0.89 + y, 0]
  const folded = pose === 'both' || (pose === 'kneel' && side < 0)
  const knee: Vec3 = folded
    ? [hip[0], 0.076, 0]
    : down
      ? [hip[0], 0.49, 0.408]
      : [side * 0.113, 0.49 + y, moving * 0.42 + stride * 0.48]

  const foot = footPosition(shape, side, moving, folded)
  if (pose === 'kick' && side > 0) {
    knee[1] = 0.68
    knee[2] = 0.345
    foot[1] = 0.49
    foot[2] = 0.714
  }
  limb(mesh, hip, knee, 0.084 * build)
  limb(mesh, knee, foot, 0.064 * build)
  segment(
    mesh,
    [foot[0], foot[1] - 0.03, foot[2] - 0.08],
    [foot[0], foot[1] - 0.03, foot[2] + 0.188],
    0.056,
    0.057,
  )
}
function footPosition({ run, pose, down }: Stance, side: number, moving: number, folded: boolean): Vec3 {
  return [
    side * 0.125,
    0.087 + (run && side < 0 ? 0.19 : 0),
    folded ? -0.409 : down ? (pose === 'squat' ? 0.196 : 0.408) : moving,
  ]
}
