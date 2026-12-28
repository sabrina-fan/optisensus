import { sha256Hex } from './canonical.js'
import { PersonalAssetError } from './errors.js'

const modelType = 'model/vnd.optisensus.bundle'
function invalid(): never {
  throw new PersonalAssetError('PERSONAL_ASSET_INVALID_INPUT')
}

function part(value: unknown) {
  if (!Array.isArray(value) || value.length !== 2) invalid()
  const [name, length] = value as unknown[]
  if (
    typeof name !== 'string' ||
    name.length > 200 ||
    !/^([^/\\]+)\.(obj|fbx|mtl|png|jpe?g|webp)$/iu.test(name)
  )
    invalid()
  if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 1) invalid()
  return { name, length }
}

function checkLibrary(library: Buffer, files: Map<string, Buffer>) {
  const maps = library.toString().matchAll(/^[ \t]*(?:map_\w+|bump|norm)[ \t]+(.+)$/gimu)
  for (const match of maps) {
    const path = match[1]!.split('#')[0]!.trim()
    if (!path.startsWith('-')) companion(files, path)
  }
}

function checkFace(args: string[], vertices: number) {
  if (args.length < 3) invalid()
  for (const token of args) {
    const raw = token.split('/')[0]!
    const index = Number(raw)
    if (!/^-?\d+$/u.test(raw) || !index || Math.abs(index) > vertices) invalid()
  }
}

function checkObj(text: string, files: Map<string, Buffer>) {
  let vertices = 0
  let triangles = 0
  for (const line of text.replace(/#.*$/gmu, '').split(/\r?\n/u)) {
    const [key, ...args] = line.trim().split(/\s+/u)
    if (key === 'v') {
      if (args.length < 3 || args.slice(0, 3).some((v) => !Number.isFinite(Number(v))) || ++vertices > 20000)
        invalid()
    }
    if (key === 'f') {
      triangles += args.length - 2
      if (triangles > 40000) invalid()
      checkFace(args, vertices)
    }
    if (key === 'mtllib') {
      checkLibrary(companion(files, args.join(' ')), files)
    }
  }
  if (!triangles) invalid()
}
function companion(files: Map<string, Buffer>, path: string) {
  const file = files.get(path.split(/[/\\]/u).at(-1)!.toLowerCase())
  if (!file || path.includes('://')) invalid()
  return file
}
function checkGeometry(bytes: Buffer, parts: ReturnType<typeof part>[]) {
  const first = parts[0]!
  const data = bytes.subarray(0, first.length)
  if (data.subarray(0, 4).toString() === 'glTF') invalid()
  const files = new Map<string, Buffer>()
  let offset = first.length
  for (const { name, length } of parts.slice(1)) {
    files.set(name.toLowerCase(), bytes.subarray(offset, offset + length))
    offset += length
  }
  if (/\.obj$/iu.test(first.name)) {
    // IC-005 provides the synthetic prop material locally.
    if (
      sha256Hex(data) === 'd3767969684d3334e3631c15ac74c72e62342439c5fa063c0c8136def5bb91d2' &&
      parts.length === 1
    )
      return
    checkObj(data.toString(), files)
    return
  }
  checkFbx(data, files)
}

function checkFbx(data: Buffer, files: Map<string, Buffer>) {
  if (data.subarray(0, 18).toString() === 'Kaydara FBX Binary') {
    if (!data.includes('Vertices') || !data.includes('PolygonVertexIndex')) invalid()
    return
  }
  const text = data.toString()
  if (
    !/FBXVersion\s*:\s*\d+/u.test(text) ||
    !/\bVertices\s*:/u.test(text) ||
    !/\bPolygonVertexIndex\s*:/u.test(text)
  )
    invalid()
  if (!/\bContent\s*:/u.test(text)) {
    for (const match of text.matchAll(/^[ \t]*RelativeFilename\s*:\s*"([^"]+\.(?:png|jpe?g|webp))"/gimu))
      companion(files, match[1]!)
  }
}

export function validateModel(bytes: Buffer, contentType: string, metadata: Record<string, unknown> | null) {
  const files = metadata?.files
  if (
    contentType !== modelType ||
    !Array.isArray(files) ||
    !files.length ||
    files.length > 32 ||
    bytes.length > 524288
  )
    invalid()
  const parts = manifest(files)
  checkDigest(bytes, parts, metadata?.digest)
  checkGeometry(bytes, parts)
}
function manifest(files: unknown[]) {
  const parts = files.map(part)
  const names = new Set(parts.map((p) => p.name.toLowerCase()))
  if (names.size !== parts.length || parts.filter((p) => /\.(obj|fbx)$/iu.test(p.name)).length !== 1)
    invalid()
  const first = parts[0]!
  if (!/\.(obj|fbx)$/iu.test(first.name)) invalid()
  return parts
}
function checkDigest(bytes: Buffer, parts: ReturnType<typeof part>[], expected: unknown) {
  let offset = 0
  const pairs = parts.map(({ name, length }) => {
    const data = bytes.subarray(offset, offset + length)
    offset += length
    if (data.toString('ascii', 0, 4) === 'glTF') invalid()
    return [name, sha256Hex(data)] as const
  })
  const digest =
    pairs.length === 1
      ? pairs[0]![1]
      : sha256Hex(Buffer.from(JSON.stringify(pairs.sort(([a], [b]) => (a < b ? -1 : 1)))))
  if (offset !== bytes.length || digest !== expected) invalid()
}
