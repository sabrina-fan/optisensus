import { Bone, Box3, SkinnedMesh, Euler, MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { readSpec, limit, type Body } from './ue-controls.ts'
import { angles } from './ue-poses.ts'
import type { DirectorAsset, Vec3 } from './model.ts'

type Dimensions = Partial<Record<string, Vec3>>
const shape: Record<Body, Dimensions> = {
  standard: { Pelvis: [1, 1.02, 1.02] },
  female: {
    Pelvis: [1, 1.04, 1.04],
    Spine: [0.98, 0.9, 0.94],
    Spine1: [0.98, 1, 1],
    Clavicle: [0.92, 1, 1],
    UpperArm: [0.9, 0.9, 0.9],
    Forearm: [1, 0.88, 0.9],
    Thigh: [1, 0.96, 0.96],
  },
  broad: {
    Pelvis: [1.02, 1.12, 1.08],
    Spine1: [1.02, 1.22, 1.1],
    Clavicle: [1.12, 1, 1],
    UpperArm: [1, 1.12, 1.12],
    Forearm: [1, 1.08, 1.08],
    Thigh: [1.02, 1.1, 1.08],
  },
  muscular: {
    Pelvis: [1, 1.04, 1.04],
    Spine: [1.02, 1.1, 1.06],
    Spine1: [1.02, 1.26, 1.1],
    Clavicle: [1.16, 1, 1],
    UpperArm: [1, 1.18, 1.18],
    Forearm: [1, 1.12, 1.12],
    Thigh: [1, 1.12, 1.12],
  },
  slim: {
    Pelvis: [0.98, 0.75, 0.9],
    Spine: [0.98, 1, 1],
    Spine1: [0.98, 1, 1],
    Clavicle: [0.9, 1, 0.9],
    UpperArm: [0.96, 0.96, 0.96],
    Forearm: [1, 1, 0.78],
    Thigh: [1, 0.84, 0.84],
  },
  teen: {
    Head: [1.12, 1.12, 1.12],
    Pelvis: [0.96, 0.94, 0.94],
    Spine1: [0.96, 0.94, 0.94],
    UpperArm: [0.96, 0.9, 0.9],
    Thigh: [0.96, 0.9, 0.9],
  },
  child: {
    Head: [1.34, 1.34, 1.34],
    Pelvis: [0.88, 0.9, 0.9],
    Spine: [1.2, 1.2, 1.2],
    Spine1: [0.84, 0.86, 0.86],
    UpperArm: [0.84, 1.1, 1.1],
    Forearm: [1, 0.8, 0.8],
    Thigh: [0.7, 0.9, 0.9],
    Calf: [0.82, 0.9, 0.9],
  },
  chibi: {
    Head: [4, 4, 4],
    Neck: [0.72, 0.76, 0.76],
    Pelvis: [0.92, 1.22, 1.22],
    Spine: [0.68, 1, 1],
    Spine1: [1, 0.9, 0.9],
    Clavicle: [1.24, 0.9, 0.9],
    UpperArm: [1.2, 1.3, 1.3],
    Forearm: [0.7, 1, 1],
    Hand: [1.45, 1, 1],
    Thigh: [0.62, 0.8, 0.8],
    Calf: [0.7, 0.9, 0.9],
    Foot: [1.06, 0.82, 1.16],
  },
}
const joints: Record<string, string> = {
  Head: 'head',
  Pelvis: 'body',
  Spine1: 'torso',
  UpperArm: 'Shoulder',
  Forearm: 'Elbow',
  Hand: 'Hand',
  Thigh: 'Hip',
  Calf: 'Knee',
  Foot: 'Foot',
}
function rotate(bone: Bone, x: number, y: number, z: number) {
  const rotation = new Euler(...[x, y, z].map(MathUtils.degToRad))
  bone.quaternion.multiply(new Quaternion().setFromEuler(rotation))
}
function apply(bone: Bone, body: Body, values: Record<string, number>) {
  const match = /^Bip001_(?:([LR])_)?(\w+)_\d+$/u.exec(bone.name)
  if (!match) return
  const part = match[2]!
  const dims = shape[body][part] ?? (part === 'Spine1' ? [1, 1.02, 1.02] : null)
  if (dims) bone.scale.multiply(new Vector3(...dims))
  const joint = joints[part]
  if (!joint) return
  const side = match[1] === 'L' ? 'left' : 'right'
  const group = match[1] ? side + joint : joint
  adjustRest(bone, part, side, values)
  const max = limit(body)
  const angle = (axis: string) => MathUtils.clamp(values[group + '.' + axis] ?? 0, -max, max)
  rotate(bone, ...rotationFor(part, angle))
}
function adjustRest(bone: Bone, part: string, side: string, values: Record<string, number>) {
  if (part === 'Pelvis') bone.position.z += (values['body.offsetY'] ?? 0) / 0.0254
  if (part === 'UpperArm') rotate(bone, 0, side === 'left' ? 25 : -25, 0)
  if (part === 'Forearm') rotate(bone, 0, 0, 25)
}
function rotationFor(part: string, angle: (axis: string) => number): Vec3 {
  const x = angle('yaw') + angle('twist')
  const y = angle('roll') + (part === 'Thigh' ? -1 : 1) * angle('spread')
  const z = (['Pelvis', 'Spine1', 'UpperArm'].includes(part) ? -1 : 1) * angle('pitch') - angle('bend')
  return [x, y, z]
}
export function poseActor(scene: Object3D, asset: DirectorAsset) {
  const spec = readSpec(asset.sourceRef)
  const values = angles(spec)
  const root = clone(scene)
  root.traverse((node) => {
    if (node instanceof Bone) apply(node, spec.body, values)
    node.frustumCulled = false
  })
  const sizes: Partial<Record<Body, number>> = { teen: 0.88, child: 0.72, chibi: 0.56 }
  root.scale.multiplyScalar(sizes[spec.body] ?? 1)
  root.updateMatrixWorld(true)
  const bounds = new Box3().setFromObject(root, true)
  if (!bounds.isEmpty()) root.position.y -= bounds.min.y
  root.updateMatrixWorld(true)
  // Three.js sorts each instance by its local sphere. Compute it once per pose before cloning.
  root.traverse((node) => {
    if (node instanceof SkinnedMesh) node.computeBoundingSphere()
  })
  return root
}
