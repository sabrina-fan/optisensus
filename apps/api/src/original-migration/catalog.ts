import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { basename, dirname, extname, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import type { CatalogFile, CatalogResult, CatalogUnit } from './catalog-types.ts'
import { sqliteMainTables } from './local-sqlite.ts'
import type { MigrationSourceKind, MigrationWorkbench } from './types.ts'
import {
  digestJson,
  isRecord,
  isSensitiveFileName,
  isSensitiveKey,
  safeExtension,
  sha256,
  sourceKeyOf,
} from './util.ts'
import { readZip, ZipReadError } from './zip.ts'

type JsonCatalog = ReadonlyMap<string, unknown>

const MEDIA = new Set(['mp4', 'mov', 'webm', 'mkv', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'mp3', 'wav', 'm4a'])
const JM_AUXILIARY = new Set([
  '编辑草稿.json',
  '编辑草稿历史.jsonl',
  '文案识别校对.json',
  '提取文案.txt',
  'archive.json',
  'settings.json',
])

function fileExtension(name: string): string {
  const extension = extname(name).slice(1).toLowerCase()
  return /^[a-z0-9]{1,12}$/u.test(extension) ? extension : 'none'
}

function kindOfFile(name: string): MigrationSourceKind {
  return MEDIA.has(fileExtension(name)) ? 'raw-file' : 'raw-file'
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
  if (kind === 'ic-zip' || kind === 'ic-sqlite') return 'ic'
  if (kind === 'cy-book-dir' || kind === 'cy-studio-project' || kind === 'cy-job') return 'cy'
  if (kind === 'jm-task' || kind === 'jm-library' || kind === 'jm-output' || kind === 'jm-auxiliary')
    return 'jm'
  if (kind === 'script-video') return 'script-video'
  if (kind === 'popost-zip' || kind === 'popost-media') return 'popost'
  if (kind === 'remake-zip' || kind === 'remake-media') return 'remake'
  return 'unknown'
}

function jsonCredentialBearing(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(jsonCredentialBearing)
  if (!isRecord(value)) return false
  return Object.entries(value).some(([key, child]) => isSensitiveKey(key) || jsonCredentialBearing(child))
}

function textCredentialBearing(data: Buffer): boolean {
  const text = data.subarray(0, Math.min(data.length, 512 * 1024)).toString('utf8')
  return (
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u.test(text) ||
    /(?:^|\n)\s*(?:password(?:[_-]?hash)?|passwd|passphrase|token(?!s)|access[_-]?token|refresh[_-]?token|api[_-]?key|private[_-]?key|client[_-]?secret|secret|cookie|cookies|authorization|oauth|dpapi|bearer)\s*[:=]\s*\S+/iu.test(
      text,
    )
  )
}

function contentCredentialBearing(file: CatalogFile, data: Buffer, parsed: unknown): boolean {
  if (file.name === '.env' || file.name.startsWith('.env.') || isSensitiveFileName(file.name)) return true
  if (parsed !== undefined) return jsonCredentialBearing(parsed)
  if (['json', 'jsonl', 'txt', 'log', 'yaml', 'yml', 'ini', 'cfg', 'conf'].includes(file.extension)) {
    return textCredentialBearing(data)
  }
  return false
}

async function walkFile(
  absolutePath: string,
  relativePath: string,
  symbolic: boolean,
): Promise<{ file: CatalogFile; data: Buffer | null; parsed: unknown }> {
  const name = basename(absolutePath)
  const extension = safeExtension(name)
  const sourceKey = sourceKeyOf('source', relativePath)
  if (symbolic) {
    return {
      file: {
        sourceKey,
        absolutePath,
        relativePath,
        name,
        kind: 'raw-file',
        digest: sha256(`symlink\u0000${relativePath}`),
        bytes: 0,
        extension,
        credentialBearing: false,
        rejectedCode: 'SYMLINK_NOT_FOLLOWED',
      },
      data: null,
      parsed: undefined,
    }
  }
  const data = await readFile(absolutePath)
  let parsed: unknown
  if (extension === 'json') {
    try {
      parsed = JSON.parse(data.toString('utf8')) as unknown
    } catch {
      parsed = undefined
    }
  }
  const base: CatalogFile = {
    sourceKey,
    absolutePath,
    relativePath,
    name,
    kind: kindOfFile(name),
    digest: sha256(data),
    bytes: data.byteLength,
    extension,
    credentialBearing: false,
    rejectedCode: null,
  }
  return {
    file: { ...base, credentialBearing: contentCredentialBearing(base, data, parsed) },
    data,
    parsed,
  }
}

async function walkDirectory(
  root: string,
  current: string,
  output: { files: CatalogFile[]; parsed: Map<string, unknown> },
): Promise<void> {
  const entries = await readdir(current, { withFileTypes: true })
  entries.sort((left, right) => left.name.localeCompare(right.name))
  for (const entry of entries) {
    const absolutePath = resolve(current, entry.name)
    const relativePath = relative(root, absolutePath).replaceAll(sep, '/')
    if (entry.isDirectory()) {
      await walkDirectory(root, absolutePath, output)
      continue
    }
    if (!entry.isFile() && !entry.isSymbolicLink()) continue
    const scanned = await walkFile(absolutePath, relativePath, entry.isSymbolicLink())
    output.files.push(scanned.file)
    if (scanned.parsed !== undefined) output.parsed.set(scanned.file.sourceKey, scanned.parsed)
  }
}

async function collectSources(sources: readonly string[]): Promise<{
  files: CatalogFile[]
  parsed: Map<string, unknown>
}> {
  const files: CatalogFile[] = []
  const parsed = new Map<string, unknown>()
  const seen = new Set<string>()
  for (const [index, source] of sources.entries()) {
    const absolute = await realpath(resolve(source))
    const info = await lstat(absolute)
    if (info.isDirectory()) {
      const collected: { files: CatalogFile[]; parsed: Map<string, unknown> } = {
        files: [],
        parsed: new Map(),
      }
      await walkDirectory(absolute, absolute, collected)
      for (const file of collected.files) {
        if (seen.has(file.absolutePath)) continue
        seen.add(file.absolutePath)
        const sourceKey = sourceKeyOf('source', `${index}:${file.relativePath}`)
        const value = collected.parsed.get(file.sourceKey)
        files.push({ ...file, sourceKey })
        if (value !== undefined) parsed.set(sourceKey, value)
      }
      continue
    }
    const scanned = await walkFile(absolute, `${index}:${basename(absolute)}`, info.isSymbolicLink())
    if (seen.has(absolute)) continue
    seen.add(absolute)
    files.push(scanned.file)
    if (scanned.parsed !== undefined) parsed.set(scanned.file.sourceKey, scanned.parsed)
  }
  return { files, parsed }
}

function filesUnder(directory: string, files: readonly CatalogFile[]): CatalogFile[] {
  const prefix = directory.endsWith(sep) ? directory : `${directory}${sep}`
  return files.filter((file) => file.absolutePath === directory || file.absolutePath.startsWith(prefix))
}

function makeUnit(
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

type Candidate = { directories: string[]; kind: MigrationSourceKind; manifest: CatalogFile | null }

function candidatesOf(files: readonly CatalogFile[], parsed: JsonCatalog): Candidate[] {
  const result: Candidate[] = []
  const taskGroups = new Map<string, { directories: string[]; manifest: CatalogFile }>()
  for (const file of files) {
    const object = manifestObject(parsed, file)
    if (
      file.name === 'task.json' &&
      object !== null &&
      typeof object.id === 'string' &&
      Array.isArray(object.segments)
    ) {
      const current = taskGroups.get(object.id) ?? { directories: [], manifest: file }
      current.directories.push(dirname(file.absolutePath))
      taskGroups.set(object.id, current)
    } else if (file.name === 'job.json' && object !== null) {
      result.push({ directories: [dirname(file.absolutePath)], kind: 'cy-job', manifest: file })
    } else if (file.name === 'template.json' && object !== null && isRecord(object.assets)) {
      if ('person' in object.assets || 'voice' in object.assets) {
        result.push({ directories: [dirname(file.absolutePath)], kind: 'jm-library', manifest: file })
      }
    } else if (file.name === 'project.json' && object !== null) {
      if (isRecord(object.project) && Array.isArray(object.project.nodes)) {
        result.push({ directories: [dirname(file.absolutePath)], kind: 'script-video', manifest: file })
      } else if ('module' in object || ('composition' in object && 'assets' in object)) {
        result.push({ directories: [dirname(file.absolutePath)], kind: 'cy-studio-project', manifest: file })
      }
    }
  }
  for (const group of taskGroups.values()) {
    result.push({
      directories: group.directories,
      kind: 'jm-task',
      manifest: group.manifest as CatalogFile | null,
    })
  }
  const byDirectory = new Map<string, CatalogFile[]>()
  for (const file of files) {
    const parent = dirname(file.absolutePath)
    const current = byDirectory.get(parent) ?? []
    current.push(file)
    byDirectory.set(parent, current)
  }
  for (const [directory, entries] of byDirectory) {
    const names = new Set(entries.map((entry) => entry.name))
    const bookLike = names.has('book.json') || (names.has('pages.json') && names.has('source.pdf'))
    const studioPath =
      directory.includes(`${sep}.book-studio${sep}`) || directory.endsWith(`${sep}.book-studio`)
    if (bookLike || studioPath) {
      const manifest =
        entries.find((entry) => entry.name === 'book.json') ??
        entries.find((entry) => entry.name === 'pages.json') ??
        null
      result.push({ directories: [directory], kind: 'cy-book-dir', manifest })
    }
  }
  const knownDirectories = new Set(result.flatMap((candidate) => candidate.directories))
  const marker = '.book-studio'
  const studioDirectories = new Set<string>()
  for (const file of files) {
    const index = file.absolutePath.lastIndexOf(marker)
    if (index < 0) continue
    const end = index + marker.length
    const start = file.absolutePath.lastIndexOf(sep, index) + 1
    studioDirectories.add(file.absolutePath.slice(0, start) + file.absolutePath.slice(start, end))
  }
  for (const directory of studioDirectories) {
    if (knownDirectories.has(directory)) continue
    const entries = filesUnder(directory, files)
    const manifest =
      entries.find((entry) => entry.name === 'book.json') ??
      entries.find((entry) => entry.name === 'pages.json') ??
      null
    result.push({ directories: [directory], kind: 'cy-book-dir', manifest })
  }
  return result.sort(
    (left, right) => (right.directories[0]?.length ?? 0) - (left.directories[0]?.length ?? 0),
  )
}

function isSqlite(file: CatalogFile, data: Buffer): boolean {
  if (data.subarray(0, 16).toString('ascii') !== 'SQLite format 3\u0000') return false
  try {
    const url = pathToFileURL(file.absolutePath)
    url.searchParams.set('mode', 'ro')
    url.searchParams.set('immutable', '1')
    const db = new DatabaseSync(url, { readOnly: true })
    try {
      const names = sqliteMainTables(db)
      return names.has('canvas_projects') && names.has('creative_workflows')
    } finally {
      db.close()
    }
  } catch {
    return false
  }
}

function zipKind(members: Map<string, Buffer>): MigrationSourceKind {
  if (members.has('projects.json')) return 'ic-zip'
  if (members.has('project/data.json')) return 'cy-book-dir'
  if (members.has('social-studio-project.json')) return 'popost-zip'
  if (members.has('video.json')) {
    return members.has('remake-map.json') || members.has('remake-review.json') ? 'remake-zip' : 'popost-zip'
  }
  return 'raw-file'
}

function zipCredentialBearing(members: Map<string, Buffer>): boolean {
  for (const [name, data] of members) {
    if (isSensitiveFileName(basename(name))) return true
    const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : 'none'
    if (
      ['json', 'jsonl', 'txt', 'log', 'yaml', 'yml', 'ini', 'cfg', 'conf'].includes(extension) &&
      textCredentialBearing(data)
    )
      return true
    if (!name.endsWith('.json')) continue
    try {
      if (jsonCredentialBearing(JSON.parse(data.toString('utf8')) as unknown)) return true
    } catch {
      continue
    }
  }
  return false
}

async function zipUnit(file: CatalogFile, data: Buffer): Promise<CatalogUnit> {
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

function standaloneKind(file: CatalogFile): MigrationSourceKind {
  if (JM_AUXILIARY.has(file.name) || /^(?:统一保存前备份|镜头优化前备份|第\d+段口播检查)/u.test(file.name)) {
    return 'jm-auxiliary'
  }
  const path = file.absolutePath.toLowerCase()
  if (MEDIA.has(file.extension) && path.includes('/jm-output/')) return 'jm-output'
  if (MEDIA.has(file.extension) && path.includes('popost')) return 'popost-media'
  if (MEDIA.has(file.extension) && path.includes('remake')) return 'remake-media'
  return 'raw-file'
}

export async function catalogSources(sources: readonly string[]): Promise<CatalogResult> {
  const collected = await collectSources(sources)
  const claimed = new Set<string>()
  const units: CatalogUnit[] = []
  for (const candidate of candidatesOf(collected.files, collected.parsed)) {
    const available = [
      ...new Set(candidate.directories.flatMap((directory) => filesUnder(directory, collected.files))),
    ].filter((file) => !claimed.has(file.sourceKey))
    if (available.length === 0) continue
    for (const file of available) claimed.add(file.sourceKey)
    const manifest =
      (candidate.manifest === null
        ? undefined
        : available.find((file) => file.sourceKey === candidate.manifest?.sourceKey)) ??
      candidate.manifest ??
      available[0] ??
      null
    units.push(makeUnit(candidate.kind, available, candidate.directories[0] ?? null, manifest))
  }
  for (const file of collected.files) {
    if (claimed.has(file.sourceKey)) continue
    const data = await readFile(file.absolutePath).catch(() => Buffer.alloc(0))
    if (file.extension === 'zip') {
      units.push(await zipUnit(file, data))
    } else if (isSqlite(file, data)) {
      units.push(makeUnit('ic-sqlite', [{ ...file, kind: 'ic-sqlite' }], dirname(file.absolutePath), file))
    } else {
      const kind = standaloneKind(file)
      units.push(makeUnit(kind, [{ ...file, kind }], dirname(file.absolutePath), file))
    }
    claimed.add(file.sourceKey)
  }
  const kindByKey = new Map<string, MigrationSourceKind>()
  const credentialByKey = new Map<string, boolean>()
  for (const unit of units) {
    for (const file of unit.files) {
      kindByKey.set(file.sourceKey, unit.kind)
      credentialByKey.set(file.sourceKey, file.credentialBearing)
    }
  }
  const files = collected.files.map((file) => ({
    ...file,
    kind: kindByKey.get(file.sourceKey) ?? file.kind,
    credentialBearing: credentialByKey.get(file.sourceKey) ?? file.credentialBearing,
  }))
  const sourceDigest = digestJson(
    files
      .map((file) => ({ key: file.sourceKey, digest: file.digest }))
      .sort((left, right) => left.key.localeCompare(right.key)),
  )
  return { files, units, sourceDigest }
}
