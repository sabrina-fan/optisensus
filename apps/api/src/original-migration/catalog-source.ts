import { constants } from 'node:fs'
import { lstat, open, realpath, type FileHandle } from 'node:fs/promises'
import { dirname, isAbsolute, relative } from 'node:path'
import type { CatalogFile, SourceIdentity, SourceRootIdentity } from './catalog-types.ts'
import { sha256 } from './util.ts'

type OpenedSource = {
  readonly handle: FileHandle
  readonly identity: SourceIdentity
  readonly canonicalPath: string
  readonly parent: string
}

function isSameOrInside(child: string, parent: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function sourceErrorCode(error: unknown): string | null {
  if (error instanceof Error && /^SOURCE_[A-Z0-9_]+$/u.test(error.message)) return error.message
  if (typeof error === 'object' && error !== null && 'code' in error) {
    if ((error as { code?: unknown }).code === 'ELOOP') return 'SOURCE_FILE_SYMLINK'
  }
  return null
}

function identityOf(info: {
  readonly dev: bigint
  readonly ino: bigint
  readonly size: bigint
  readonly mtimeNs: bigint
  readonly ctimeNs: bigint
}): SourceIdentity {
  return {
    dev: String(info.dev),
    ino: String(info.ino),
    size: Number(info.size),
    mtimeNs: String(info.mtimeNs),
    ctimeNs: String(info.ctimeNs),
  }
}

function sameIdentity(left: SourceIdentity, right: SourceIdentity): boolean {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeNs === right.mtimeNs &&
    left.ctimeNs === right.ctimeNs
  )
}

export async function captureSourceRoot(root: string): Promise<{
  sourceRoot: string
  sourceRootIdentity: SourceRootIdentity
}> {
  const requested = await lstat(root, { bigint: true })
  if (requested.isSymbolicLink()) throw new Error('SOURCE_ROOT_SYMLINK_REJECTED')
  if (!requested.isDirectory()) throw new Error('SOURCE_ROOT_NOT_DIRECTORY')
  const sourceRoot = await realpath(root)
  const info = await lstat(sourceRoot, { bigint: true })
  if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('SOURCE_ROOT_CHANGED')
  return { sourceRoot, sourceRootIdentity: { dev: String(info.dev), ino: String(info.ino) } }
}

async function verifySourceRoot(sourceRoot: string, identity: SourceRootIdentity): Promise<void> {
  const info = await lstat(sourceRoot, { bigint: true }).catch(() => null)
  if (
    info === null ||
    info.isSymbolicLink() ||
    !info.isDirectory() ||
    String(info.dev) !== identity.dev ||
    String(info.ino) !== identity.ino
  )
    throw new Error('SOURCE_ROOT_CHANGED')
  if ((await realpath(sourceRoot).catch(() => null)) !== sourceRoot) throw new Error('SOURCE_ROOT_CHANGED')
}

async function validateSourcePath(
  absolutePath: string,
  sourceRoot: string,
): Promise<{ parent: string; canonicalPath: string }> {
  const before = await lstat(absolutePath, { bigint: true }).catch(() => null)
  if (before === null) throw new Error('SOURCE_FILE_UNAVAILABLE')
  if (before.isSymbolicLink()) throw new Error('SOURCE_FILE_SYMLINK')
  if (!before.isFile()) throw new Error('SOURCE_FILE_NOT_REGULAR')
  const parent = await realpath(dirname(absolutePath)).catch(() => null)
  if (parent === null || !isSameOrInside(parent, sourceRoot)) throw new Error('SOURCE_PATH_ESCAPED')
  const canonicalPath = await realpath(absolutePath).catch(() => null)
  if (canonicalPath === null || !isSameOrInside(canonicalPath, sourceRoot))
    throw new Error('SOURCE_PATH_ESCAPED')
  return { parent, canonicalPath }
}

