import { add3, basisFromTransform } from './math.ts'
import type { DirectorCamera, Vec3 } from './model.ts'

export const cameraViewPresets = {
  side: { label: '侧面', orbit: [84, 12, 4.6] },
  top: { label: '俯拍', orbit: [28, 56, 5.6] },
  front: { label: '正面', orbit: [0, 9, 4.6] },
  far: { label: '远景', orbit: [-24, 14, 8] },
} as const
export type CameraViewPreset = keyof typeof cameraViewPresets
const rad = (degrees: number): number => (degrees * Math.PI) / 180
const deg = (radians: number): number => (radians * 180) / Math.PI
const round = (value: number): number => Math.round(value * 10000) / 10000
export const orbitPoint: Vec3 = [0, 1.05, 0]
export const defaultCameraView = {
  position: [0, 1.6, 5.5] as Vec3,
  rotation: [-5, 0, 0] as Vec3,
  fov: 45,
  aspectRatio: '16:9' as const,
}

function wrapYaw(value: number): number {
  return ((((value + 180) % 360) + 360) % 360) - 180
}
function orbitView(
  orbit: readonly [number, number, number],
  focus = orbitPoint,
): Pick<DirectorCamera['transform'], 'position' | 'rotation'> {
  const [yaw, pitch, distance] = [rad(orbit[0]), rad(orbit[1]), orbit[2]]
  const outward: Vec3 = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]
  return {
    position: add3(focus, outward.map((value) => value * distance) as Vec3),
    rotation: [-round(deg(pitch)), round(deg(yaw)), 0],
  }
}
export function cameraPreset(preset: CameraViewPreset, focus?: Vec3) {
  return orbitView(cameraViewPresets[preset].orbit, focus)
}
function cameraDistance(position: Vec3, focus: Vec3): number {
  return Math.hypot(position[0] - focus[0], position[1] - focus[1], position[2] - focus[2])
}
export type CameraGesture = {
  start: DirectorCamera
  focus: Vec3
  distance: number
  pan: boolean
  cameraId: string
  startClientX: number
  startClientY: number
}
export function beginGesture(camera: DirectorCamera, focus = orbitPoint, pan = false): CameraGesture {
  return {
    start: camera,
    focus,
    distance: cameraDistance(camera.transform.position, focus),
    pan,
    cameraId: camera.id,
    startClientX: 0,
    startClientY: 0,
  }
}
export function gesturePatch(gesture: CameraGesture, dx: number, dy: number) {
  const { start, pan, focus, distance } = gesture
  if (pan) {
    const basis = basisFromTransform(start.transform.position, start.transform.rotation, start.fov)
    const amount = distance * 0.0015
    const position = add3(
      add3(start.transform.position, basis.right.map((v) => -v * dx * amount) as Vec3),
      basis.up.map((v) => v * dy * amount) as Vec3,
    )
    return { position: position.map(round) as Vec3 }
  }
  if (dx === 0 && dy === 0)
    return {
      position: [...start.transform.position] as Vec3,
      rotation: [...start.transform.rotation] as Vec3,
    }
  const offset = start.transform.position.map((v, i) => v - focus[i]!) as Vec3
  const horizontal = Math.hypot(offset[0], offset[2])
  const elevation = Math.min(rad(85), Math.max(0, Math.atan2(offset[1], horizontal) + rad(dy)))
  const yaw = Math.atan2(-offset[0], offset[2]) + rad(dx)
  const outward: Vec3 = [
    -Math.sin(yaw) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(yaw) * Math.cos(elevation),
  ]
  return {
    position: add3(focus, outward.map((v) => v * distance) as Vec3).map(round) as Vec3,
    rotation: [
      -round(deg(elevation)),
      round(wrapYaw(start.transform.rotation[1] + dx)),
      round(start.transform.rotation[2]),
    ] as Vec3,
  }
}
function wheelDistance(distance: number, deltaY: number): number {
  return round(Math.min(12, Math.max(2.5, distance + Math.sign(deltaY) * 0.3)))
}
export function wheelPatch(gesture: CameraGesture, deltaY: number) {
  const { start, focus } = gesture
  const offset: Vec3 = [
    start.transform.position[0] - focus[0],
    start.transform.position[1] - focus[1],
    start.transform.position[2] - focus[2],
  ]
  const distance = Math.hypot(...offset)
  if (!distance) return {}
  const movement = distance - wheelDistance(distance, deltaY)
  const basis = basisFromTransform(start.transform.position, start.transform.rotation, start.fov)
  const position = add3(start.transform.position, basis.forward.map((value) => value * movement) as Vec3)
  return { position: position.map(round) as Vec3 }
}
