import {
  BoxGeometry,
  SphereGeometry,
  CylinderGeometry,
  TorusGeometry,
  ConeGeometry,
  MeshStandardMaterial,
  Mesh,
} from 'three'
import type { DirectorAsset, DirectorProject } from './model.ts'
import { OBJECT_PALETTE } from './model.ts'
import { mutateProject, uniqueAssetId } from './project.ts'

export const shapes = [
  { key: 'box', name: '立方体', build: () => new BoxGeometry(0.82, 0.82, 0.82) },
  { key: 'sphere', name: '球体', build: () => new SphereGeometry(0.46, 32, 24) },
  { key: 'cylinder', name: '圆柱体', build: () => new CylinderGeometry(0.4, 0.4, 1, 32) },
  { key: 'torus', name: '环状体', build: () => new TorusGeometry(0.35, 0.12, 16, 48) },
  { key: 'cone', name: '圆锥', build: () => new ConeGeometry(0.45, 1, 32) },
  { key: 'pyramid', name: '棱锥', build: () => new ConeGeometry(0.56, 1, 4).rotateY(Math.PI / 4) },
] as const
export type Shape = (typeof shapes)[number]['key']
const reference = (key: Shape) => 'shape/1/' + key
const models = new Map<Shape, Mesh>()
export function primitiveMesh(asset: DirectorAsset) {
  if (asset.kind !== 'model' || asset.source !== 'builtin') return
  const shape = shapes.find((item) => reference(item.key) === asset.sourceRef)
  if (!shape) return
  let scene = models.get(shape.key)
  if (!scene) {
    const geometry = shape.build()
    geometry.computeBoundingBox()
    geometry.translate(0, -geometry.boundingBox!.min.y, 0)
    scene = new Mesh(geometry, new MeshStandardMaterial({ roughness: 0.65 }))
    models.set(shape.key, scene)
  }
  return { scene, vertices: [], triangles: [] }
}

export function addPrimitive(project: DirectorProject, key: Shape, id: string) {
  const shape = shapes.find((item) => item.key === key)
  if (!shape) throw new Error('不支持该几何体')
  return mutateProject(project, (draft) => {
    let asset = draft.assets.find(
      (a) => a.source === 'builtin' && a.kind === 'model' && a.sourceRef === reference(key),
    )
    if (!asset) {
      asset = {
        id: uniqueAssetId(draft.assets, 'shape_' + key),
        source: 'builtin',
        kind: 'model',
        sourceRef: reference(key),
        name: shape.name,
        version: 1,
      }
      draft.assets.push(asset)
    }
    const number = draft.objects.filter((o) => o.assetId === asset.id).length + 1
    const slot = draft.objects.filter((o) => o.id.startsWith('shape_')).length
    const x = (slot % 2 === 0 ? -1 : 1) * (1 + Math.floor((slot % 6) / 2))
    draft.objects.push({
      id,
      assetId: asset.id,
      name: shape.name + ' ' + number,
      visible: true,
      color: OBJECT_PALETTE[shapes.indexOf(shape)]!,
      transform: {
        position: [x, draft.scene.groundHeight, -Math.floor(slot / 6) * 1.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
    })
  })
}