async function openNoFollow(absolutePath: string): Promise<FileHandle> {
  return open(absolutePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch((error: unknown) => {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ELOOP')
      throw new Error('SOURCE_FILE_SYMLINK')
    throw new Error('SOURCE_FILE_UNAVAILABLE')
  })
}

async function openSourceHandle(input: {
  absolutePath: string
  sourceRoot: string
  sourceRootIdentity: SourceRootIdentity
  expected?: SourceIdentity | null
}): Promise<OpenedSource> {
  const { absolutePath, sourceRoot, sourceRootIdentity, expected } = input
  await verifySourceRoot(sourceRoot, sourceRootIdentity)
  const { parent, canonicalPath } = await validateSourcePath(absolutePath, sourceRoot)
  const handle = await openNoFollow(absolutePath)
  try {
    const info = await handle.stat({ bigint: true })
    if (!info.isFile()) throw new Error('SOURCE_FILE_NOT_REGULAR')
    const identity = identityOf(info)
    if (expected !== undefined && expected !== null && !sameIdentity(identity, expected))
      throw new Error('SOURCE_FILE_CHANGED')
    return { handle, identity, canonicalPath, parent }
  } catch (error) {
    await handle.close()
    throw error
  }
}

async function assertOpenedUnchanged(input: {
  absolutePath: string
  sourceRoot: string
  sourceRootIdentity: SourceRootIdentity
  opened: OpenedSource
}): Promise<void> {
  const info = await input.opened.handle.stat({ bigint: true })
  if (!info.isFile() || !sameIdentity(identityOf(info), input.opened.identity))
    throw new Error('SOURCE_FILE_CHANGED')
  await verifySourceRoot(input.sourceRoot, input.sourceRootIdentity)
  const parent = await realpath(dirname(input.absolutePath)).catch(() => null)
  const canonical = await realpath(input.absolutePath).catch(() => null)
  if (parent !== input.opened.parent || canonical !== input.opened.canonicalPath)
    throw new Error('SOURCE_FILE_CHANGED')
}

export async function openSourceFile(input: {
  absolutePath: string
  sourceRoot: string
  sourceRootIdentity: SourceRootIdentity
  expected?: SourceIdentity | null
}): Promise<{ bytes: Buffer; identity: SourceIdentity; canonicalPath: string }> {
  const opened = await openSourceHandle(input)
  try {
    const bytes = await opened.handle.readFile()
    if (bytes.byteLength !== opened.identity.size) throw new Error('SOURCE_FILE_CHANGED')
    await assertOpenedUnchanged({
      absolutePath: input.absolutePath,
      sourceRoot: input.sourceRoot,
      sourceRootIdentity: input.sourceRootIdentity,
      opened,
    })
    return { bytes, identity: opened.identity, canonicalPath: opened.canonicalPath }
  } finally {
    await opened.handle.close()
  }
}

function assertVerifiedIdentity(file: CatalogFile): asserts file is CatalogFile & {
  identity: SourceIdentity
  canonicalPath: string
} {
  if (file.rejectedCode !== null || file.identity === null || file.canonicalPath === null)
    throw new Error('SOURCE_FILE_REJECTED')
}

export async function readVerifiedSourceFile(file: CatalogFile): Promise<Buffer> {
  assertVerifiedIdentity(file)
  const opened = await openSourceFile({
    absolutePath: file.absolutePath,
    sourceRoot: file.sourceRoot,
    sourceRootIdentity: file.sourceRootIdentity,
    expected: file.identity,
  })
  if (opened.bytes.byteLength !== file.bytes || sha256(opened.bytes) !== file.digest)
    throw new Error('SOURCE_FILE_CHANGED')
  return opened.bytes
}

export async function openVerifiedSourceHandle(file: CatalogFile): Promise<FileHandle> {
  assertVerifiedIdentity(file)
  const opened = await openSourceHandle({
    absolutePath: file.absolutePath,
    sourceRoot: file.sourceRoot,
    sourceRootIdentity: file.sourceRootIdentity,
    expected: file.identity,
  })
  if (opened.canonicalPath !== file.canonicalPath) {
    await opened.handle.close()
    throw new Error('SOURCE_FILE_CHANGED')
  }
  return opened.handle
}

export async function assertVerifiedSourceHandleUnchanged(
  file: CatalogFile,
  handle: FileHandle,
): Promise<void> {
  assertVerifiedIdentity(file)
  const info = await handle.stat({ bigint: true })
  if (!info.isFile() || !sameIdentity(identityOf(info), file.identity)) throw new Error('SOURCE_FILE_CHANGED')
  await verifySourceRoot(file.sourceRoot, file.sourceRootIdentity)
  const parent = await realpath(dirname(file.absolutePath)).catch(() => null)
  const canonical = await realpath(file.absolutePath).catch(() => null)
  if (parent === null || !isSameOrInside(parent, file.sourceRoot) || canonical !== file.canonicalPath)
    throw new Error('SOURCE_FILE_CHANGED')
}
