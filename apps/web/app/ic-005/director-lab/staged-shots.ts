import { cameraTarget } from './camera-target.ts'
import { captureBlockReason, renderDirectorPng, runtimeMeshes, type RuntimeTable } from './capture.ts'
import { type DirectorCaptureWrite, prepareShot } from './document.ts'
import type { DirectorProject, LabDocument, Vec3 } from './model.ts'
import { loadPanoramaPixels, type PanoramaSourceContext } from './panorama-source.ts'
import { cameraCapturePlan } from './project.ts'

export type PendingShot = {
  id: string
  label: string
  angle: number | null
  input: DirectorCaptureWrite
  materialize: ReturnType<typeof prepareShot>
}
export type ShotCount = 1 | 4 | 12

export function orbitProject(project: DirectorProject, angle: number): DirectorProject {
  const { camera } = cameraCapturePlan(project, project.activeCameraId)
  const focus = cameraTarget(project, camera) ?? [0, 1.2, 0]
  const [px, py, pz] = camera.transform.position
  const dx = px - focus[0],
    dy = py - focus[1],
    dz = pz - focus[2]
  const distance = Math.hypot(dx, dy, dz) || 6
  const polar = Math.max(0.35, Math.min(Math.PI - 0.35, Math.acos(Math.max(-1, Math.min(1, dy / distance)))))
  const azimuth = Math.atan2(dx, dz) + (angle * Math.PI) / 180
  const span = distance * Math.sin(polar)
  const position: Vec3 = [
    focus[0] + span * Math.sin(azimuth),
    focus[1] + distance * Math.cos(polar),
    focus[2] + span * Math.cos(azimuth),
  ]
  const rotation: Vec3 = [
    (polar * 180) / Math.PI - 90,
    (Math.atan2(focus[0] - position[0], position[2] - focus[2]) * 180) / Math.PI,
    0,
  ]
  const view = { ...camera, transform: { ...camera.transform, position, rotation } }
  return { ...project, cameras: project.cameras.map((c) => (c.id === camera.id ? view : c)) }
}

export type StageInput = {
  frame?: number | undefined
  project: DirectorProject
  document: LabDocument
  runtime: RuntimeTable
  loadFailure: string | null
  context: PanoramaSourceContext | undefined
}

export async function stageShots(input: StageInput, count: ShotCount, signal: AbortSignal) {
  const { project, document, runtime, loadFailure, context } = input
  const block = captureBlockReason(project, runtime, loadFailure)
  if (block) throw new Error(block)
  const panorama = project.scene.panorama
    ? await loadPanoramaPixels(document, project.scene.panorama, context)
    : undefined
  const meshes = runtimeMeshes(project, runtime)
  const { width, height, camera } = cameraCapturePlan(project, project.activeCameraId)
  const shots: PendingShot[] = []
  for (let n = 0; n < count; n++) {
    signal.throwIfAborted()
    const angle = count === 1 ? null : (n * 360) / count
    const snapshot = angle === null ? project : orbitProject(project, angle)
    const png = await renderDirectorPng({
      archive: document.directorId !== undefined,
      project: snapshot,
      cameraId: camera.id,
      width,
      height,
      meshes,
      panorama,
    })
    signal.throwIfAborted()
    const frame = { ...png, frame: input.frame, project: snapshot, cameraId: camera.id }
    shots.push({
      id: crypto.randomUUID(),
      label: angle === null ? camera.name : angle + '°',
      angle,
      materialize: prepareShot(document, frame),
      input: frame,
    })
  }
  return shots
}

export function writeShots(current: LabDocument, shots: PendingShot[]) {
  const next = {
    ...current,
    nodes: current.nodes.slice(),
    edges: current.edges.slice(),
    media: current.media.slice(),
  }
  for (const shot of shots) {
    const { node, edge, media } = shot.materialize(next)
    if (shot.angle !== null) {
      node.title = node.title.replace(/\.png$/u, '-' + shot.label + '.png')
      node.metadata.orbitAngle = shot.angle
    }
    next.nodes.push(node)
    next.edges.push(edge)
    next.media.push(media)
  }
  return next
}
