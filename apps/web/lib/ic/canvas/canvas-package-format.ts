import type {
  CanvasExportPackage,
  CanvasPackageImport,
  CanvasPackageSelection,
  CanvasProject,
} from '../../canvas-archive-types.ts'
import { asRecord, isCanvasDocument } from '../../canvas-archive-wire.ts'

export function rejected(code: string, message: string, status = 400) {
  return { ok: false as const, error: { code, message, status } }
}

function validPath(path: unknown) {
  if (typeof path !== 'string' || path.includes('\\') || /^[a-z]:/iu.test(path)) return false
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}

function validMedia(value: unknown) {
  const file = asRecord(value)
  if (!file || typeof file.storageKey !== 'string' || typeof file.mimeType !== 'string') return false
  if (!validPath(file.path) || typeof file.bytes !== 'number' || !Number.isSafeInteger(file.bytes))
    return false
  return file.bytes >= 0 && (file.sha256 === undefined || validDigest(file.sha256))
}

function validDigest(value: unknown) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
}

function timestamp(value: unknown) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value) &&
    Number.isFinite(Date.parse(value))
  )
}

function packageEntry(value: unknown) {
  const entry = asRecord(value)
  const project = asRecord(entry?.project)
  if (!project || typeof project.id !== 'string' || typeof project.title !== 'string') return false
  if (!timestamp(project.createdAt) || !timestamp(project.updatedAt)) return false
  if (!Array.isArray(entry?.files) || !entry.files.every(validMedia)) return false
  return isCanvasDocument({ ...project, edges: project.connections, media: entry.files })
}

export function validPackage(value: unknown): value is CanvasExportPackage {
  const data = asRecord(value)
  if (data?.app !== 'infinite-canvas' || data.version !== 3) return false
  if (!timestamp(data.exportedAt)) return false
  return Array.isArray(data.projects) && data.projects.every(packageEntry)
}

export function sameSelection(
  value: CanvasExportPackage,
  selection: { projectIds: readonly string[] | undefined; exportedAt: string | undefined },
) {
  const { projectIds, exportedAt } = selection
  if (exportedAt !== undefined && exportedAt !== value.exportedAt) return false
  const ids = value.projects.map(({ project }) => project.id)
  if (new Set(ids).size !== ids.length) return false
  if (projectIds === undefined) return true
  return ids.length === projectIds.length && ids.every((id, index) => id === projectIds[index])
}

export function matchesImport(
  canvases: readonly CanvasProject[],
  sources: readonly { id: string; title: string }[],
) {
  if (canvases.length !== sources.length) return false
  const occupied = new Set(sources.map((source) => source.id))
  for (const [index, canvas] of canvases.entries()) {
    if (!canvas.id || occupied.has(canvas.id) || canvas.name !== sources[index]?.title) return false
    if (canvas.version !== 1 || canvas.status !== 'active' || canvas.deletedAt !== null) return false
    occupied.add(canvas.id)
  }
  return true
}

export function exportSelection(selection: CanvasPackageSelection) {
  if (!asRecord(selection) || (selection.projectIds !== undefined && !Array.isArray(selection.projectIds)))
    return
  const { exportedAt } = selection
  const projectIds = selection.projectIds?.slice()
  if (projectIds?.some((id) => typeof id !== 'string')) return
  if (exportedAt !== undefined && !timestamp(exportedAt)) return
  return { projectIds, exportedAt }
}

function sourceOf(item: unknown) {
  const entry = asRecord(item)
  const project = asRecord(entry?.project)
  if (!Array.isArray(entry?.files)) return
  if (typeof project?.id !== 'string' || typeof project.title !== 'string') return
  return { id: project.id, title: project.title }
}

export function importRequest(input: CanvasPackageImport) {
  try {
    const { package: manifest, mediaDigests, requestId } = input
    if (manifest.app !== 'infinite-canvas' || manifest.version !== 3 || !Array.isArray(manifest.projects))
      return
    const sources = []
    for (const item of manifest.projects) {
      const source = sourceOf(item)
      if (!source) return
      sources.push(source)
    }
    return { sources, body: JSON.stringify({ package: manifest, mediaDigests, requestId }) }
  } catch {
    return
  }
}
