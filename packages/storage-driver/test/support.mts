import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createStorageDriver,
  StorageDriverError,
  type MaterializedObject,
  type ProjectCache,
  type ProjectScope,
  type StorageDriverOptions,
} from '../src/index.mts'

export const roots: string[] = []

export async function cleanupRoots(): Promise<void> {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true }).catch(() => undefined)),
  )
}

export function digest(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

export function scopeOf(id = 'p1', overrides: Partial<ProjectScope> = {}): ProjectScope {
  return {
    ownerNamespace: 'ns-a',
    workspaceId: 'ws-1',
    workbench: 'cy',
    projectId: id,
    ...overrides,
  }
}

export async function newRoot(prefix = 'storage-driver-'): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  roots.push(root)
  return root
}

export async function setup(
  options: Partial<Omit<StorageDriverOptions, 'root'>> & { readonly root?: string } = {},
): Promise<{
  readonly base: string
  readonly cacheRoot: string
  readonly driver: ReturnType<typeof createStorageDriver>
}> {
  const base = options.root ?? (await newRoot())
  const cacheRoot = join(base, 'cache')
  const driver = createStorageDriver({
    maxBytes: options.maxBytes ?? 1024,
    ...(options.authorize === undefined ? {} : { authorize: options.authorize }),
    ...(options.faults === undefined ? {} : { faults: options.faults }),
    ...(options.now === undefined ? {} : { now: options.now }),
    root: cacheRoot,
  })
  return { base, cacheRoot, driver }
}

export function source(data: Buffer, count?: { calls: number }) {
  return async (targetPath: string): Promise<void> => {
    if (count !== undefined) count.calls += 1
    await writeFile(targetPath, data, { flag: 'wx', mode: 0o600 })
  }
}

export function materializeData(
  cache: ProjectCache,
  data: Buffer,
  destination: string,
  count?: { calls: number },
): Promise<MaterializedObject> {
  return cache.materialize({
    name: 'input.mp4',
    sha256: digest(data),
    byteSize: data.length,
    destination,
    fetch: source(data, count),
  })
}

export function spaceError(): Error {
  return Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })
}

export async function tempFiles(cacheRoot: string): Promise<string[]> {
  return readdir(join(cacheRoot, 'v1', 'tmp')).catch(() => [] as string[])
}

export async function assertRejectsCode(
  promise: Promise<unknown>,
  code: string,
): Promise<StorageDriverError> {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof StorageDriverError, `expected StorageDriverError, got ${String(error)}`)
    assert.equal(error.code, code)
    return error
  }
  throw new Error(`expected rejection with ${code}`)
}
