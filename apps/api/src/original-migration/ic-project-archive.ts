import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { ImportsStore } from '../imports-store.ts'
import { validAsset } from '../imports/bundle-files.ts'
import type { CatalogFile } from './catalog-types.ts'
import { referenceDigest } from './adapter-util.ts'
import { isRecord, recordArray, safeFieldPath, sha256, type JsonRecord } from './util.ts'
import { readZip } from './zip.ts'

export type Entry = Awaited<ReturnType<ImportsStore['bundles']['item']>>
export type Archive = Awaited<ReturnType<typeof inspectProject>>
const media = /\.(?:png|jpe?g|webp|wav|mp4)$/iu
function document(members: Map<string, Buffer>, name: string): JsonRecord {
  const bytes = members.get(name + '.json')
  if (!bytes) return {}
  const doc: unknown = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''))
  if (!isRecord(doc)) throw new Error('IC_DOCUMENT_INVALID')
  return doc
}
function unknownFields(prefix: string, doc: JsonRecord, used: string[] = []) {
  return Object.keys(doc)
    .filter((k) => !used.includes(k))
    .map((k) => safeFieldPath(prefix + '.' + k))
}
function validShot(shot: JsonRecord) {
  const { start, end } = shot
  return (
    typeof start === 'number' &&
    Number.isSafeInteger(start) &&
    start >= 0 &&
    typeof end === 'number' &&
    Number.isSafeInteger(end) &&
    end > start
  )
}
function validMap(canvas: JsonRecord, map: JsonRecord, count: number) {
  const shots = recordArray(map.shots)
  return (
    typeof map.hash === 'string' &&
    /^[a-f0-9]{64}$/u.test(map.hash) &&
    map.hash === canvas.referenceHash &&
    Array.isArray(map.shots) &&
    map.shots.length === count &&
    shots.length === count &&
    shots.every(validShot)
  )
}
function validScenes(canvas: JsonRecord) {
  const scenes = recordArray(canvas.scenes)
  return (
    Array.isArray(canvas.scenes) &&
    scenes.length > 0 &&
    scenes.length === canvas.scenes.length &&
    scenes.every((s) => typeof s.heading === 'string' && typeof s.body === 'string')
  )
}
function requiredFiles(kind: string, canvas: JsonRecord, video: JsonRecord, graphic: JsonRecord) {
  const required: unknown[] = ['canvas.json']
  if (kind === 'ic-pages')
    return [...required, 'social-studio-project.json', ...recordArray(graphic.pages).map((p) => p.htmlPath)]
  if (kind === 'ic-remake') required.push('remake-map.json', 'remake-review.json')
  required.push('video.json', ...recordArray(video.materials).map((m) => m.file))
  for (const file of recordArray(canvas.files))
    if (typeof file.visual === 'string') required.push('assets/' + file.visual)
  return required
}
function validStructure(
  kind: string,
  canvas: JsonRecord,
  map: JsonRecord,
  graphic: JsonRecord,
  count: number,
) {
  if (!validScenes(canvas)) return false
  if (kind === 'ic-remake') return validMap(canvas, map, count)
  if (kind === 'ic-pages')
    return (
      Array.isArray(graphic.pages) &&
      graphic.pages.length === count &&
      recordArray(graphic.pages).length === count
    )
  return true
}

export async function inspectProject(file: CatalogFile) {
  const data = await readFile(file.absolutePath)
  if (sha256(data) !== file.digest) throw new Error('IC_SOURCE_CHANGED')
  const members = readZip(data)
  const canvas = document(members, 'canvas')
  const video = document(members, 'video')
  const graphic = document(members, 'social-studio-project')
  const map = document(members, 'remake-map')
  const review = document(members, 'remake-review')
  const remake = file.kind === 'remake-zip'
  const kind = remake ? 'ic-remake' : members.has('social-studio-project.json') ? 'ic-pages' : 'ic-popost'
  const scenes = recordArray(canvas.scenes)
  const missing = requiredFiles(kind, canvas, video, graphic)
    .filter((name) => typeof name !== 'string' || !members.has(name))
    .map((name) => referenceDigest(String(name)))
  const valid = validStructure(kind, canvas, map, graphic, scenes.length)
  const metrics = {
    members: members.size,
    scenes: scenes.length,
    shots: recordArray(map.shots).length,
    pages: recordArray(graphic.pages).length,
    materials: recordArray(video.materials).length,
    segments: recordArray(video.segments).length,
    tracks: recordArray(video.tracks).length,
    media_members: [...members.keys()].filter((k) => media.test(k)).length,
  }
  const unmappedFields = [
    ...unknownFields('canvas', canvas, ['ratio', 'scenes', 'script']),
    ...unknownFields('video', video),
    ...unknownFields('graphic', graphic),
    ...unknownFields('map', map),
    ...unknownFields('review', review),
    ...new Set(scenes.flatMap((s) => unknownFields('scene', s, ['heading', 'body', 'seconds', 'narration']))),
  ]
  for (const name of members.keys())
    if (
      !media.test(name) &&
      ![
        'canvas.json',
        'video.json',
        'social-studio-project.json',
        'remake-map.json',
        'remake-review.json',
      ].includes(name)
    )
      unmappedFields.push('member_' + sha256(name).slice(0, 24))
  return { kind, canvas, video, graphic, map, review, metrics, unmappedFields, members, missing, valid }
}
export function matchesDocuments(entry: Entry, a: Archive) {
  const docs = isRecord(entry.payload) ? entry.payload.documents : null
  if (!isRecord(docs)) return false
  const expected: JsonRecord = { 'canvas.json': a.canvas }
  if (a.kind === 'ic-pages') expected['social-studio-project.json'] = a.graphic
  else expected['video.json'] = a.video
  if (a.kind === 'ic-remake')
    Object.assign(expected, { 'remake-map.json': a.map, 'remake-review.json': a.review })
  return Object.keys(expected).every((k) => isDeepStrictEqual(docs[k], expected[k]))
}
export function labelOf(entry: Entry, key: string) {
  const labels = isRecord(entry.payload) ? entry.payload.labels : null
  return isRecord(labels) && typeof labels[key] === 'string' ? labels[key] : null
}
function matchingExport(entry: Entry, a: Archive) {
  return (
    a.kind !== 'ic-remake' ||
    entry.media.some((m) => m.sha256 === a.review.fileHash && m.contentType === 'video/mp4')
  )
}
function siblings(file: CatalogFile, files: readonly CatalogFile[]) {
  const local = files.filter(
    (f) => !f.credentialBearing && !f.rejectedCode && dirname(f.absolutePath) === dirname(file.absolutePath),
  )
  return new Map(local.map((f) => [f.name, f.digest]))
}
export async function missingMedia(
  entry: Entry,
  a: Archive,
  file: CatalogFile,
  files: readonly CatalogFile[],
) {
  const missing: string[] = []
  const byName = siblings(file, files)
  const expected = new Set([...a.members.keys()].filter((k) => media.test(k)))
  for (const asset of entry.media) {
    const label = labelOf(entry, asset.key)
    if (!label || asset.visibility !== 'shared') {
      missing.push(referenceDigest(asset.key))
      continue
    }
    expected.delete(label)
    const bytes = a.members.get(label)
    const digest = bytes ? sha256(bytes) : byName.get(label)
    if (digest !== asset.sha256 || !(await validAsset(asset))) missing.push(referenceDigest(label))
  }
  for (const name of expected) missing.push(referenceDigest(name))
  if (!entry.media.length) missing.push(referenceDigest('media'))
  if (!matchingExport(entry, a)) missing.push(referenceDigest('review.fileHash'))
  return missing
}
