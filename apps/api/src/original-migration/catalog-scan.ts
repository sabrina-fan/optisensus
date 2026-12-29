import { lstat, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, relative, resolve, sep } from 'node:path'
import type { CatalogFile, SourceIdentity, SourceRootIdentity } from './catalog-types.ts'
import { captureSourceRoot, openSourceFile, sourceErrorCode } from './catalog-source.ts'
import { jsonCredentialBearing, textCredentialBearing } from './credential-rules.ts'
import { isSensitiveFileName, safeExtension, sha256, sourceKeyOf } from './util.ts'

type Collected = { files: CatalogFile[]; parsed: Map<string, unknown> }

function contentCredentialBearing(file: CatalogFile, data: Buffer, parsed: unknown): boolean {
  if (file.name === '.env' || file.name.startsWith('.env.') || isSensitiveFileName(file.name)) return true
  if (parsed !== undefined) return jsonCredentialBearing(parsed)
  if (['json', 'jsonl', 'txt', 'log', 'yaml', 'yml', 'ini', 'cfg', 'conf'].includes(file.extension)) {
    return textCredentialBearing(data)
  }
  return false
}

function rejectedFile(input: {
  absolutePath: string
  relativePath: string
  sourceRoot: string
  sourceRootIdentity: SourceRootIdentity
  code: string
}): CatalogFile {
  const name = basename(input.absolutePath)
  return {
    sourceKey: sourceKeyOf('source', input.relativePath),
    absolutePath: input.absolutePath,
    canonicalPath: null,
    sourceRoot: input.sourceRoot,
    sourceRootIdentity: input.sourceRootIdentity,
    identity: null,
    relativePath: input.relativePath,
    name,
    kind: 'raw-file',
    digest: sha256(`rejected\u0000${input.code}\u0000${input.relativePath}`),
    bytes: 0,
    extension: safeExtension(name),
    credentialBearing: false,
    rejectedCode: input.code,
  }
}

export function markRejected(file: CatalogFile, error: unknown): CatalogFile {
  const code = sourceErrorCode(error) ?? 'SOURCE_FILE_CHANGED'
  return {
    ...file,
    digest: sha256(`rejected\u0000${code}\u0000${file.relativePath}`),
    bytes: 0,
    identity: null,
    rejectedCode: code,
  }
}

function parsedJson(name: string, data: Buffer): unknown {
  if (safeExtension(name) !== 'json') return undefined
  try {
    return JSON.parse(data.toString('utf8')) as unknown
  } catch {
    return undefined
  }
}

function fileOf(input: {
  absolutePath: string
  relativePath: string
  sourceRoot: string
  sourceRootIdentity: SourceRootIdentity
  opened: { bytes: Buffer; identity: SourceIdentity; canonicalPath: string }
}): CatalogFile {
  const name = basename(input.absolutePath)
  const base: CatalogFile = {
    sourceKey: sourceKeyOf('source', input.relativePath),
    absolutePath: input.absolutePath,
    canonicalPath: input.opened.canonicalPath,
    sourceRoot: input.sourceRoot,
    sourceRootIdentity: input.sourceRootIdentity,
    identity: input.opened.identity,
    relativePath: input.relativePath,
    name,
    kind: 'raw-file',
    digest: sha256(input.opened.bytes),
    bytes: input.opened.bytes.byteLength,
    extension: safeExtension(name),
    credentialBearing: false,
    rejectedCode: null,
  }
  const parsed = parsedJson(name, input.opened.bytes)
  return { ...base, credentialBearing: contentCredentialBearing(base, input.opened.bytes, parsed) }
}

async function walkFile(
  absolutePath: string,
  relativePath: string,
  sourceRoot: string,
  sourceRootIdentity: SourceRootIdentity,
  symbolic: boolean,
): Promise<{ file: CatalogFile; parsed: unknown }> {
  if (symbolic) {
    return {
      file: rejectedFile({
        absolutePath,
        relativePath,
        sourceRoot,
        sourceRootIdentity,
        code: 'SYMLINK_NOT_FOLLOWED',
      }),
      parsed: undefined,
    }
  }
  try {
    const opened = await openSourceFile({ absolutePath, sourceRoot, sourceRootIdentity })
    return {
      file: fileOf({ absolutePath, relativePath, sourceRoot, sourceRootIdentity, opened }),
      parsed: parsedJson(basename(absolutePath), opened.bytes),
    }
  } catch (error) {
    return {
      file: rejectedFile({
        absolutePath,
        relativePath,
        sourceRoot,
        sourceRootIdentity,
        code: sourceErrorCode(error) ?? 'SOURCE_FILE_UNAVAILABLE',
      }),
      parsed: undefined,
    }
  }
}

