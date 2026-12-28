import { sha256Hex } from './canonical.js'
import { PersonalAssetError } from './errors.js'

export const modelType = 'model/vnd.optisensus.bundle'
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
function checkGeometry(name: string, bytes: Buffer) {
  if (bytes.subarray(0, 4).toString() === 'glTF') invalid()
  if (/\.obj$/iu.test(name)) {
    const text = bytes.toString()
    if (!/^\s*v\s+/mu.test(text) || !/^\s*f\s+/mu.test(text)) invalid()
  } else if (
    !bytes.subarray(0, 20).toString().startsWith('Kaydara FBX Binary') &&
    !/FBXVersion\s*:/u.test(bytes.toString())
  )
    invalid()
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
  checkGeometry(parts[0]!.name, bytes.subarray(0, parts[0]!.length))
  checkDigest(bytes, parts, metadata?.digest)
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
