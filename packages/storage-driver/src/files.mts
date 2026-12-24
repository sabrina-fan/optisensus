import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, copyFile, link, lstat, mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { driverError, isSpaceError, StorageDriverError } from './errors.mts'

const linkFallbackCodes = ['EXDEV', 'EPERM', 'EACCES', 'ENOTSUP', 'EOPNOTSUPP', 'EMLINK']

function isNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  )
}

function isLinkFallback(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    linkFallbackCodes.includes(String((error as { code?: unknown }).code))
  )
}

async function hashFile(path: string): Promise<{ readonly sha256: string; readonly byteSize: number }> {
  const hash = createHash('sha256')
  let byteSize = 0
  await new Promise<void>((resolvePromise, reject) => {
    const stream = createReadStream(path)
    stream.on('data', (chunk: string | Buffer) => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      byteSize += buffer.length
      hash.update(buffer)
    })
    stream.once('error', reject)
    stream.once('end', resolvePromise)
  })
  return { sha256: hash.digest('hex'), byteSize }
}

export async function verifyFile(path: string, sha256: string, byteSize: number): Promise<void> {
  const digest = await hashFile(path)
  if (digest.byteSize !== byteSize) throw new StorageDriverError('CACHE_SIZE_MISMATCH')
  if (digest.sha256 !== sha256) throw new StorageDriverError('CACHE_DIGEST_MISMATCH')
}

export async function ensureDirectory(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const info = await lstat(directory)
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new StorageDriverError('CACHE_INVALID', '缓存目录无效')
}

export async function removeFile(path: string): Promise<void> {
  await rm(path, { force: true, recursive: false }).catch(() => undefined)
}

export async function inspectObject(
  path: string,
  expected: { readonly sha256: string; readonly byteSize: number },
): Promise<'hit' | 'missing' | 'corrupt'> {
  let info
  try {
    info = await lstat(path)
  } catch (error) {
    if (isNotFound(error)) return 'missing'
    throw error
  }
  if (info.isSymbolicLink() || !info.isFile() || (info.mode & 0o222) !== 0) return 'corrupt'
  if (info.size === expected.byteSize) return 'hit'
  const digest = await hashFile(path).catch(() => undefined)
  if (digest?.sha256 === expected.sha256) throw new StorageDriverError('CACHE_SIZE_MISMATCH')
  return 'corrupt'
}

export async function mapObject(sourcePath: string, destination: string): Promise<'hardlink' | 'copy'> {
  await mkdir(dirname(destination), { recursive: true })
  await removeFile(destination)
  try {
    await link(sourcePath, destination)
    const source = await lstat(sourcePath)
    const mapped = await lstat(destination)
    if (
      mapped.isSymbolicLink() ||
      !mapped.isFile() ||
      mapped.ino !== source.ino ||
      mapped.dev !== source.dev ||
      (mapped.mode & 0o222) !== 0
    ) {
      throw new Error('hardlink verification failed')
    }
    return 'hardlink'
  } catch (error) {
    if (
      !isLinkFallback(error) &&
      !(error instanceof Error && error.message === 'hardlink verification failed')
    ) {
      throw error
    }
    await removeFile(destination)
    await copyFile(sourcePath, destination)
    await chmod(destination, 0o444)
    return 'copy'
  }
}

export async function deliverTemp(tempPath: string, destination: string): Promise<'hardlink' | 'copy'> {
  await chmod(tempPath, 0o444)
  await mkdir(dirname(destination), { recursive: true })
  await removeFile(destination)
  try {
    await rename(tempPath, destination)
    return 'copy'
  } catch (error) {
    if (!isLinkFallback(error)) throw error
    await copyFile(tempPath, destination)
    await chmod(destination, 0o444)
    await removeFile(tempPath)
    return 'copy'
  }
}

export async function deliverDirect(
  destination: string,
  request: {
    readonly sha256: string
    readonly byteSize: number
    readonly fetch: (targetPath: string) => Promise<void>
  },
): Promise<void> {
  await mkdir(dirname(destination), { recursive: true })
  await removeFile(destination)
  try {
    await request.fetch(destination)
    await verifyFile(destination, request.sha256, request.byteSize)
    await chmod(destination, 0o444)
  } catch (error) {
    await removeFile(destination)
    if (isSpaceError(error)) throw new StorageDriverError('CACHE_SPACE_INSUFFICIENT')
    throw driverError(error)
  }
}
