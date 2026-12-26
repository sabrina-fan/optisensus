import { isIdentifier } from './access-policy.js'
import { isRecord } from './mp-005-contract.js'
import { BookError } from './books/errors.js'

import type { BookGallery } from './books/studio-gallery.js'
type Selection = BookGallery['selection']
type FileLink = BookGallery['files'][number]
function invalid(): never {
  throw new BookError('BOOK_STYLE_INVALID', '请选择当前项目的图鉴和有效素材版本。')
}
function version(n: unknown) {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) invalid()
  return n
}
function selection(raw: unknown): Selection | null {
  if (raw === null) return null
  if (!isRecord(raw)) invalid()
  const { kind, entryId } = raw
  const count = Object.keys(raw).length
  if (count === 2 && kind === 'reference' && isIdentifier(entryId)) return { kind, entryId }
  if (count !== 3) invalid()
  return versionedSelection(raw)
}
function versionedSelection(raw: Record<string, unknown>): Selection {
  const { kind, taskId, itemKey, templateId, clipId } = raw
  if (kind === 'task' && isIdentifier(taskId) && isIdentifier(itemKey)) return { kind, taskId, itemKey }
  if (kind === 'template' && isIdentifier(templateId))
    return { kind, templateId, version: version(raw.version) }
  if (kind === 'history' && isIdentifier(clipId)) return { kind, clipId, version: version(raw.version) }
  invalid()
}
function file(raw: unknown): FileLink {
  if (!isRecord(raw) || Object.keys(raw).length !== 4) invalid()
  const { entryId, kind, assetId, versionId } = raw
  if (!isIdentifier(assetId) || !isIdentifier(versionId) || !isIdentifier(entryId)) invalid()
  if (kind !== 'source' && kind !== 'guide' && kind !== 'poster' && kind !== 'preview') invalid()
  return { entryId, kind, assetId, versionId }
}
export function galleryPatch(raw: unknown, project?: string): BookGallery | null {
  if (raw === null) return null
  if (!isRecord(raw) || Object.keys(raw).length !== 3 || !isIdentifier(raw.projectId)) invalid()
  if (project && project !== raw.projectId) invalid()
  const files = parseFiles(raw.files)
  const selected = selection(raw.selection)
  if (!selected && !files.length) return null
  return { projectId: raw.projectId, selection: selected, files }
}
function parseFiles(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 18) invalid()
  const files = raw.map(file)
  const keys = files.map((f) => JSON.stringify([f.entryId, f.kind === 'poster' ? 'preview' : f.kind]))
  if (new Set(keys).size !== files.length) invalid()
  return files
}