async function walkDirectory(
  root: string,
  sourceRoot: string,
  sourceRootIdentity: SourceRootIdentity,
  current: string,
  output: Collected,
): Promise<void> {
  const entries = await readdir(current, { withFileTypes: true })
  entries.sort((left, right) => left.name.localeCompare(right.name))
  for (const entry of entries) {
    const absolutePath = resolve(current, entry.name)
    const relativePath = relative(root, absolutePath).replaceAll(sep, '/')
    if (entry.isDirectory()) {
      await walkDirectory(root, sourceRoot, sourceRootIdentity, absolutePath, output)
      continue
    }
    if (!entry.isFile() && !entry.isSymbolicLink()) continue
    const scanned = await walkFile(
      absolutePath,
      relativePath,
      sourceRoot,
      sourceRootIdentity,
      entry.isSymbolicLink(),
    )
    output.files.push(scanned.file)
    if (scanned.parsed !== undefined) output.parsed.set(scanned.file.sourceKey, scanned.parsed)
  }
}

async function scanDirectorySource(source: string, index: number, seen: Set<string>): Promise<Collected> {
  const requested = resolve(source)
  const requestedInfo = await lstat(requested, { bigint: true })
  if (requestedInfo.isSymbolicLink()) throw new Error('MIGRATION_SOURCE_SYMLINK_REJECTED')
  if (!requestedInfo.isDirectory()) throw new Error('MIGRATION_SOURCE_UNAVAILABLE')
  const root = await captureSourceRoot(requested)
  const collected: Collected = { files: [], parsed: new Map() }
  await walkDirectory(root.sourceRoot, root.sourceRoot, root.sourceRootIdentity, root.sourceRoot, collected)
  const files: CatalogFile[] = []
  const parsed = new Map<string, unknown>()
  for (const file of collected.files) {
    const identity = file.canonicalPath ?? file.absolutePath
    if (seen.has(identity)) continue
    seen.add(identity)
    const sourceKey = sourceKeyOf('source', `${index}:${file.relativePath}`)
    const value = collected.parsed.get(file.sourceKey)
    files.push({ ...file, sourceKey })
    if (value !== undefined) parsed.set(sourceKey, value)
  }
  return { files, parsed }
}

async function scanFileSource(source: string, index: number, seen: Set<string>): Promise<Collected> {
  const requested = resolve(source)
  const requestedInfo = await lstat(requested, { bigint: true })
  if (requestedInfo.isSymbolicLink()) throw new Error('MIGRATION_SOURCE_SYMLINK_REJECTED')
  if (!requestedInfo.isFile()) throw new Error('MIGRATION_SOURCE_UNAVAILABLE')
  const absolute = await realpath(requested)
  const root = await captureSourceRoot(dirname(absolute))
  const scanned = await walkFile(
    absolute,
    `${index}:${basename(absolute)}`,
    root.sourceRoot,
    root.sourceRootIdentity,
    false,
  )
  const identity = scanned.file.canonicalPath ?? scanned.file.absolutePath
  if (seen.has(identity)) return { files: [], parsed: new Map() }
  seen.add(identity)
  const parsed = new Map<string, unknown>()
  if (scanned.parsed !== undefined) parsed.set(scanned.file.sourceKey, scanned.parsed)
  return { files: [scanned.file], parsed }
}

export async function collectSources(sources: readonly string[]): Promise<Collected> {
  const files: CatalogFile[] = []
  const parsed = new Map<string, unknown>()
  const seen = new Set<string>()
  for (const [index, source] of sources.entries()) {
    const requested = await lstat(resolve(source), { bigint: true })
    if (requested.isSymbolicLink()) throw new Error('MIGRATION_SOURCE_SYMLINK_REJECTED')
    const scanned = requested.isDirectory()
      ? await scanDirectorySource(source, index, seen)
      : await scanFileSource(source, index, seen)
    files.push(...scanned.files)
    for (const [key, value] of scanned.parsed) parsed.set(key, value)
  }
  return { files, parsed }
}
