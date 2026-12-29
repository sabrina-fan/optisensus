import type { BundleResource, BundleSummary } from '../../../lib/bundles.ts'
import { asRecord, type JsonRecord } from '../../../lib/identity-client.ts'

export function isRemake(row: BundleSummary) {
  return row.source === 'ic' && row.kind === 'ic-remake' && row.visibility !== 'personal'
}

function invalid(): never {
  throw new Error('工程缺少镜头或映射不一致，请检查资料版本。')
}

function frame(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : invalid()
}

function sceneOf(value: unknown, mapped: unknown) {
  const scene = asRecord(value)
  const shot = asRecord(mapped)
  if (!scene || !shot || typeof scene.heading !== 'string' || typeof scene.body !== 'string') invalid()
  const start = frame(shot.start)
  const end = frame(shot.end)
  if (end <= start) invalid()
  return {
    source: scene,
    start,
    end,
    camera: typeof shot.camera === 'string' ? shot.camera : '',
    heading: scene.heading,
    body: scene.body,
    narration: typeof scene.narration === 'string' ? scene.narration : '',
  }
}

function documentOf(value: unknown) {
  return asRecord(value) ?? invalid()
}

export function readProject(row: BundleResource) {
  if (!isRemake(row)) invalid()
  const docs = documentOf(row.payload.documents)
  const canvas = documentOf(docs['canvas.json'])
  const map = documentOf(docs['remake-map.json'])
  const review = documentOf(docs['remake-review.json'])
  const shots = map.shots
  if (!Array.isArray(shots) || !Array.isArray(canvas.scenes)) invalid()
  if (!shots.length || shots.length !== canvas.scenes.length || map.hash !== canvas.referenceHash) invalid()
  const scenes = canvas.scenes.map((s: unknown, i: number) => sceneOf(s, shots[i]))
  return { row, docs, canvas, review, map, scenes }
}

export type Project = ReturnType<typeof readProject>
export type Field = 'heading' | 'body' | 'narration'

export function editedPayload(project: Project): JsonRecord {
  const scenes = project.scenes.map(({ source, heading, body, narration }) => ({
    ...source,
    heading,
    body,
    ...(narration || typeof source.narration === 'string' ? { narration } : {}),
  }))
  const canvas = { ...project.canvas, scenes }
  return { ...project.row.payload, documents: { ...project.docs, 'canvas.json': canvas } }
}
