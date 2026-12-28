import { Raycaster, Vector2 } from 'three'
import { runtimeMeshes } from './capture.ts'
import { modelCamera, placeModel } from './draw-models.ts'
import type { CameraBasis } from './math.ts'
import type { DirectorLabController } from './use-director-lab.ts'

import { pickingBasis, cameraMarker } from './preview-basis.ts'
function pickModel(controller: DirectorLabController, basis: CameraBasis, aspect: number, point: Vector2) {
  const { project, runtime } = controller
  const meshes = runtimeMeshes(project, runtime)
  const ray = new Raycaster()
  const camera = modelCamera(basis, aspect)
  camera.updateMatrixWorld()
  ray.setFromCamera(point, camera)
  ray.near = camera.near
  ray.far = camera.far
  let closest = Infinity
  let selected
  for (const object of project.objects) {
    const source = meshes.get(object.assetId)?.scene
    if (!source || !object.visible) continue
    const group = placeModel(object, source)
    group.updateMatrixWorld(true)
    const hit = ray.intersectObject(group, true)[0]
    if (hit && hit.distance < closest) {
      closest = hit.distance
      selected = object
    }
  }
  return selected
}

function pickViewport(canvas: HTMLCanvasElement, controller: DirectorLabController, event: PointerEvent) {
  const basis = pickingBasis(canvas)
  if (!basis || !controller.stageReady || controller.capturing || canvas.dataset.ready !== 'true') return
  const rect = canvas.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width
  const y = (event.clientY - rect.top) / rect.height
  const multiple = event.ctrlKey || event.metaKey || event.shiftKey
  if (controller.viewMode === 'director') {
    const marker = controller.project.cameras.findLast((camera) => {
      const p = cameraMarker(camera, basis, canvas.width, canvas.height)
      return (
        p && Math.hypot((p.x / canvas.width - x) * rect.width, (p.y / canvas.height - y) * rect.height) <= 10
      )
    })
    if (marker) return controller.actions.pickItem(marker, multiple)
  }
  const object = pickModel(controller, basis, canvas.width / canvas.height, new Vector2(2 * x - 1, 1 - 2 * y))
  if (object) controller.actions.pickItem(object, multiple)
}

// Pointer capture also delivers a pointerup after a drag. Only a stationary primary press picks.
export function pointerSelection(
  canvas: HTMLCanvasElement,
  latest: { current: DirectorLabController },
  gesture: { current: { startClientX: number; startClientY: number } | null },
  drag: (event: PointerEvent) => void,
  finish: (event: PointerEvent) => void,
) {
  let dragged = false
  const move = (event: PointerEvent) => {
    const active = gesture.current
    if (
      !active ||
      (!dragged && Math.hypot(event.clientX - active.startClientX, event.clientY - active.startClientY) < 4)
    )
      return
    dragged = true
    if (latest.current.viewMode !== 'camera') latest.current.setViewMode('camera')
    drag(event)
  }
  const end = (event: PointerEvent) => {
    if (gesture.current && !dragged && event.type === 'pointerup' && event.button === 0)
      pickViewport(canvas, latest.current, event)
    dragged = false
    finish(event)
  }
  return { move, end }
}
