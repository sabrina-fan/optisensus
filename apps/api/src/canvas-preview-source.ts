import { accessFail } from './access-policy.ts'
import { normalizedContentType } from './asset-views.ts'
import { sha256Hex } from './imports/index.ts'
import type { PlatformReadGrant } from './platform-assets.client.ts'
import { readBoundedResponseBytes } from './platform-upload.ts'

export type PreviewSource = { versionId: string; sha256: string; contentType: string; bytes: number }
type Slice = { start: number; end: number }
type ReadInput = {
  source: PreviewSource
  grant: PlatformReadGrant
  baseUrl: string
  range: Slice | undefined
}

const riff = (data: Buffer, kind: string) =>
  data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === kind
const mp4 = (data: Buffer) => data.toString('latin1', 4, 8) === 'ftyp' && data.readUInt32BE(0) >= 12
const webm = (data: Buffer) => data.readUInt32BE(0) === 0x1a45dfa3
const formats = new Map<string, (data: Buffer) => boolean>([
  ['image/png', (data) => data.toString('hex', 0, 8) === '89504e470d0a1a0a'],
  ['image/jpeg', (data) => data.toString('hex', 0, 3) === 'ffd8ff'],
  ['image/gif', (data) => /^GIF8[79]a/u.test(data.toString('latin1', 0, 6))],
  ['image/webp', (data) => riff(data, 'WEBP')],
  ['video/mp4', mp4],
  ['audio/mp4', mp4],
  ['video/webm', webm],
  ['audio/webm', webm],
  ['audio/wav', (data) => riff(data, 'WAVE')],
  [
    'audio/mpeg',
    (data) => data.toString('latin1', 0, 3) === 'ID3' || (data.readUInt16BE(0) & 0xffe0) === 0xffe0,
  ],
  ['audio/ogg', (data) => data.toString('latin1', 0, 4) === 'OggS'],
])
export function safeFormat(type: string) {
  return formats.has(type)
}

function invalid(): never {
  return accessFail('PLATFORM_RESPONSE_INVALID', '媒体预览响应无效', 502, 'canvas_preview_invalid')
}

function controlledGrant({ grant, baseUrl, source }: ReadInput) {
  if (
    !grant.grantId ||
    grant.versionId !== source.versionId ||
    grant.method !== 'GET' ||
    grant.purpose !== 'preview'
  )
    return false
  return trustedUrl(grant, baseUrl)
}

function trustedUrl(grant: PlatformReadGrant, baseUrl: string) {
  if (!URL.canParse(grant.url)) return false
  const url = new URL(grant.url)
  if (url.username || url.password || url.hash) return false
  if (url.origin === new URL(baseUrl).origin)
    return url.pathname === '/v1/cos/grants/' + encodeURIComponent(grant.grantId)
  return (
    url.protocol === 'https:' &&
    !url.port &&
    /^[a-z0-9-]+-\d+\.cos\.[a-z0-9-]+\.myqcloud\.com$/u.test(url.hostname)
  )
}

function validHeaders(response: Response, source: PreviewSource, range: Slice | undefined, length: number) {
  const expectedRange = range ? `bytes ${range.start}-${range.end}/${source.bytes}` : null
  return (
    response.status === (range ? 206 : 200) &&
    normalizedContentType(response.headers.get('content-type') ?? '') === source.contentType &&
    response.headers.get('content-length') === String(length) &&
    response.headers.get('content-range') === expectedRange &&
    !response.headers.has('content-encoding')
  )
}

async function readBytes({ grant, source }: ReadInput, range: Slice | undefined) {
  const expires = Date.parse(grant.expiresAt)
  const remaining = expires - Date.now()
  if (!Number.isFinite(remaining) || remaining <= 0) return invalid()
  const length = range ? range.end - range.start + 1 : source.bytes
  const response = await fetch(grant.url, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(Math.min(remaining, 30000)),
    headers: {
      'Accept-Encoding': 'identity',
      ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}),
    },
  }).catch(invalid)
  if (!validHeaders(response, source, range, length)) {
    await response.body?.cancel().catch(() => undefined)
    return invalid()
  }
  return checkedBody(response, length, source, expires)
}

async function checkedBody(response: Response, length: number, source: PreviewSource, expires: number) {
  const data = await readBoundedResponseBytes(response, length)
  if (!data || data.length !== length || Date.now() >= expires) return invalid()
  if (length === source.bytes && sha256Hex(data) !== source.sha256) return invalid()
  return data
}

export async function readPreview(input: ReadInput) {
  const { source, range } = input
  const matches = formats.get(source.contentType)
  if (!controlledGrant(input) || !matches || source.bytes < 12) return invalid()
  // A seek may omit the file signature. Inspect just the prefix under the same version grant.
  if (range && (range.start !== 0 || range.end < 11)) {
    const head = await readBytes(input, { start: 0, end: 11 })
    if (!matches(head)) return invalid()
    return readBytes(input, range)
  }
  const data = await readBytes(input, range)
  if (!matches(data)) return invalid()
  return data
}
