import type { Pose, Spec } from './ue-controls.ts'

// 双侧配对均按左、右排列。肩与髋按俯仰、外展、扭转，手与脚按俯仰、侧倾、扭转。
type Angles = [number, number?, number?]
type Pair = [Angles, Angles]
type Preset = {
  body?: Angles
  torso?: Angles
  head?: Angles
  height?: number
  Shoulder?: Pair
  Hand?: Pair
  Hip?: Pair
  Foot?: Pair
  Elbow?: [number, number]
  Knee?: [number, number]
}
const presets: Record<Pose, Preset> = {
  stand: {},
  t: {
    Shoulder: [
      [15, -70],
      [15, 70],
    ],
    Elbow: [10, 10],
  },
  walk: { Shoulder: [[20], [-20]], Hip: [[-20], [20]], Knee: [12, 4] },
  run: { Shoulder: [[42], [-42]], Hip: [[-35], [40]], Knee: [28, 18] },
  sit: { torso: [-10], Hip: [[80], [80]], Knee: [90, 90] },
  squat: {
    height: -0.43,
    body: [-26],
    torso: [-24],
    head: [22],
    Hip: [[92], [92]],
    Knee: [112, 112],
    Shoulder: [
      [52, -10],
      [50, 10],
    ],
    Elbow: [80, 76],
  },
  kneel: {
    height: -0.42,
    body: [-16],
    torso: [-10],
    head: [12],
    Hip: [[68], [-15]],
    Knee: [86, 80],
    Foot: [[20], [60]],
    Shoulder: [
      [5, 10, -10],
      [-18, 10],
    ],
    Elbow: [30, 18],
  },
  both: {
    height: -0.4,
    body: [2],
    torso: [8],
    head: [-2],
    Shoulder: [
      [-10, -5],
      [-10, 5],
    ],
    Elbow: [8, 8],
    Hip: [[-8], [-8]],
    Knee: [126, 126],
    Foot: [[-20], [-20]],
  },
  hips: {
    Shoulder: [
      [-36, 0, 80],
      [-36, 0, -80],
    ],
    Elbow: [86, 86],
    Hand: [
      [0, -35],
      [0, 35],
    ],
  },
  lean: {
    body: [0, -10],
    Hip: [
      [0, -8],
      [0, 8],
    ],
    head: [0, 6],
  },
  bow: {
    body: [-46],
    torso: [-10],
    head: [20],
    Hip: [[49], [49]],
    Shoulder: [
      [5, 10],
      [5, -10],
    ],
    Elbow: [12, 12],
  },
  think: {
    Shoulder: [
      [8, 0, 40],
      [8, 0, -40],
    ],
    Elbow: [90, 90],
    Hand: [[0], [15, -40, -10]],
  },
  guard: {
    body: [5, 0, -10],
    torso: [0, 0, 8],
    head: [0, 0, 8],
    Shoulder: [
      [48, -16, 22],
      [30, 0, -22],
    ],
    Elbow: [86, 84],
    Hip: [
      [4, -18],
      [-6, 22],
    ],
    Knee: [12, 18],
  },
  kick: { Hip: [[-8], [58]], Knee: [0, 35], Shoulder: [[18], [-24]] },
  throw: {
    height: -0.12,
    body: [5, 0, 14],
    torso: [0, 0, -10],
    head: [0, 0, 8],
    Shoulder: [
      [34, 10, 8],
      [76, -14, 28],
    ],
    Elbow: [54, 86],
    Hand: [[-10], [-12, 18]],
    Hip: [
      [24, -12],
      [-10, 18],
    ],
    Knee: [30, 14],
    Foot: [[-8], [0, 6]],
  },
  push: {
    height: -0.16,
    body: [5, 0, 38],
    torso: [-4],
    head: [6],
    Shoulder: [
      [92, -11, 6],
      [92, 11, -6],
    ],
    Elbow: [6, 6],
    Hand: [[-14], [-14]],
    Hip: [
      [38, -12],
      [-20, 14],
    ],
    Knee: [42, 20],
    Foot: [[-6], [0, 8]],
  },
  wave: {
    Shoulder: [
      [-10, 8],
      [60, 0, 30],
    ],
    Elbow: [18, 90],
    Hand: [[-8], [12, -20, 10]],
  },
  reach: { Shoulder: [[0], [50]], Elbow: [0, 12] },
  cross: {
    Shoulder: [
      [50, -55, 75],
      [90, 55, -45],
    ],
    Elbow: [50, 50],
    Hand: [[-10], [-10, 18]],
  },
  phone: {
    head: [18],
    Shoulder: [
      [-10, 8],
      [20, -4, -30],
    ],
    Elbow: [16, 82],
    Hand: [[-8], [14, -30, 60]],
  },
}
export function angles(spec: Spec) {
  const p = presets[spec.pose]
  const result: Record<string, number> = { 'body.offsetY': p.height ?? 0 }
  function set(group: string, [pitch, second = 0, third = 0]: Angles = [0], spread = false, central = false) {
    result[group + '.pitch'] = pitch
    result[group + (spread ? '.spread' : '.roll')] = second
    result[group + (central ? '.yaw' : '.twist')] = third
  }
  for (const key of ['head', 'torso', 'body'] as const) set(key, p[key], false, true)
  for (const i of [0, 1] as const) {
    const side = i ? 'right' : 'left'
    for (const key of ['Shoulder', 'Hip', 'Hand', 'Foot'] as const)
      set(side + key, p[key]?.[i], ['Shoulder', 'Hip'].includes(key))
    for (const key of ['Elbow', 'Knee'] as const) result[side + key + '.bend'] = p[key]?.[i] ?? 0
  }
  return { ...result, ...spec.changes }
}
