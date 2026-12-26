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
import { PROP_FIXTURE } from '../../../apps/web/app/ic-005/director-lab/fixtures.ts'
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
function cameraScene(input: Input) {
  const initial = createInitialDocument()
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
await runAdapter((input: Input) => {
  const { doc, plan, project } = cameraScene(input)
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
    return {
      error: error.code,
      nodes: doc.nodes.map((n) => n.type),
      edges: doc.edges.length,
      media: doc.media.length,
    }
  }
  const saved = parseCanvasDocument(JSON.parse(JSON.stringify(capture.document)))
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
})
