import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { CatalogFile, CatalogUnit } from './catalog-types.ts'
import { jsonCredentialBearing, textCredentialBearing } from './credential-rules.ts'
import { sqliteMainTables } from './local-sqlite.ts'
import type { MigrationSourceKind, MigrationWorkbench } from './types.ts'
import { isRecord, isSensitiveFileName, sha256 } from './util.ts'
import { readZip, ZipReadError } from './zip.ts'

const MEDIA = new Set(['mp4', 'mov', 'webm', 'mkv', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'mp3', 'wav', 'm4a'])
const JM_AUXILIARY = new Set([
  '编辑草稿.json',
  '编辑草稿历史.jsonl',
  '文案识别校对.json',
  '提取文案.txt',
  'archive.json',
  'settings.json',
])
const WORKBENCH_BY_KIND: Readonly<Partial<Record<MigrationSourceKind, MigrationWorkbench>>> = {
  'ic-zip': 'ic',
  'ic-sqlite': 'ic',
  'ic-personal-zip': 'ic',
  'cy-book-dir': 'cy',
  'cy-studio-project': 'cy',
  'cy-job': 'cy',
  'jm-task': 'jm',
  'jm-library': 'jm',
  'jm-output': 'jm',
  'jm-auxiliary': 'jm',
  'script-video': 'script-video',
  'popost-zip': 'popost',
  'popost-media': 'popost',
  'remake-zip': 'remake',
  'remake-media': 'remake',
}

export type JsonCatalog = ReadonlyMap<string, unknown>
export type Candidate = {
  directories: string[]
  kind: MigrationSourceKind
  manifest: CatalogFile | null
}

function unitId(kind: string, files: readonly CatalogFile[]): string {
  return `unit_${sha256(
    `${kind}\u0000${files
      .map((file) => file.sourceKey)
      .sort()
      .join('\u0000')}`,
  ).slice(0, 24)}`
}

function workbenchOf(kind: MigrationSourceKind): MigrationWorkbench {
  return WORKBENCH_BY_KIND[kind] ?? 'unknown'
}

export function filesUnder(directory: string, files: readonly CatalogFile[]): CatalogFile[] {
  const prefix = directory.endsWith(sep) ? directory : `${directory}${sep}`
  return files.filter((file) => file.absolutePath === directory || file.absolutePath.startsWith(prefix))
}

export function makeUnit(
  kind: MigrationSourceKind,
  files: readonly CatalogFile[],
  directory: string | null,
  manifest: CatalogFile | null,
): CatalogUnit {
  return {
    id: unitId(kind, files),
    kind,
    workbench: workbenchOf(kind),
    directory,
    manifest,
    files,
    credentialBearing: files.some((file) => file.credentialBearing),
  }
}

function manifestObject(parsed: JsonCatalog, file: CatalogFile): Record<string, unknown> | null {
  const value = parsed.get(file.sourceKey)
  return isRecord(value) ? value : null
}

type ManifestCandidate =
  | { readonly taskId: string; readonly directory: string; readonly manifest: CatalogFile }
  | { readonly kind: MigrationSourceKind; readonly directory: string; readonly manifest: CatalogFile }
  | null

function taskCandidate(file: CatalogFile, object: Record<string, unknown> | null): ManifestCandidate {
  if (object !== null && typeof object.id === 'string' && Array.isArray(object.segments))
    return { taskId: object.id, directory: dirname(file.absolutePath), manifest: file }
  return null
}

function libraryCandidate(file: CatalogFile, object: Record<string, unknown>): ManifestCandidate {
  if (!isRecord(object.assets)) return null
  if ('person' in object.assets || 'voice' in object.assets)
    return { kind: 'jm-library', directory: dirname(file.absolutePath), manifest: file }
  return null
}

