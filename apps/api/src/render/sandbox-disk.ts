import { lstat, readdir, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { RenderError, type RenderErrorCode } from './errors.ts'
import { SANDBOX_LIMITS } from './sandbox-config.ts'
import type { SandboxDiskOptions, SandboxMount } from './sandbox-types.ts'

export type { SandboxDiskOptions } from './sandbox-types.ts'

export const TEMP_DISK_INSUFFICIENT = 'TEMP_DISK_INSUFFICIENT'

export type SandboxDiskGuard = {
  start(): void
  stop(): Promise<RenderError | undefined>
  failure(): RenderError | undefined
}

export type SandboxDiskGuardInput = {
  roots: readonly string[]
  options?: SandboxDiskOptions | undefined
  onExceeded: () => void
  failureCode?: RenderErrorCode | undefined
}

function missingEntry(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : undefined
  return code === 'ENOENT' || code === 'ENOTDIR'
}

async function entryBytes(path: string): Promise<number> {
  let info
  try {
    info = await lstat(path)
  } catch (error) {
    if (missingEntry(error)) return 0
    throw error
  }
  if (info.isSymbolicLink() || !info.isFile()) return info.isDirectory() ? directoryBytes(path) : 0
  return info.size
}

async function directoryBytes(root: string): Promise<number> {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (missingEntry(error)) return 0
    throw error
  }
  let total = 0
  for (const entry of entries) total += await entryBytes(join(root, entry.name))
  return total
}

export async function measureDirectoryBytes(root: string): Promise<number> {
  return entryBytes(root)
}

async function measureRootsBytes(roots: readonly string[]): Promise<number> {
  let total = 0
  for (const root of roots) total += await measureDirectoryBytes(root)
  return total
}

async function filesystemAvailableBytes(path: string): Promise<number> {
  const stats = await statfs(path)
  return Math.max(0, Number(stats.bavail) * Number(stats.bsize))
}

function createTempDiskError(failureCode: RenderErrorCode = 'RENDER_FAILED'): RenderError {
  return new RenderError(failureCode, '渲染临时盘空间不足或超过配额', TEMP_DISK_INSUFFICIENT)
}

export function writableMountRoots(mounts: readonly SandboxMount[]): string[] {
  return mounts.filter((mount) => !mount.readOnly).map((mount) => mount.hostPath)
}

export async function assertHostDiskCapacity(
  mounts: readonly SandboxMount[],
  options: SandboxDiskOptions = {},
): Promise<void> {
  const roots = writableMountRoots(mounts)
  const limit = options.limitBytes ?? SANDBOX_LIMITS.tempDiskBytes
  const available = options.availableBytes ?? filesystemAvailableBytes
  for (const root of roots) {
    try {
      if ((await available(root)) < limit) throw createTempDiskError()
    } catch (error) {
      if (error instanceof RenderError) throw error
      throw createTempDiskError()
    }
  }
}

type DiskSampler = (roots: readonly string[]) => Promise<number>

async function snapshotDiskError(
  input: SandboxDiskGuardInput,
  sample: DiskSampler,
  limit: number,
): Promise<RenderError | undefined> {
  try {
    return (await sample(input.roots)) >= limit ? createTempDiskError(input.failureCode) : undefined
  } catch {
    return createTempDiskError(input.failureCode)
  }
}

export function createSandboxDiskGuard(input: SandboxDiskGuardInput): SandboxDiskGuard {
  const options = input.options ?? {}
  const limit = options.limitBytes ?? SANDBOX_LIMITS.tempDiskBytes
  const interval = Math.max(1, options.intervalMs ?? SANDBOX_LIMITS.diskCheckIntervalMs)
  const sample = options.directoryBytes ?? measureRootsBytes
  let timer: NodeJS.Timeout | undefined
  let inflight: Promise<void> | undefined
  let stopped = true
  let reported = false
  let failure: RenderError | undefined

  function record(error: RenderError): void {
    if (failure === undefined) failure = error
    if (reported) return
    reported = true
    input.onExceeded()
  }

  function schedule(): void {
    if (stopped) return
    timer = setTimeout(() => {
      timer = undefined
      inflight = tick()
    }, interval)
    timer.unref?.()
  }

  async function tick(): Promise<void> {
    const error = await snapshotDiskError(input, sample, limit)
    inflight = undefined
    if (stopped) return
    if (error !== undefined) {
      record(error)
      return
    }
    schedule()
  }

  return {
    start() {
      if (stopped) stopped = false
      schedule()
    },
    async stop() {
      stopped = true
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      if (inflight !== undefined) await inflight
      const finalError = await snapshotDiskError(input, sample, limit)
      if (failure === undefined && finalError !== undefined) failure = finalError
      return finalError ?? failure
    },
    failure() {
      return failure
    },
  }
}
