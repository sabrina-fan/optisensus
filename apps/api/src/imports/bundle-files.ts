import { constants } from 'node:fs'
import { open, realpath, type FileHandle } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { createHash } from 'node:crypto'
import { AccessError, accessFail, type AccessResult } from '../access-policy.ts'
import { bundleHash, invalidBundle, missingBundle, parseBundle, type BundleAsset } from './bundle-policy.ts'
import { sha256Hex, tryDecodeUtf8 } from './util.ts'

const MiB = 1024 * 1024
const maxManifest = 32 * MiB
const maxSvg = 2 * MiB
// Only an operator may provision this read-only directory. No user supplied path or remote URL.
async function checkedFile(folder: 'objects' | 'manifests', name: string, limit: number) {
  const configured = process.env.OPTISENSUS_BUNDLE_ROOT
  if (!configured || !isAbsolute(configured))
    accessFail('BUNDLE_DISABLED', '未配置随包资源目录', 503, 'missing_bundle_root')
  const root = await realpath(configured)
  const path = join(root, folder, name)
  if ((await realpath(path)) !== path) missingBundle()
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stats = await file.stat()
    if (!stats.isFile() || stats.size < 1 || stats.size > limit) missingBundle()
    return file
  } catch (error) {
    await file.close()
    throw error
  }
}

function fileError(error: unknown): never {
  if (error instanceof AccessError) throw error
  return missingBundle()
}
export async function readBundle(release: string) {
  const key = bundleHash(release)
  const file = await checkedFile('manifests', key + '.json', maxManifest).catch(fileError)
  try {
    const bytes = await file.readFile()
    if (sha256Hex(bytes) !== release) invalidBundle()
    const text = tryDecodeUtf8(bytes)
    if (!text) invalidBundle()
    return parseBundle(JSON.parse(text) as unknown)
  } catch {
    return invalidBundle()
  } finally {
    await file.close()
  }
}

function passiveSvg(bytes: Buffer) {
  const text = tryDecodeUtf8(bytes)
  if (!text || !/^\s*<svg\b/iu.test(text) || !/<\/svg>\s*$/iu.test(text)) return false
  // The six colour variants use exactly these static custom properties.
  const markup = text.replace(/ style="--base:#[0-9a-f]{6};--light:#[0-9a-f]{6};--dark:#[0-9a-f]{6}"/giu, '')
  if (
    /<!|<\?|<[\w-]+:|\bon[\w-]*\s*=|href\s*=|\b(?:src|style)\s*=|(?:data|javascript):|@import|url\s*\(\s*[^#]/iu.test(
      markup,
    )
  )
    return false
  const tags = new Set([
    'svg',
    'g',
    'ellipse',
    'circle',
    'path',
    'rect',
    'line',
    'polygon',
    'polyline',
    'text',
    'tspan',
    'defs',
    'linearGradient',
    'radialGradient',
    'stop',
    'clipPath',
    'pattern',
    'filter',
    'feDropShadow',
    'title',
    'desc',
  ])
  for (const match of text.matchAll(/<\s*\/?\s*([^\s/>]+)/gu)) if (!tags.has(match[1]!)) return false
  return true
}

function validImage(contentType: string, bytes: Buffer, text: string) {
  switch (contentType) {
    case 'image/png':
      return text.startsWith('\x89PNG\r\n\x1a\n')
    case 'image/jpeg':
      return text.startsWith('\xff\xd8\xff')
    case 'image/webp':
      return text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP'
    case 'image/svg+xml':
      return passiveSvg(bytes)
    default:
      return false
  }
}
function validHeader(contentType: string, bytes: Buffer) {
  const text = bytes.toString('latin1', 0, 16)
  if (contentType.startsWith('image/')) return validImage(contentType, bytes, text)
  switch (contentType) {
    case 'video/mp4':
      return text.slice(4, 8) === 'ftyp'
    case 'audio/mpeg':
      return text.startsWith('ID3') || (bytes[0] === 255 && (bytes[1]! & 224) === 224)
    case 'audio/wav':
      return text.startsWith('RIFF') && text.slice(8, 12) === 'WAVE'
    case 'model/gltf-binary':
      return text.startsWith('glTF')
    default:
      return false
  }
}

async function validateBytes(file: FileHandle, asset: BundleAsset) {
  const limit = asset.contentType === 'image/svg+xml' ? maxSvg : 512 * MiB
  if (asset.bytes > limit || asset.bytes !== (await file.stat()).size) return false
  const hash = createHash('sha256')
  const chunk = Buffer.alloc(Math.min(limit, asset.bytes, 2 * MiB))
  let pos = 0
  while (pos < asset.bytes) {
    const { bytesRead } = await file.read(chunk, 0, Math.min(chunk.length, asset.bytes - pos), pos)
    if (!bytesRead) return false
    if (!pos && !validHeader(asset.contentType, chunk.subarray(0, bytesRead))) return false
    hash.update(chunk.subarray(0, bytesRead))
    pos += bytesRead
  }
  return hash.digest('hex') === asset.sha256
}
async function mediaHandle(asset: BundleAsset) {
  const file = await checkedFile('objects', bundleHash(asset.sha256), asset.bytes)
  try {
    if (!(await validateBytes(file, asset))) missingBundle()
    return file
  } catch (error) {
    await file.close()
    throw error
  }
}
export async function validAsset(asset: BundleAsset) {
  try {
    await (await mediaHandle(asset)).close()
    return true
  } catch {
    return false
  }
}
function byteRange(header: string | undefined, bytes: number) {
  if (!header) return { start: 0, end: bytes - 1 }
  const range = /^bytes=(\d{0,12})-(\d{0,12})$/u.exec(header)
  if (!range || (!range[1] && !range[2])) return
  const start = range[1] ? Number(range[1]) : Math.max(0, bytes - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(Number(range[2]), bytes - 1) : bytes - 1
  if (start > end) return
  return { start, end }
}
export async function bundleResponse(
  asset: BundleAsset,
  rangeHeader: string | undefined,
): Promise<AccessResult> {
  const range = byteRange(rangeHeader, asset.bytes)
  if (!range)
    return {
      status: 416,
      body: { code: 'UNSATISFIABLE_RANGE' },
      headers: { 'Content-Range': 'bytes */' + asset.bytes },
    }
  const file = await mediaHandle(asset).catch(fileError)
  const { start, end } = range
  return {
    status: rangeHeader ? 206 : 200,
    contentType: asset.contentType,
    body: file.createReadStream({ start, end }),
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; style-src-attr 'unsafe-inline'; sandbox",
      ...(rangeHeader && { 'Content-Range': 'bytes ' + start + '-' + end + '/' + asset.bytes }),
    },
  }
}
