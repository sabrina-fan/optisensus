import assert from 'node:assert/strict'
import { runAdapter } from '../adapter.mts'
import {
  createInitialDocument,
  projectOf,
  applyDirectorProject,
} from '../../../apps/web/app/ic-005/director-lab/document.ts'
import {
  addFixtureModel,
  addCamera,
  updateCamera,
  cameraCapturePlan,
  type CameraPatch,
} from '../../../apps/web/app/ic-005/director-lab/project.ts'
import { PROP_FIXTURE, UE_ACTOR } from '../../../apps/web/app/ic-005/director-lab/fixtures.ts'
import { cameraBasis, projectPoint } from '../../../apps/web/app/ic-005/director-lab/math.ts'
import type { Vec3 } from '../../../apps/web/app/ic-005/director-lab/model.ts'
const {
  CanvasError,
  createEmptyCanvasDocument,
  parseCanvasDocument,
  captureDirectorFrame,
  parseCanvasDirectorProject,
} = await import('../../../apps/api/src/canvas/index.ts')
type Input = { camera: CameraPatch; points: Vec3[]; revision?: number; cameraId?: string }
// IC-005 原样例使用换模前的工程。只恢复保存的资源描述，不读取旧模型。
function legacyDocument() {
  const initial = createInitialDocument()
  const project = projectOf(initial)
  const actor = project.assets.find((asset) => asset.kind === 'character')
  assert.ok(actor)
  Object.assign(actor, {
    name: '合成角色',
    sourceRef: '/ic-005/models/director-mannequin-original.glb',
    storageKey: 'director:model:mannequin-glb',
    bytes: 78716,
    sha256: '0ec35f74936a421e6338521f32b1d8a46e18c3d4404c52d4fd782140883521f9',
    color: '#5b9cf6',
  })
  return applyDirectorProject(initial, project)
}

function cameraScene(input: Input, initial: ReturnType<typeof createInitialDocument>) {
  const scene = addFixtureModel(projectOf(initial), PROP_FIXTURE)
  const third = addCamera(addCamera(scene.project).project)
  const project = updateCamera(third.project, third.camera.id, input.camera)
  const plan = cameraCapturePlan(project, project.activeCameraId)
  const doc = parseCanvasDocument({
    ...createEmptyCanvasDocument(),
    ...applyDirectorProject(initial, project),
  })
  return { doc, plan, project }
}
function take(input: Input, scene: ReturnType<typeof cameraScene>) {
  const { doc, plan, project } = scene
  const before = structuredClone(doc)
  let capture
  try {
    capture = captureDirectorFrame(doc, {
      sourceNodeId: 'director-1',
      nodeId: 'shot',
      edgeId: 'link',
      title: '取景',
      media: { storageKey: 'shot', path: 'shot.png', mimeType: 'image/png', bytes: 123 },
      capture: {
        captureId: 'take',
        cameraId: input.cameraId ?? plan.camera.id,
        projectRevision: input.revision ?? project.revision,
        width: plan.width,
        height: plan.height,
      },
    })
  } catch (error) {
    if (!(error instanceof CanvasError && error.code === 'INVALID_CANVAS_DOCUMENT')) throw error
    assert.deepEqual(doc, before)
    return {
      error: error.code,
      nodes: doc.nodes.map((n) => n.type),
      edges: doc.edges.length,
      media: doc.media.length,
    }
  }
  const saved = parseCanvasDocument(JSON.parse(JSON.stringify(capture.document)))
  assert.deepEqual(saved.media, [
    ...before.media,
    { storageKey: 'shot', path: 'shot.png', mimeType: 'image/png', bytes: 123 },
  ])
  const m = saved.nodes.find((n) => n.id === 'shot')!.metadata
  const reopened = parseCanvasDirectorProject(
    saved.nodes.find((n) => n.type === 'director')!.metadata.directorProject,
  )
  const camera = reopened.cameras.find((c) => c.id === m.cameraId)!
  const basis = cameraBasis(camera)
  const pixels = input.points.map((point) => {
    const p = projectPoint(point, basis, plan.width, plan.height)
    return p.visible ? [Math.round(p.x), Math.round(p.y)] : null
  })
  if (!Array.isArray(m.sourceAssets)) throw new Error('缺少素材来源')
  const assets = m.sourceAssets.map((a) => {
    if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error('素材来源错误')
    return [a.kind, a.version]
  })
  return {
    pixels,
    size: [m.naturalWidth, m.naturalHeight],
    nodes: saved.nodes.map((n) => n.type),
    links: saved.edges.map((e) => [e.fromNodeId, e.toNodeId]),
    camera: [m.cameraIndex, m.cameraId, m.cameraAspectRatio],
    source: [m.sourceNodeId, m.sourceDirectorRevision],
    assets,
    position: camera.transform.position,
  }
}

await runAdapter((input: Input) => {
  const legacy = take(input, cameraScene(input, legacyDocument()))
  const current = cameraScene(input, createInitialDocument())
  assert.equal(current.project.assets.find((asset) => asset.kind === 'character')?.sha256, UE_ACTOR.sha256)
  assert.deepEqual(
    current.doc.media.map((item) => item.sha256),
    [PROP_FIXTURE.sha256],
  )
  const result = take(input, current)
  if (legacy.error) {
    assert.equal(result.error, legacy.error)
    assert.equal(result.media, current.doc.media.length)
  } else {
    assert.deepEqual(result, legacy)
  }
  return legacy
})
