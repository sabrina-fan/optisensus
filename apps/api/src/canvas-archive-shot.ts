import { isDeepStrictEqual } from 'node:util'
import { inflateSync } from 'node:zlib'
import type { CanvasDocument, CanvasMediaSummary, CanvasNode, CanvasJsonObject } from './canvas/index.ts'
import { isRecord } from './imports/util.ts'
import { crc32 } from './imports/crc.ts'

const prefix = 'data:image/png;base64,'
const maxDataUrl = 12 * 1024 * 1024
const signature = Buffer.from('89504e470d0a1a0a', 'hex')

function chunk(data: Buffer, offset: number, kind: string) {
  if (offset + 12 > data.length) return
  const end = offset + 8 + data.readUInt32BE(offset)
  if (end + 4 > data.length || !data.subarray(offset + 4, offset + 8).equals(Buffer.from(kind))) return
  if (crc32(data.subarray(offset + 4, end)) !== data.readUInt32BE(end)) return
  return data.subarray(offset + 8, end)
}

// IC-005 canvas-png writes a single RGBA8 stream with Sub-filtered scanlines.
function validHeader(data: Buffer, width: number, height: number) {
  if (!data.subarray(0, 8).equals(signature)) return false
  const header = chunk(data, 8, 'IHDR')
  if (header?.length !== 13 || header.readUInt32BE(0) !== width || header.readUInt32BE(4) !== height)
    return false
  if (!header.subarray(8).equals(Buffer.from([8, 6, 0, 0, 0]))) return false
  return true
}

function validPixels(data: Buffer, width: number, height: number) {
  if (!validHeader(data, width, height)) return false
  const stream = chunk(data, 33, 'IDAT')
  if (!stream || data.length !== 57 + stream.length || chunk(data, 45 + stream.length, 'IEND')?.length !== 0)
    return false
  return subFilteredRows(stream, width, height)
}

function subFilteredRows(stream: Buffer, width: number, height: number) {
  const stride = 1 + width * 4
  const size = stride * height
  try {
    const rows = inflateSync(stream, { maxOutputLength: size })
    if (rows.length !== size) return false
    for (let i = 0; i < size; i += stride) if (rows[i] !== 1) return false
    return true
  } catch {
    return false
  }
}

function cameraMatches(project: Record<string, unknown>, meta: CanvasJsonObject) {
  const camera = meta.sourceCamera
  if (!isRecord(camera) || typeof meta.cameraId !== 'string' || camera.id !== meta.cameraId) return false
  if (camera.name !== meta.cameraName || camera.aspectRatio !== meta.cameraAspectRatio) return false
  // An older shot keeps its original camera even if the user has since edited it.
  if (meta.sourceDirectorRevision !== project.revision) return true
  if (!Array.isArray(project.cameras) || typeof meta.cameraIndex !== 'number') return false
  return isDeepStrictEqual(project.cameras[meta.cameraIndex - 1], camera)
}

function revisionMatches(project: Record<string, unknown>, meta: CanvasJsonObject) {
  const revision = meta.sourceDirectorRevision
  if (meta.sourceDirectorSchema !== 'optisensus.director/1' || meta.sourceDirectorVersion !== 1) return false
  return (
    typeof revision === 'number' &&
    Number.isSafeInteger(revision) &&
    revision >= 1 &&
    typeof project.revision === 'number' &&
    revision <= project.revision
  )
}

function fromDirector(doc: CanvasDocument, shot: CanvasNode) {
  const meta = shot.metadata
  const source = doc.nodes.find((n) => n.id === meta.sourceNodeId && n.type === 'director')
  const project = source?.metadata.directorProject
  if (!source || !isRecord(project) || !revisionMatches(project, meta) || !cameraMatches(project, meta))
    return false
  if (meta.sourceStorageKey !== undefined && meta.sourceStorageKey !== source.metadata.storageKey)
    return false
  if (
    meta.assetReference !== undefined &&
    !isDeepStrictEqual(meta.assetReference, source.metadata.assetReference)
  )
    return false
  return doc.edges.some(
    (edge) => edge.fromNodeId === source.id && edge.toNodeId === shot.id && edge.toPortId === 'in',
  )
}

function isShot(shot: CanvasNode, serial: string, media: CanvasMediaSummary) {
  const meta = shot.metadata
  return (
    shot.type === 'image' &&
    shot.id === 'director-shot-' + serial &&
    meta.captureId === 'cap-' + serial &&
    meta.status === 'success' &&
    meta.derivedKind === 'director-capture' &&
    meta.bytes === media.bytes &&
    meta.sha256 === media.sha256 &&
    meta.mimeType === media.mimeType
  )
}

function decode(dataUrl: unknown, bytes: number) {
  if (typeof dataUrl !== 'string' || dataUrl.length > maxDataUrl || !dataUrl.startsWith(prefix)) return
  if (bytes < 1 || dataUrl.length !== prefix.length + 4 * Math.ceil(bytes / 3)) return
  const encoded = dataUrl.slice(prefix.length)
  const data = Buffer.from(encoded, 'base64')
  return data.length === bytes && data.toString('base64') === encoded ? data : undefined
}

function validShotSize(w: number, h: number, aspectRatio: unknown) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) return false
  // The wide preset is the only IC-005 capture above the legacy pixel budget.
  return w * h <= 1280 * 960 || (w === 1908 && h === 802 && aspectRatio === '1908:802')
}

function pixels(meta: CanvasJsonObject, bytes: number) {
  const { naturalWidth: w, naturalHeight: h } = meta
  if (typeof w !== 'number' || typeof h !== 'number' || !validShotSize(w, h, meta.cameraAspectRatio)) return
  const data = decode(meta.dataUrl, bytes)
  return data && validPixels(data, w, h) ? data : undefined
}

export function directorShot(doc: CanvasDocument, media: CanvasMediaSummary): Buffer | undefined {
  const serial = /^director:shot-([1-9]\d{0,15})$/u.exec(media.storageKey)?.[1]
  if (
    !serial ||
    media.path !== 'director/shots/director-shot-' + serial + '.png' ||
    media.mimeType !== 'image/png'
  )
    return
  const matches = doc.nodes.filter((n) => n.metadata.storageKey === media.storageKey)
  const shot = matches[0]
  if (matches.length !== 1 || !shot || !isShot(shot, serial, media) || !fromDirector(doc, shot)) return
  return pixels(shot.metadata, media.bytes)
}