function projectCandidate(file: CatalogFile, object: Record<string, unknown>): ManifestCandidate {
  const directory = dirname(file.absolutePath)
  if (isRecord(object.project) && Array.isArray(object.project.nodes))
    return { kind: 'script-video', directory, manifest: file }
  if ('module' in object || ('composition' in object && 'assets' in object))
    return { kind: 'cy-studio-project', directory, manifest: file }
  return null
}

function manifestCandidate(file: CatalogFile, object: Record<string, unknown> | null): ManifestCandidate {
  if (file.name === 'task.json') return taskCandidate(file, object)
  if (object === null) return null
  if (file.name === 'job.json')
    return { kind: 'cy-job', directory: dirname(file.absolutePath), manifest: file }
  if (file.name === 'template.json') return libraryCandidate(file, object)
  if (file.name !== 'project.json') return null
  return projectCandidate(file, object)
}

function groupByDirectory(files: readonly CatalogFile[]): Map<string, CatalogFile[]> {
  const byDirectory = new Map<string, CatalogFile[]>()
  for (const file of files) {
    const parent = dirname(file.absolutePath)
    const current = byDirectory.get(parent) ?? []
    current.push(file)
    byDirectory.set(parent, current)
  }
  return byDirectory
}

function bookDirectoryCandidate(directory: string, entries: readonly CatalogFile[]): Candidate | null {
  const names = new Set(entries.map((entry) => entry.name))
  const bookLike = names.has('book.json') || (names.has('pages.json') && names.has('source.pdf'))
  const studioPath =
    directory.includes(`${sep}.book-studio${sep}`) || directory.endsWith(`${sep}.book-studio`)
  if (!bookLike && !studioPath) return null
  const manifest =
    entries.find((entry) => entry.name === 'book.json') ??
    entries.find((entry) => entry.name === 'pages.json') ??
    null
  return { directories: [directory], kind: 'cy-book-dir', manifest }
}

function bookCandidates(files: readonly CatalogFile[]): Candidate[] {
  const result: Candidate[] = []
  for (const [directory, entries] of groupByDirectory(files)) {
    const candidate = bookDirectoryCandidate(directory, entries)
    if (candidate !== null) result.push(candidate)
  }
  return result
}

function studioCandidates(files: readonly CatalogFile[], known: ReadonlySet<string>): Candidate[] {
  const marker = '.book-studio'
  const directories = new Set<string>()
  for (const file of files) {
    const index = file.absolutePath.lastIndexOf(marker)
    if (index < 0) continue
    const end = index + marker.length
    const start = file.absolutePath.lastIndexOf(sep, index) + 1
    directories.add(file.absolutePath.slice(0, start) + file.absolutePath.slice(start, end))
  }
  const result: Candidate[] = []
  for (const directory of directories) {
    if (known.has(directory)) continue
    const entries = filesUnder(directory, files)
    const manifest =
      entries.find((entry) => entry.name === 'book.json') ??
      entries.find((entry) => entry.name === 'pages.json') ??
      null
    result.push({ directories: [directory], kind: 'cy-book-dir', manifest })
  }
  return result
}

export function candidatesOf(files: readonly CatalogFile[], parsed: JsonCatalog): Candidate[] {
  const result: Candidate[] = []
  const taskGroups = new Map<string, { directories: string[]; manifest: CatalogFile }>()
  for (const file of files) {
    const candidate = manifestCandidate(file, manifestObject(parsed, file))
    if (candidate === null) continue
    if ('taskId' in candidate) {
      const group = taskGroups.get(candidate.taskId) ?? {
        directories: [],
        manifest: candidate.manifest,
      }
      group.directories.push(candidate.directory)
      taskGroups.set(candidate.taskId, group)
      continue
    }
    result.push({
      directories: [candidate.directory],
      kind: candidate.kind,
      manifest: candidate.manifest,
    })
  }
  for (const group of taskGroups.values()) {
    result.push({ directories: group.directories, kind: 'jm-task', manifest: group.manifest })
  }
  result.push(...bookCandidates(files))
  const knownDirectories = new Set(result.flatMap((candidate) => candidate.directories))
  result.push(...studioCandidates(files, knownDirectories))
  return result.sort(
    (left, right) => (right.directories[0]?.length ?? 0) - (left.directories[0]?.length ?? 0),
  )
}

