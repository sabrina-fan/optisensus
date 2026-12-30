import { exportCanvasArchive, listCanvases } from '../../canvas-archive-client.ts'
import type {
  CanvasArchiveExportValue,
  CanvasExportPackage,
  CanvasProjectSummary,
  CanvasResult,
} from '../../canvas-archive-types.ts'
import { invalidResponse, networkFailure, sha256Hex } from '../../canvas-archive-wire.ts'
import { rejected, validPackage } from './canvas-package-format.ts'
import { archive } from './board-zip.ts'
import { sourceActor } from './canvas-access.ts'
import { readZipEntry, ZipReadError } from '../../zip-reader.ts'
import type { WorkbenchDetail } from '../../workbench-model.ts'

type Selected = Pick<CanvasProjectSummary, 'id' | 'version'>
type Contents = {
  projects: CanvasExportPackage['projects']
  entries: Map<string, Uint8Array<ArrayBuffer>>
  bytes: number
}

const limit = 64 * 1024 * 1024
const maxEntries = 10_000
const manifestName = 'projects.json'

function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9._:-]{1,128}$/u.test(id) && id !== '.' && id !== '..'
}

function selectionOf(items: readonly Selected[]) {
  if (!Array.isArray(items as unknown) || !items.length) return
  const selected = new Map<string, number>()
  for (const item of items) {
    const id = item?.id
    if (!validId(id)) return
    if (!Number.isSafeInteger(item.version) || item.version < 1 || selected.has(id)) return
    selected.set(id, item.version)
  }
  return selected
}

function overLimit(): never {
  throw new ZipReadError('too-large', '画布归档超过大小或数量上限')
}

function invalid(): never {
  throw new ZipReadError('unreadable', '画布归档与所选项目或媒体不符')
}

function addEntry(contents: Contents, path: string, data: Uint8Array<ArrayBuffer>) {
  contents.bytes += 76 + 2 * path.length + data.length
  if (contents.bytes > limit || contents.entries.size >= maxEntries) overLimit()
  contents.entries.set(path, data)
}

async function readProject(bytes: Uint8Array, id: string) {
  const data = await readZipEntry(bytes, manifestName, limit)
  if (!data) invalid()
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
  if (!validPackage(value) || value.projects.length !== 1) invalid()
  const entry = value.projects[0]
  if (!entry || entry.project.id !== id) invalid()
  return entry
}

function targetPath(index: number, source: string) {
  const suffix = /\.[a-z0-9]+$/iu.exec(source)?.[0] ?? '.bin'
  return 'files/' + index + suffix
}

async function appendProject(contents: Contents, blob: Blob, id: string) {
  if (blob.size > limit) overLimit()
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const entry = await readProject(bytes, id)
  const sources = new Set([manifestName])
  for (const file of entry.files) {
    if (sources.has(file.path) || !file.sha256) invalid()
    sources.add(file.path)
    if (file.bytes > limit - contents.bytes) overLimit()
    const data = await readZipEntry(bytes, file.path, file.bytes)
    if (!data || data.length !== file.bytes || (await sha256Hex(data)) !== file.sha256) invalid()
    file.path = targetPath(contents.entries.size, file.path)
    addEntry(contents, file.path, new Uint8Array(data))
  }
  contents.projects.push(entry)
}

function changed() {
  return rejected('CANVAS_VERSION_CONFLICT', '画布版本已变化，请刷新后重新选择', 409)
}

function noAccess() {
  return rejected('CANVAS_ACCESS_CHANGED', '账号或画布权限已变更，请重新打开工作空间', 403)
}

async function checkVersions(workspace: string, selected: Map<string, number>) {
  const list = await listCanvases(workspace)
  if (!list.ok) return list
  const active = list.value.filter((item) => item.status === 'active' && item.deletedAt === null)
  const versions = new Map(active.map((item) => [item.id, item.version]))
  for (const [id, version] of selected) if (versions.get(id) !== version) return changed()
  return undefined
}

function assemble(contents: Contents) {
  const manifest: CanvasExportPackage = {
    app: 'infinite-canvas',
    version: 3,
    exportedAt: new Date().toISOString(),
    projects: contents.projects,
  }
  addEntry(contents, manifestName, new TextEncoder().encode(JSON.stringify(manifest)))
  return archive(contents.entries)
}

async function collect(scope: WorkbenchDetail, selected: Map<string, number>, signal: AbortSignal) {
  const actor = await sourceActor(scope, signal, false)
  if (!actor) return noAccess()
  const contents: Contents = { projects: [], entries: new Map(), bytes: 22 }
  for (const [id, version] of selected) {
    signal.throwIfAborted()
    const result = await exportCanvasArchive(scope.workspace.id, id)
    if (!result.ok) return result
    if (result.value.version !== String(version)) return changed()
    await appendProject(contents, result.value.blob, id)
  }
  const blob = assemble(contents)
  const stale = await checkVersions(scope.workspace.id, selected)
  if (stale) return stale
  if ((await sourceActor(scope, signal, false)) !== actor) return noAccess()
  return { ok: true as const, value: { blob, fileName: 'canvases.zip' } }
}

function archiveFailure(error: unknown, signal: AbortSignal) {
  if (signal.aborted) return rejected('CANVAS_ARCHIVE_CANCELLED', '已取消画布导出', 0)
  if (error instanceof ZipReadError && error.kind === 'too-large') {
    return rejected('CANVAS_ARCHIVE_TOO_LARGE', '画布归档超过大小或数量上限', 413)
  }
  if (error instanceof ZipReadError || error instanceof SyntaxError) return invalidResponse(200)
  return networkFailure()
}

export async function exportCanvasSelectionArchive(
  detail: WorkbenchDetail,
  items: readonly Selected[],
  signal = new AbortController().signal,
): Promise<CanvasResult<CanvasArchiveExportValue>> {
  const selected = selectionOf(items)
  if (detail?.workbench !== 'ic' || !detail.workspace?.id || !selected) {
    return rejected('INVALID_CANVAS_INPUT', '请核对工作空间、所选画布和版本')
  }
  try {
    return await collect({ ...detail, workspace: { ...detail.workspace } }, selected, signal)
  } catch (error) {
    return archiveFailure(error, signal)
  }
}
