import { MAX_STAGE_FILE_BYTES, type Vec3 } from './model.ts'

export type Mesh = {
  scene?: import('three').Object3D
  actorSource?: string
  vertices: Vec3[]
  triangles: Array<[number, number, number]>
}

type MeshBounds = {
  min: Vec3
  max: Vec3
}

const MAX_VERTICES = 20000
const MAX_TRIANGLES = 40000
const IGNORED_DIRECTIVES = new Set(['vt', 'vn', 'vp', 'o', 'g', 's', 'usemtl', 'mtllib'])

function numericToken(token: string | undefined, label: string, lineNo: number): number {
  if (token === undefined || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/u.test(token)) {
    throw new Error(`OBJ 第 ${lineNo} 行${label}数据无效`)
  }
  const value = Number(token)
  if (!Number.isFinite(value)) throw new Error(`OBJ 第 ${lineNo} 行${label}数据无效`)
  return value
}

function parseVertex(tokens: readonly string[], lineNo: number): Vec3 {
  if (tokens.length < 4) throw new Error(`OBJ 第 ${lineNo} 行顶点数据无效`)
  return [
    numericToken(tokens[1], '顶点 X ', lineNo),
    numericToken(tokens[2], '顶点 Y ', lineNo),
    numericToken(tokens[3], '顶点 Z ', lineNo),
  ]
}

function faceIndex(token: string | undefined, lineNo: number, vertexCount: number): number {
  const raw = token?.split('/')[0]
  if (raw === undefined || !/^-?\d+$/u.test(raw)) {
    throw new Error(`OBJ 第 ${lineNo} 行面索引无效`)
  }
  const parsed = Number(raw)
  const resolved = parsed < 0 ? vertexCount + parsed + 1 : parsed
  if (parsed === 0 || resolved < 1 || resolved > vertexCount) {
    throw new Error(`OBJ 第 ${lineNo} 行面索引超出顶点范围`)
  }
  return resolved - 1
}

function parseFace(
  tokens: readonly string[],
  lineNo: number,
  vertexCount: number,
): Array<[number, number, number]> {
  if (tokens.length < 4) throw new Error(`OBJ 第 ${lineNo} 行至少需要三个面顶点`)
  const indices = tokens.slice(1).map((token) => faceIndex(token, lineNo, vertexCount))
  const triangles: Array<[number, number, number]> = []
  for (let index = 1; index < indices.length - 1; index += 1) {
    triangles.push([indices[0]!, indices[index]!, indices[index + 1]!])
  }
  return triangles
}

function applyObjLine(
  tokens: readonly string[],
  lineNo: number,
  vertices: Vec3[],
  triangles: Array<[number, number, number]>,
): void {
  const command = tokens[0] ?? ''
  if (command === 'v') {
    if (vertices.length >= MAX_VERTICES) throw new Error('OBJ 顶点数量超出上限')
    vertices.push(parseVertex(tokens, lineNo))
    return
  }
  if (command === 'f') {
    const faces = parseFace(tokens, lineNo, vertices.length)
    if (triangles.length + faces.length > MAX_TRIANGLES) throw new Error('OBJ 三角面数量超出上限')
    triangles.push(...faces)
    return
  }
  if (IGNORED_DIRECTIVES.has(command)) return
  throw new Error(`OBJ 第 ${lineNo} 行包含不支持的指令：${command}`)
}

export function parseObj(text: string): Mesh {
  if (text.length === 0 || text.length > MAX_STAGE_FILE_BYTES || text.includes('\u0000')) {
    throw new Error('OBJ 模型文件为空、过大或包含非法字符')
  }
  const vertices: Vec3[] = []
  const triangles: Array<[number, number, number]> = []
  for (const [index, line] of text.split(/\r?\n/u).entries()) {
    const trimmed = line.trim()
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue
    applyObjLine(trimmed.split(/\s+/u), index + 1, vertices, triangles)
  }
  if (vertices.length === 0) throw new Error('OBJ 模型缺少顶点数据')
  if (triangles.length === 0) throw new Error('OBJ 模型缺少面数据')
  return { vertices, triangles }
}

function meshBounds(mesh: Mesh): MeshBounds {
  const first = mesh.vertices[0]
  if (!first) throw new Error('模型不含顶点')
  const min: Vec3 = [...first]
  const max: Vec3 = [...first]
  for (const vertex of mesh.vertices) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = vertex[axis]!
      if (value < min[axis]!) min[axis] = value
      if (value > max[axis]!) max[axis] = value
    }
  }
  return { min, max }
}

function normalizeMesh(mesh: Mesh, targetHeight: number): Mesh {
  if (!Number.isFinite(targetHeight) || targetHeight <= 0) throw new Error('模型目标高度无效')
  const bounds = meshBounds(mesh)
  const height = bounds.max[1] - bounds.min[1]
  const width = bounds.max[0] - bounds.min[0]
  const depth = bounds.max[2] - bounds.min[2]
  if (Math.max(height, width, depth) <= 1e-6) throw new Error('模型尺寸无效')
  const scale = targetHeight / (height > 1e-6 ? height : Math.max(width, depth))
  const centerX = (bounds.min[0] + bounds.max[0]) / 2
  const centerZ = (bounds.min[2] + bounds.max[2]) / 2
  const vertices = mesh.vertices.map(
    (vertex): Vec3 => [
      (vertex[0] - centerX) * scale,
      (vertex[1] - bounds.min[1]) * scale,
      (vertex[2] - centerZ) * scale,
    ],
  )
  const triangles = mesh.triangles.map((triangle): [number, number, number] => [...triangle])
  return { vertices, triangles }
}

export function normalizeForKind(mesh: Mesh, kind: 'character' | 'model'): Mesh {
  return normalizeMesh(mesh, kind === 'character' ? 1.8 : 1.25)
}
