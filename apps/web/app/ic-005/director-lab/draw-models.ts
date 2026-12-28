import {
  AmbientLight,
  DirectionalLight,
  Group,
  Matrix4,
  MeshPhongMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  MathUtils,
  type Material,
  type Object3D,
} from 'three'
import { isMesh } from './model-scene.ts'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { CameraBasis } from './math.ts'
import type { DirectorObject, DirectorProject } from './model.ts'
import type { Mesh as StageMesh } from './geometry.ts'
import type { PanoramaPixels } from './panorama-source.ts'
export type SceneRenderInput = {
  width: number
  height: number
  project: DirectorProject
  basis: CameraBasis
  meshes: ReadonlyMap<string, StageMesh>
  guides: boolean
  thirds?: boolean
  overview: boolean
  archive?: boolean
  panorama?: PanoramaPixels | undefined
}

let renderer: WebGLRenderer | undefined

function tint(material: Material, color: string, actor: boolean) {
  const copy = material.clone()
  if (copy instanceof MeshPhongMaterial || copy instanceof MeshStandardMaterial) {
    if (actor && copy.name === 'SK_Mannequin_M_UE4Man_ChestLogo') return copy
    if (actor && copy instanceof MeshStandardMaterial) {
      copy.roughness = 0.68
      copy.metalness = 0.04
    }
    copy.color.set(color)
    copy.vertexColors = false
  }
  return copy
}
export function placeModel(object: DirectorObject, source: Object3D) {
  const model = clone(source)
  const group = new Group()
  const { position, rotation, scale } = object.transform
  group.position.set(...position)
  group.rotation.set(
    MathUtils.degToRad(rotation[0]),
    MathUtils.degToRad(rotation[1]),
    MathUtils.degToRad(rotation[2]),
    'ZXY',
  )
  group.scale.set(...scale)
  group.add(model)
  return group
}
function stage(input: SceneRenderInput, dispose: Material[]) {
  const scene = new Scene()
  const key = new DirectionalLight(0xffffff, 1.2)
  key.position.set(8, 10, 6)
  scene.add(key, new AmbientLight(0xffffff, 1.15))
  for (const object of input.project.objects) {
    const source = input.meshes.get(object.assetId)?.scene
    if (!source || !object.visible) continue
    const group = placeModel(object, source)
    const asset = input.project.assets.find((a) => a.id === object.assetId)
    const actor = asset?.source === 'builtin' && asset.kind === 'character'
    const color = object.color ?? (actor ? asset.color : undefined)
    if (color)
      group.traverse((node) => {
        if (!isMesh(node)) return
        const list: Material[] = Array.isArray(node.material) ? node.material : [node.material]
        const copies = list.map((m) => tint(m, color, actor))
        dispose.push(...copies)
        node.material = Array.isArray(node.material) ? copies : copies[0]!
      })
    scene.add(group)
  }
  return scene
}
export function modelCamera(basis: CameraBasis, aspect: number) {
  const camera = new PerspectiveCamera(basis.fov, aspect, 0.08, 10000)
  camera.position.set(...basis.position)
  camera.quaternion.setFromRotationMatrix(
    new Matrix4().makeBasis(
      new Vector3(...basis.right),
      new Vector3(...basis.up),
      new Vector3(...basis.forward).negate(),
    ),
  )
  return camera
}
export function drawModels(ctx: CanvasRenderingContext2D, input: SceneRenderInput) {
  if (!Array.from(input.meshes.values()).some((m) => m.scene)) return
  const { basis, width, height } = input
  const camera = modelCamera(basis, width / height)
  renderer ??= new WebGLRenderer({ alpha: true, antialias: true })
  const gl = renderer.getContext()
  if (gl.isContextLost()) throw new Error('WebGL 上下文丢失')
  renderer.setSize(width, height, false)
  const dispose: Material[] = []
  try {
    renderer.render(stage(input, dispose), camera)
    if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL 材质渲染失败')
    ctx.drawImage(renderer.domElement, 0, 0)
  } finally {
    for (const material of dispose) material.dispose()
  }
}
