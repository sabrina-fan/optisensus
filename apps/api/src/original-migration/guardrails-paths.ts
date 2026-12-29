import { lstat, readdir, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { safeError } from './guardrails-common.ts'

export type MigrationPathIsolation = {
  readonly sources: readonly string[]
  readonly ownerMap?: string
  readonly cacheDir?: string
  readonly ledgerFile: string
  readonly artifactsDir: string
  readonly objectStoreDir: string
  readonly output?: string
  readonly markdown?: string
}

type CanonicalTargets = {
  readonly cacheDir?: string
  readonly ledgerFile: string
  readonly artifactsDir: string
  readonly objectStoreDir: string
}

function isSameOrInside(child: string, parent: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function overlaps(left: string, right: string): boolean {
  return isSameOrInside(left, right) || isSameOrInside(right, left)
}

async function canonicalPotentialPath(path: string): Promise<string> {
  const absolute = resolve(path)
  try {
    return await realpath(absolute)
  } catch {
    // Resolve the nearest existing ancestor so symlinked parent directories cannot hide overlap.
  }
  let current = absolute
  const tail: string[] = []
  while (true) {
    const parent = dirname(current)
    if (parent === current) return absolute
    tail.unshift(basename(current))
    current = parent
    try {
      return resolve(await realpath(current), ...tail)
    } catch {
      // Keep walking upward.
    }
  }
}

async function canonicalExistingSource(path: string): Promise<string> {
  const absolute = resolve(path)
  const requested = await lstat(absolute).catch(() => null)
  if (requested === null) safeError('MIGRATION_SOURCE_UNAVAILABLE')
  if (requested.isSymbolicLink()) safeError('MIGRATION_SOURCE_SYMLINK_REJECTED')
  const canonical = await realpath(absolute).catch(() => null)
  if (canonical === null) safeError('MIGRATION_SOURCE_UNAVAILABLE')
  const info = await lstat(canonical).catch(() => null)
  if (info === null || info.isSymbolicLink() || (!info.isFile() && !info.isDirectory()))
    safeError('MIGRATION_SOURCE_UNAVAILABLE')
  return canonical
}

async function rejectSymlink(path: string | undefined, code: string): Promise<void> {
  if (path === undefined) return
  const info = await lstat(path).catch(() => null)
  if (info?.isSymbolicLink()) safeError(code)
}

async function fileInodes(root: string, result: Set<string>): Promise<void> {
  const entryStat = await lstat(root).catch(() => null)
  if (entryStat === null || entryStat.isSymbolicLink()) return
  if (entryStat.isFile()) {
    result.add(`${entryStat.dev}:${entryStat.ino}`)
    return
  }
  if (!entryStat.isDirectory()) return
  const children = await readdir(root, { withFileTypes: true })
  for (const child of children) await fileInodes(resolve(root, child.name), result)
}

async function sourceFileInodes(sources: readonly string[]): Promise<Set<string>> {
  const inodes = new Set<string>()
  for (const source of sources) await fileInodes(source, inodes)
  return inodes
}

async function rejectLinkedOutput(path: string, inodes: ReadonlySet<string>): Promise<void> {
  const outputStat = await lstat(path).catch(() => null)
  if (outputStat === null) return
  if (outputStat.isSymbolicLink()) safeError('MIGRATION_OUTPUT_SYMLINK_REJECTED')
  if (outputStat.isFile() && inodes.has(`${outputStat.dev}:${outputStat.ino}`))
    safeError('MIGRATION_OUTPUT_HARDLINK_REJECTED')
}

async function rejectHardlinkToSource(
  path: string,
  inodes: ReadonlySet<string>,
  code: string,
): Promise<void> {
  const entryStat = await lstat(path).catch(() => null)
  if (entryStat === null || entryStat.isSymbolicLink() || !entryStat.isFile()) return
  if (inodes.has(`${entryStat.dev}:${entryStat.ino}`)) safeError(code)
}

function assertNoOverlap(sources: readonly string[], targets: readonly string[], code: string): void {
  for (const source of sources) {
    for (const target of targets) if (overlaps(source, target)) safeError(code)
  }
}

async function canonicalTargets(input: MigrationPathIsolation): Promise<CanonicalTargets> {
  return {
    ...(input.cacheDir === undefined ? {} : { cacheDir: await canonicalPotentialPath(input.cacheDir) }),
    ledgerFile: await canonicalPotentialPath(input.ledgerFile),
    artifactsDir: await canonicalPotentialPath(input.artifactsDir),
    objectStoreDir: await canonicalPotentialPath(input.objectStoreDir),
  }
}

function assertCachePathsSeparate(targets: CanonicalTargets): void {
  const paths = [targets.ledgerFile, targets.artifactsDir, targets.objectStoreDir]
  for (let index = 0; index < paths.length; index += 1) {
    for (let other = index + 1; other < paths.length; other += 1) {
      if (overlaps(paths[index]!, paths[other]!)) safeError('MIGRATION_CACHE_PATH_OVERLAP')
    }
  }
}

async function rejectTargetSymlinks(input: MigrationPathIsolation): Promise<void> {
  await rejectSymlink(input.cacheDir, 'MIGRATION_CACHE_SYMLINK_REJECTED')
  await rejectSymlink(input.ledgerFile, 'MIGRATION_LEDGER_SYMLINK_REJECTED')
  await rejectSymlink(input.artifactsDir, 'MIGRATION_ARTIFACTS_SYMLINK_REJECTED')
  await rejectSymlink(input.objectStoreDir, 'MIGRATION_OBJECT_STORE_SYMLINK_REJECTED')
}

async function rejectSourceHardlinks(
  input: MigrationPathIsolation,
  targets: CanonicalTargets,
  inodes: ReadonlySet<string>,
): Promise<void> {
  await rejectHardlinkToSource(targets.ledgerFile, inodes, 'MIGRATION_LEDGER_HARDLINK_REJECTED')
  await rejectHardlinkToSource(targets.artifactsDir, inodes, 'MIGRATION_ARTIFACTS_HARDLINK_REJECTED')
  await rejectHardlinkToSource(targets.objectStoreDir, inodes, 'MIGRATION_OBJECT_STORE_HARDLINK_REJECTED')
  await rejectHardlinkToSource(
    join(targets.objectStoreDir, 'object-store.sqlite'),
    inodes,
    'MIGRATION_OBJECT_STORE_HARDLINK_REJECTED',
  )
  if (targets.cacheDir !== undefined)
    await rejectHardlinkToSource(targets.cacheDir, inodes, 'MIGRATION_CACHE_HARDLINK_REJECTED')
}

async function assertOutputsIsolated(
  input: MigrationPathIsolation,
  sources: readonly string[],
  targets: CanonicalTargets,
  inodes: ReadonlySet<string>,
): Promise<void> {
  if (input.output !== undefined && input.markdown !== undefined) {
    if ((await canonicalPotentialPath(input.output)) === (await canonicalPotentialPath(input.markdown)))
      safeError('MIGRATION_OUTPUT_DUPLICATE')
  }
  for (const raw of [input.output, input.markdown]) {
    if (raw === undefined) continue
    const output = await canonicalPotentialPath(raw)
    assertNoOverlap(sources, [output], 'MIGRATION_OUTPUT_OVERLAPS_SOURCE')
    const cachePaths = [
      targets.ledgerFile,
      targets.artifactsDir,
      targets.objectStoreDir,
      ...(targets.cacheDir === undefined ? [] : [targets.cacheDir]),
    ]
    if (cachePaths.some((target) => overlaps(output, target))) safeError('MIGRATION_OUTPUT_OVERLAPS_CACHE')
    await rejectLinkedOutput(raw, inodes)
  }
}

export async function assertMigrationPathsIsolated(input: MigrationPathIsolation): Promise<void> {
  if (input.sources.length === 0) safeError('MIGRATION_SOURCE_REQUIRED')
  const sources = await Promise.all(input.sources.map(canonicalExistingSource))
  if (input.ownerMap !== undefined) {
    const mapping = await canonicalExistingSource(input.ownerMap)
    assertNoOverlap(sources, [mapping], 'MIGRATION_MAPPING_OVERLAPS_SOURCE')
    sources.push(mapping)
  }
  const targets = await canonicalTargets(input)
  await rejectTargetSymlinks(input)
  assertNoOverlap(
    sources,
    [
      ...(targets.cacheDir === undefined ? [] : [targets.cacheDir]),
      targets.ledgerFile,
      targets.artifactsDir,
      targets.objectStoreDir,
    ],
    'MIGRATION_CACHE_OVERLAPS_SOURCE',
  )
  assertCachePathsSeparate(targets)
  const inodes = await sourceFileInodes(sources)
  await rejectSourceHardlinks(input, targets, inodes)
  await assertOutputsIsolated(input, sources, targets, inodes)
}