export async function isSqlite(file: CatalogFile, data: Buffer): Promise<boolean> {
  if (data.subarray(0, 16).toString('ascii') !== 'SQLite format 3\u0000') return false
  if (file.rejectedCode !== null) return false
  const temporary = await mkdtemp(join(tmpdir(), 'optisensus-original-migration-sqlite-'))
  try {
    const copy = join(temporary, 'source.sqlite')
    await writeFile(copy, data, { mode: 0o600, flag: 'wx' })
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      const names = sqliteMainTables(db)
      return names.has('canvas_projects') && names.has('creative_workflows')
    } finally {
      db.close()
    }
  } catch {
    return false
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

function personalZip(members: Map<string, Buffer>): boolean {
  const data = members.get('assets.json')
  if (data === undefined) return false
  try {
    const parsed = JSON.parse(data.toString('utf8')) as unknown
    return (
      isRecord(parsed) &&
      parsed.app === 'infinite-canvas' &&
      parsed.version === 1 &&
      Array.isArray(parsed.assets) &&
      Array.isArray(parsed.files)
    )
  } catch {
    return false
  }
}

function zipKind(members: Map<string, Buffer>): MigrationSourceKind {
  if (personalZip(members)) return 'ic-personal-zip'
  if (members.has('projects.json')) return 'ic-zip'
  if (members.has('project/data.json')) return 'cy-book-dir'
  if (members.has('social-studio-project.json')) return 'popost-zip'
  if (members.has('video.json')) {
    return members.has('remake-map.json') || members.has('remake-review.json') ? 'remake-zip' : 'popost-zip'
  }
  return 'raw-file'
}

function memberCredentialBearing(name: string, data: Buffer): boolean {
  if (isSensitiveFileName(basename(name))) return true
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : 'none'
  if (
    ['json', 'jsonl', 'txt', 'log', 'yaml', 'yml', 'ini', 'cfg', 'conf'].includes(extension) &&
    textCredentialBearing(data)
  )
    return true
  if (!name.endsWith('.json')) return false
  try {
    return jsonCredentialBearing(JSON.parse(data.toString('utf8')) as unknown)
  } catch {
    return false
  }
}

function zipCredentialBearing(members: Map<string, Buffer>): boolean {
  for (const [name, data] of members) if (memberCredentialBearing(name, data)) return true
  return false
}

export async function zipUnit(file: CatalogFile, data: Buffer): Promise<CatalogUnit> {
  try {
    const members = readZip(data)
    const kind = zipKind(members)
    const credentialBearing = zipCredentialBearing(members)
    const classified = { ...file, kind, credentialBearing }
    return makeUnit(kind, [classified], null, classified)
  } catch (error) {
    const code = error instanceof ZipReadError ? error.code : 'ARCHIVE_INVALID'
    const rejected = { ...file, rejectedCode: code }
    return makeUnit('raw-file', [rejected], null, rejected)
  }
}

export function standaloneKind(file: CatalogFile): MigrationSourceKind {
  if (JM_AUXILIARY.has(file.name) || /^(?:统一保存前备份|镜头优化前备份|第\d+段口播检查)/u.test(file.name)) {
    return 'jm-auxiliary'
  }
  const path = file.absolutePath.toLowerCase()
  if (MEDIA.has(file.extension) && path.includes('/jm-output/')) return 'jm-output'
  if (MEDIA.has(file.extension) && path.includes('popost')) return 'popost-media'
  if (MEDIA.has(file.extension) && path.includes('remake')) return 'remake-media'
  return 'raw-file'
}
