import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  defaultProject,
  addCamera,
  addFixtureModel,
  updateCamera,
  mutateProject,
  cameraCapturePlan,
} from '../../app/ic-005/director-lab/project.ts'
import { PROP_FIXTURE } from '../../app/ic-005/director-lab/fixtures.ts'
import { cameraBasis, projectPoint } from '../../app/ic-005/director-lab/math.ts'
import { parseDirectorProject } from '../../app/ic-005/director-lab/validation.ts'
import {
  beginGesture,
  cameraPreset,
  defaultCameraView,
  gesturePatch,
  orbitPoint,
  wheelPatch,
} from '../../app/ic-005/director-lab/camera-controls.ts'
import { cameraTarget } from '../../app/ic-005/director-lab/camera-target.ts'

test('IC-DIR/02 同名对象按 ID 跟随，换目标、解除及删除后保留朝向', () => {
  const old = defaultProject()
  assert.deepEqual(parseDirectorProject(old), old)
  const prop = addFixtureModel(old, PROP_FIXTURE)
  const pair = addCamera(prop.project).project
  const tracked = updateCamera(updateCamera(pair, 'cam_1', { targetObjectId: 'char_1' }), 'cam_2', {
    targetObjectId: prop.object.id,
  })
  const moved = mutateProject(tracked, (draft) => {
    draft.objects[0]!.name = draft.objects[1]!.name
    draft.objects[0]!.transform.position = [2, 1, 0]
    draft.objects[0]!.transform.scale = [1, 2, 1]
  })
  assert.deepEqual(moved.cameras[1], tracked.cameras[1])
  const shot = updateCamera(moved, 'cam_1', { position: [-1, 2, 4], rotation: [0, 0, 17], fov: 73 })
  const camera = cameraCapturePlan(parseDirectorProject(shot), 'cam_1').camera
  const point = projectPoint([2, 3.04, 0], cameraBasis(camera), 800, 600)
  assert.ok(point.visible && Math.abs(point.x - 400) < 1e-7 && Math.abs(point.y - 300) < 1e-7)
  assert.equal(camera.transform.rotation[2], 17)
  assert.equal(camera.fov, 73)
  const switched = updateCamera(shot, 'cam_1', { targetObjectId: prop.object.id })
  const changed = mutateProject(switched, (draft) => {
    draft.objects[0]!.transform.position[0] = 5
  })
  assert.deepEqual(changed.cameras, switched.cameras)
  const manual = updateCamera(changed, 'cam_1', { targetObjectId: null })
  assert.deepEqual(manual.cameras[0]!.transform, changed.cameras[0]!.transform)
  const deleted = mutateProject(manual, (draft) => {
    draft.objects.pop()
  })
  assert.equal(deleted.cameras[1]!.targetObjectId, undefined)
  assert.deepEqual(deleted.cameras[1]!.transform, manual.cameras[1]!.transform)
  assert.equal(manual.cameras[0]!.targetObjectId, undefined)
  for (const targetObjectId of ['cam_2', '', null, 42])
    assert.throws(
      () => parseDirectorProject({ ...old, cameras: [{ ...old.cameras[0], targetObjectId }] }),
      /注视/,
    )
})

test('IC-DIR/01 快捷机位保持其他机位并支持重置', () => {
  const base = addCamera(defaultProject()).project
  const side = cameraPreset('side')
  assert.ok(Math.abs(Math.hypot(side.position[0], side.position[1] - 1.05, side.position[2]) - 4.6) < 1e-8)
  assert.deepEqual(side.rotation, [-12, 84, 0])
  assert.ok(side.position[1] > orbitPoint[1] && side.position[0] < orbitPoint[0])
  const top = cameraPreset('top')
  assert.equal(top.rotation[0], -56)
  assert.ok(top.position[1] > orbitPoint[1])
  for (const preset of ['side', 'top', 'front', 'far'] as const) {
    const moved = updateCamera(base, 'cam_2', cameraPreset(preset))
    assert.deepEqual(moved.cameras[0], base.cameras[0])
    assert.ok(moved.cameras[1]!.transform.position[1] > orbitPoint[1])
  }
  const reset = updateCamera(base, 'cam_2', { ...defaultCameraView, targetObjectId: null })
  assert.deepEqual(reset.cameras[0], base.cameras[0])
  assert.equal(reset.cameras[1]!.fov, 45)
  const model = addFixtureModel(base, PROP_FIXTURE)
  assert.equal(cameraTarget(model.project, { ...base.cameras[0]!, targetObjectId: model.object.id })?.[1], 1)
})

test('IC-DIR/01 拖动环绕保持俯仰边界并沿视线平移缩放', () => {
  const start = defaultProject().cameras[0]!
  assert.deepEqual(gesturePatch(beginGesture(start, orbitPoint), 0, 0), {
    position: start.transform.position,
    rotation: start.transform.rotation,
  })
  const dragged = gesturePatch(beginGesture(start, orbitPoint), 20, 10)
  assert.ok(dragged.rotation && dragged.rotation[0] < 0 && dragged.rotation[1] > start.transform.rotation[1])
  assert.ok(dragged.position && dragged.position[1] > start.transform.position[1])
  const panned = gesturePatch(beginGesture(start, orbitPoint, true), 40, 0)
  assert.ok(panned.position && Math.abs(panned.position[0] - start.transform.position[0]) > 0.01)
  assert.equal(panned.rotation, undefined)
  const free = {
    ...start,
    transform: {
      position: [5, 1.6, 5.5] as [number, number, number],
      rotation: [0, 90, 0] as [number, number, number],
    },
  }
  const dolly = wheelPatch(beginGesture(free, orbitPoint), -1)
  assert.ok(dolly.position && dolly.position[0] > 5 && dolly.position[2] === 5.5)
})
