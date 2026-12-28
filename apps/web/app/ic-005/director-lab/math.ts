import type { DirectorCamera, DirectorObject, Vec3 } from './model.ts'

export type CameraBasis = {
  position: Vec3
  forward: Vec3
  right: Vec3
  up: Vec3
  fov: number
}

export type ProjectedPoint = {
  x: number
  y: number
  depth: number
  visible: boolean
}

export type ProjectedSegment = {
  ax: number
  ay: number
  bx: number
  by: number
}

const NEAR_PLANE = 0.08
const WORLD_UP: Vec3 = [0, 1, 0]

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function scale3(a: Vec3, factor: number): Vec3 {
  return [a[0] * factor, a[1] * factor, a[2] * factor]
}

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

function length3(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2])
}

export function normalize3(a: Vec3): Vec3 {
  const length = length3(a)
  if (length <= 1e-9) return [0, 0, -1]
  return [a[0] / length, a[1] / length, a[2] / length]
}

function degToRad(degrees: number): number {
  return (degrees * Math.PI) / 180
}

function rotateAxis(vector: Vec3, axis: Vec3, radians: number): Vec3 {
  if (Math.abs(radians) <= 1e-9) return vector
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return add3(
    add3(scale3(vector, cos), scale3(cross3(axis, vector), sin)),
    scale3(axis, dot3(axis, vector) * (1 - cos)),
  )
}

export function basisFromTransform(position: Vec3, rotation: Vec3, fov: number): CameraBasis {
  const pitch = degToRad(rotation[0])
  const yaw = degToRad(rotation[1])
  const roll = degToRad(rotation[2])
  // Yaw defines the camera right axis even when looking vertically.
  const sinYaw = Math.sin(yaw)
  const cosYaw = Math.cos(yaw)
  const cosPitch = Math.cos(pitch)
  const forward: Vec3 = [sinYaw * cosPitch, Math.sin(pitch), -cosYaw * cosPitch]
  const right: Vec3 = [cosYaw, 0, sinYaw]
  const up = cross3(right, forward)
  return {
    position,
    forward,
    right: rotateAxis(right, forward, roll),
    up: rotateAxis(up, forward, roll),
    fov,
  }
}

export function cameraBasis(camera: DirectorCamera): CameraBasis {
  return basisFromTransform(camera.transform.position, camera.transform.rotation, camera.fov)
}

function lookAtBasis(position: Vec3, target: Vec3, fov: number): CameraBasis {
  const forward = normalize3(sub3(target, position))
  const right = normalize3(cross3(forward, WORLD_UP))
  const up = normalize3(cross3(right, forward))
  return { position, forward, right, up, fov }
}

export function overviewBasis(projectTarget: Vec3): CameraBasis {
  const distance = 7.4
  const position: Vec3 = [projectTarget[0] + 4.4, 3.3, projectTarget[2] + distance * 0.68]
  return lookAtBasis(position, projectTarget, 44)
}

function focalLength(fov: number, height: number): number {
  return height / 2 / Math.tan(degToRad(fov) / 2)
}

export function projectPoint(point: Vec3, basis: CameraBasis, width: number, height: number): ProjectedPoint {
  const relative = sub3(point, basis.position)
  const xCam = dot3(relative, basis.right)
  const yCam = dot3(relative, basis.up)
  const depth = dot3(relative, basis.forward)
  const focal = focalLength(basis.fov, height)
  const safeDepth = Math.max(depth, 0.001)
  return {
    x: width / 2 + (xCam / safeDepth) * focal,
    y: height / 2 - (yCam / safeDepth) * focal,
    depth,
    visible: depth > NEAR_PLANE,
  }
}

function viewDepth(point: Vec3, basis: CameraBasis): number {
  return dot3(sub3(point, basis.position), basis.forward)
}

function pointOnNearPlane(start: Vec3, end: Vec3, startDepth: number, endDepth: number): Vec3 {
  const ratio = (NEAR_PLANE - startDepth) / (endDepth - startDepth)
  return [
    start[0] + (end[0] - start[0]) * ratio,
    start[1] + (end[1] - start[1]) * ratio,
    start[2] + (end[2] - start[2]) * ratio,
  ]
}

function clipToNear(start: Vec3, end: Vec3, basis: CameraBasis): [Vec3, Vec3] | null {
  const startDepth = viewDepth(start, basis)
  const endDepth = viewDepth(end, basis)
  if (startDepth <= NEAR_PLANE && endDepth <= NEAR_PLANE) return null
  if (startDepth > NEAR_PLANE && endDepth > NEAR_PLANE) return [start, end]
  const clipped = pointOnNearPlane(start, end, startDepth, endDepth)
  return startDepth > NEAR_PLANE ? [start, clipped] : [clipped, end]
}

export function clipPolygonNear(points: readonly Vec3[], basis: CameraBasis): Vec3[] {
  const count = points.length
  if (count === 0) return []
  const output: Vec3[] = []
  let start = points[count - 1]!
  let startDepth = viewDepth(start, basis)
  for (let index = 0; index < count; index += 1) {
    const end = points[index]!
    const endDepth = viewDepth(end, basis)
    const startInside = startDepth > NEAR_PLANE
    const endInside = endDepth > NEAR_PLANE
    if (endInside) {
      if (!startInside) output.push(pointOnNearPlane(start, end, startDepth, endDepth))
      output.push(end)
    } else if (startInside) {
      output.push(pointOnNearPlane(start, end, startDepth, endDepth))
    }
    start = end
    startDepth = endDepth
  }
  return output
}

export function clipTriangleNear(a: Vec3, b: Vec3, c: Vec3, basis: CameraBasis): [Vec3, Vec3, Vec3][] {
  const polygon = clipPolygonNear([a, b, c], basis)
  const triangles: [Vec3, Vec3, Vec3][] = []
  for (let index = 1; index < polygon.length - 1; index += 1) {
    triangles.push([polygon[0]!, polygon[index]!, polygon[index + 1]!])
  }
  return triangles
}

export function projectSegment(
  start: Vec3,
  end: Vec3,
  basis: CameraBasis,
  width: number,
  height: number,
): ProjectedSegment | null {
  const clipped = clipToNear(start, end, basis)
  if (!clipped) return null
  const a = projectPoint(clipped[0], basis, width, height)
  const b = projectPoint(clipped[1], basis, width, height)
  return { ax: a.x, ay: a.y, bx: b.x, by: b.y }
}

export function objectVertexToWorld(vertex: Vec3, object: DirectorObject): Vec3 {
  const rotation = object.transform.rotation
  const pitch = degToRad(rotation[0])
  const yaw = degToRad(rotation[1])
  const roll = degToRad(rotation[2])
  let x = vertex[0] * object.transform.scale[0]
  let y = vertex[1] * object.transform.scale[1]
  let z = vertex[2] * object.transform.scale[2]
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  ;[x, z] = [x * cosYaw + z * sinYaw, -x * sinYaw + z * cosYaw]
  const cosPitch = Math.cos(pitch)
  const sinPitch = Math.sin(pitch)
  ;[y, z] = [y * cosPitch - z * sinPitch, y * sinPitch + z * cosPitch]
  const cosRoll = Math.cos(roll)
  const sinRoll = Math.sin(roll)
  ;[x, y] = [x * cosRoll - y * sinRoll, x * sinRoll + y * cosRoll]
  return [
    x + object.transform.position[0],
    y + object.transform.position[1],
    z + object.transform.position[2],
  ]
}

export function triangleNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  return normalize3(cross3(sub3(b, a), sub3(c, a)))
}
