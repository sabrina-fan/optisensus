import { objectVertexToWorld, sub3 } from './math.ts'
import type { DirectorProject, DirectorCamera, Vec3 } from './model.ts'
import type { Body } from './ue-controls.ts'

const heights: Record<Body, number> = {
  standard: 2.04,
  female: 1.98,
  slim: 1.98,
  broad: 2.08,
  muscular: 2.08,
  teen: 1.78,
  child: 1.46,
  chibi: 1.18,
}

export function cameraTarget(project: DirectorProject, camera: DirectorCamera): Vec3 | undefined {
  if (camera.targetObjectId === undefined) return
  const object = project.objects.find((item) => item.id === camera.targetObjectId)
  if (!object) throw new Error('机位注视目标不存在')
  const ref = project.assets.find((asset) => asset.id === object.assetId)?.sourceRef
  const body = ref?.split('/')[2]
  const height =
    ref?.startsWith('ue/1/') && body && Object.hasOwn(heights, body) ? heights[body as Body] / 2 : 1
  return objectVertexToWorld([0, height, 0], object)
}

export function syncCameraTargets(project: DirectorProject, previous?: DirectorProject) {
  for (const camera of project.cameras) {
    const id = camera.targetObjectId
    if (id === undefined) continue
    if (previous?.objects.some((item) => item.id === id) && !project.objects.some((item) => item.id === id)) {
      delete camera.targetObjectId
      continue
    }
    const target = cameraTarget(project, camera)
    if (!target) continue
    const [x, y, z] = sub3(target, camera.transform.position)
    const horizontal = Math.hypot(x, z)
    const rotation = camera.transform.rotation
    if (horizontal || y) rotation[0] = (Math.atan2(y, horizontal) * 180) / Math.PI
    if (horizontal) rotation[1] = (Math.atan2(x, -z) * 180) / Math.PI
  }
}
