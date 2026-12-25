import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const DEFAULT_MAX_BYTES = 512 * 1024 * 1024

function positiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw.length === 0) return fallback
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

function rootDir(): string {
  const configured = process.env.OPTISENSUS_CREATION_CAS_ROOT
  return configured && configured.length > 0 ? configured : join(tmpdir(), 'optisensus-creation-cas')
}

export function workRootDir(): string {
  const configured = process.env.OPTISENSUS_CREATION_WORK_ROOT
  return configured && configured.length > 0 ? configured : join(tmpdir(), 'optisensus-creation-work')
}

export function casKeyOf(kind: string, parts: readonly string[]): string {
  return createHash('sha256')
    .update(JSON.stringify([kind, ...parts]))
    .digest('hex')
}

type CasCounters = {
  hits: number
  misses: number
  writes: number
  evictions: number
  entries: number
  bytes: number
  maxBytes: number
}

type CasObjectFile = { path: string; size: number; mtimeMs: number }

async function safeReaddir(dir: string): Promise<string[]> {
  try {
    return await readdir(dir)
  } catch {
    return []
  }
}

async function listObjects(root: string): Promise<CasObjectFile[]> {
  const files: CasObjectFile[] = []
  for (const prefix of await safeReaddir(root)) {
    for (const name of await safeReaddir(join(root, prefix))) {
      const path = join(root, prefix, name)
      try {
        const info = await stat(path)
        if (info.isFile()) files.push({ path, size: info.size, mtimeMs: info.mtimeMs })
      } catch {
        // 并发清理时忽略已删除文件。
      }
    }
  }
  return files
}

class CreationCas {
  private counters: CasCounters = {
    hits: 0,
    misses: 0,
    writes: 0,
    evictions: 0,
    entries: 0,
    bytes: 0,
    maxBytes: positiveIntEnv('OPTISENSUS_CREATION_CAS_MAX_BYTES', DEFAULT_MAX_BYTES),
  }
  private loaded = false
  private queue: Promise<unknown> = Promise.resolve()

  private objectPath(key: string): string {
    if (!/^[0-9a-f]{64}$/u.test(key)) throw new Error('创作缓存键无效')
    return join(rootDir(), 'objects', key.slice(0, 2), key)
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => undefined)
    return next
  }

  private async loadCounters(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    const files = await listObjects(join(rootDir(), 'objects'))
    this.counters.entries = files.length
    this.counters.bytes = files.reduce((total, file) => total + file.size, 0)
  }

  async get(key: string): Promise<Buffer | null> {
    return this.serial(async () => {
      await this.loadCounters()
      try {
        const bytes = await readFile(this.objectPath(key))
        this.counters.hits += 1
        return bytes
      } catch {
        this.counters.misses += 1
        return null
      }
    })
  }

  async put(key: string, bytes: Buffer): Promise<boolean> {
    return this.serial(async () => {
      await this.loadCounters()
      const target = this.objectPath(key)
      const tempDir = join(rootDir(), 'tmp')
      await mkdir(join(rootDir(), 'objects', key.slice(0, 2)), { recursive: true })
      await mkdir(tempDir, { recursive: true })
      const temp = join(tempDir, `${randomUUID()}.tmp`)
      try {
        await writeFile(temp, bytes)
        await rename(temp, target)
      } catch {
        await unlink(temp).catch(() => undefined)
        return false
      }
      this.counters.writes += 1
      this.counters.entries += 1
      this.counters.bytes += bytes.length
      await this.evict()
      return true
    })
  }

  private async evict(): Promise<void> {
    if (this.counters.bytes <= this.counters.maxBytes) return
    const files = await listObjects(join(rootDir(), 'objects'))
    files.sort((left, right) => left.mtimeMs - right.mtimeMs)
    for (const file of files) {
      if (this.counters.bytes <= this.counters.maxBytes) break
      await this.evictOne(file)
    }
  }

  private async evictOne(file: CasObjectFile): Promise<void> {
    try {
      await unlink(file.path)
      this.counters.bytes = Math.max(0, this.counters.bytes - file.size)
      this.counters.entries = Math.max(0, this.counters.entries - 1)
      this.counters.evictions += 1
    } catch {
      // 已被并发淘汰。
    }
  }

  async stats(): Promise<Record<string, number>> {
    return this.serial(async () => {
      await this.loadCounters()
      return {
        hits: this.counters.hits,
        misses: this.counters.misses,
        writes: this.counters.writes,
        evictions: this.counters.evictions,
        entries: this.counters.entries,
        bytes: this.counters.bytes,
        maxBytes: this.counters.maxBytes,
      }
    })
  }
}

const singleton = new CreationCas()

export function casGet(key: string): Promise<Buffer | null> {
  return singleton.get(key)
}

export function casPut(key: string, bytes: Buffer): Promise<boolean> {
  return singleton.put(key, bytes)
}

export function casStats(): Promise<Record<string, number>> {
  return singleton.stats()
}

async function countFiles(dir: string): Promise<number> {
  let total = 0
  let entries: string[] = []
  try {
    entries = await readdir(dir)
  } catch {
    return 0
  }
  for (const entry of entries) {
    const path = join(dir, entry)
    try {
      const info = await stat(path)
      if (info.isDirectory()) total += await countFiles(path)
      else if (info.isFile()) total += 1
    } catch {
      // 忽略临时目录中的竞争删除。
    }
  }
  return total
}

export async function casCleanupTemp(): Promise<void> {
  await rm(join(rootDir(), 'tmp'), { recursive: true, force: true }).catch(() => undefined)
}

export async function creationWorkStatus(): Promise<{
  workRoot: string
  workTempFiles: number
}> {
  const root = workRootDir()
  await mkdir(root, { recursive: true }).catch(() => undefined)
  return { workRoot: root, workTempFiles: await countFiles(root) }
}
