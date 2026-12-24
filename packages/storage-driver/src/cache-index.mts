import { randomUUID } from 'node:crypto'
import { lstat, readdir, unlink, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { ensureDirectory, inspectObject, removeFile } from './files.mts'

export interface StorageDriverStats {
  readonly entries: number
  readonly bytes: number
  readonly hits: number
  readonly misses: number
  readonly evictions: number
  readonly fallbacks: number
  readonly skippedInUse: number
}

interface Entry {
  readonly key: string
  readonly path: string
  readonly byteSize: number
  lastUsed: number
}

interface IndexState {
  readonly root: string
  readonly scopeRoot: string
  readonly tempRoot: string
  readonly maxBytes: number
  readonly now: () => Date
  readonly entries: Map<string, Entry>
  loaded: boolean
  bytes: number
  tick: number
  lockTail: Promise<void>
  hits: number
  misses: number
  evictions: number
  fallbacks: number
  skippedInUse: number
}

export interface CacheIndex {
  readonly root: string
  withLock<T>(work: () => Promise<T>): Promise<T>
  prepare(): Promise<void>
  objectPath(scopeDigest: string, sha256: string): string
  tempPath(): string
  inspect(
    path: string,
    expected: { readonly sha256: string; readonly byteSize: number },
  ): Promise<'hit' | 'missing' | 'corrupt'>
  registerHit(scopeDigest: string, sha256: string, path: string, byteSize: number): Promise<void>
  registerMiss(): void
  registerFallback(): void
  removeCorrupt(scopeDigest: string, sha256: string, path: string): Promise<void>
  evictFor(incomingBytes: number, newKey: string): Promise<boolean>
  recordObject(scopeDigest: string, sha256: string, path: string, byteSize: number): void
  discardObject(scopeDigest: string, sha256: string, path: string): Promise<void>
  stats(): StorageDriverStats
}

const shaPattern = /^[0-9a-f]{64}$/u

function createState(input: {
  readonly root: string
  readonly maxBytes: number
  readonly now: () => Date
}): IndexState {
  return {
    root: input.root,
    scopeRoot: join(input.root, 'v1', 'scopes'),
    tempRoot: join(input.root, 'v1', 'tmp'),
    maxBytes: input.maxBytes,
    now: input.now,
    entries: new Map(),
    loaded: false,
    bytes: 0,
    tick: 0,
    lockTail: Promise.resolve(),
    hits: 0,
    misses: 0,
    evictions: 0,
    fallbacks: 0,
    skippedInUse: 0,
  }
}

function keyOf(scopeDigest: string, sha256: string): string {
  return `${scopeDigest}:${sha256}`
}

async function withLock<T>(state: IndexState, work: () => Promise<T>): Promise<T> {
  const previous = state.lockTail
  let release = (): void => {}
  state.lockTail = new Promise<void>((resolveLock) => {
    release = resolveLock
  })
  await previous
  try {
    return await work()
  } finally {
    release()
  }
}

function dropEntry(state: IndexState, entry: Entry): void {
  state.entries.delete(entry.key)
  state.bytes = Math.max(0, state.bytes - entry.byteSize)
}

async function collectEntries(state: IndexState): Promise<Omit<Entry, 'lastUsed'>[]> {
  const found: Omit<Entry, 'lastUsed'>[] = []
  const scopeDirs = await readdir(state.scopeRoot, { withFileTypes: true }).catch(() => [])
  for (const scopeDir of scopeDirs) {
    if (!scopeDir.isDirectory() || !shaPattern.test(scopeDir.name)) continue
    const objectsDir = join(state.scopeRoot, scopeDir.name, 'objects')
    const names = await readdir(objectsDir).catch(() => [] as string[])
    for (const name of names) {
      if (!shaPattern.test(name)) continue
      const path = join(objectsDir, name)
      const info = await lstat(path).catch(() => undefined)
      if (info === undefined || !info.isFile() || info.isSymbolicLink()) continue
      found.push({ key: keyOf(scopeDir.name, name), path, byteSize: info.size })
    }
  }
  return found
}

async function prepareState(state: IndexState): Promise<void> {
  if (state.loaded) return
  await ensureDirectory(state.root)
  await ensureDirectory(state.scopeRoot)
  await ensureDirectory(state.tempRoot)
  const found = await collectEntries(state)
  for (const item of found) {
    state.tick += 1
    state.entries.set(item.key, { ...item, lastUsed: state.tick })
    state.bytes += item.byteSize
  }
  state.loaded = true
}

async function registerHitState(
  state: IndexState,
  scopeDigest: string,
  sha256: string,
  path: string,
  byteSize: number,
): Promise<void> {
  const key = keyOf(scopeDigest, sha256)
  state.tick += 1
  const existing = state.entries.get(key)
  if (existing === undefined) {
    state.entries.set(key, { key, path, byteSize, lastUsed: state.tick })
    state.bytes += byteSize
  } else {
    existing.lastUsed = state.tick
  }
  const at = state.now()
  await utimes(path, at, at).catch(() => undefined)
  state.hits += 1
}

async function removeCorruptState(
  state: IndexState,
  scopeDigest: string,
  sha256: string,
  path: string,
): Promise<void> {
  await removeFile(path)
  const entry = state.entries.get(keyOf(scopeDigest, sha256))
  if (entry !== undefined) dropEntry(state, entry)
}

async function planEvictions(
  state: IndexState,
  incomingBytes: number,
  newKey: string,
): Promise<{ readonly entries: Entry[]; readonly enough: boolean }> {
  const ordered = [...state.entries.values()]
    .filter((entry) => entry.key !== newKey)
    .sort((left, right) => left.lastUsed - right.lastUsed)
  const selected: Entry[] = []
  let projected = state.bytes
  for (const entry of ordered) {
    if (projected + incomingBytes <= state.maxBytes) break
    const info = await lstat(entry.path).catch(() => undefined)
    if (info === undefined || !info.isFile() || info.isSymbolicLink()) {
      selected.push(entry)
      projected -= entry.byteSize
      continue
    }
    if (info.nlink > 1) {
      state.skippedInUse += 1
      continue
    }
    selected.push(entry)
    projected -= entry.byteSize
  }
  return { entries: selected, enough: projected + incomingBytes <= state.maxBytes }
}

async function applyEvictions(state: IndexState, selected: readonly Entry[]): Promise<void> {
  for (const entry of selected) {
    const info = await lstat(entry.path).catch(() => undefined)
    if (info !== undefined && info.isFile() && !info.isSymbolicLink() && info.nlink > 1) continue
    if (info !== undefined) {
      const removed = await unlink(entry.path).then(
        () => true,
        () => false,
      )
      if (!removed) continue
      state.evictions += 1
    }
    dropEntry(state, entry)
  }
}

async function evictForState(state: IndexState, incomingBytes: number, newKey: string): Promise<boolean> {
  if (state.bytes + incomingBytes <= state.maxBytes) return true
  const plan = await planEvictions(state, incomingBytes, newKey)
  if (!plan.enough) return false
  await applyEvictions(state, plan.entries)
  return state.bytes + incomingBytes <= state.maxBytes
}

function recordObjectState(
  state: IndexState,
  scopeDigest: string,
  sha256: string,
  path: string,
  byteSize: number,
): void {
  const key = keyOf(scopeDigest, sha256)
  state.tick += 1
  state.entries.set(key, { key, path, byteSize, lastUsed: state.tick })
  state.bytes += byteSize
}

async function discardObjectState(
  state: IndexState,
  scopeDigest: string,
  sha256: string,
  path: string,
): Promise<void> {
  await removeFile(path)
  const entry = state.entries.get(keyOf(scopeDigest, sha256))
  if (entry !== undefined) dropEntry(state, entry)
}

function statsOf(state: IndexState): StorageDriverStats {
  return {
    entries: state.entries.size,
    bytes: state.bytes,
    hits: state.hits,
    misses: state.misses,
    evictions: state.evictions,
    fallbacks: state.fallbacks,
    skippedInUse: state.skippedInUse,
  }
}

function createIndexHandle(state: IndexState): CacheIndex {
  return {
    root: state.root,
    withLock<T>(work: () => Promise<T>) {
      return withLock(state, work)
    },
    prepare() {
      return prepareState(state)
    },
    objectPath(scopeDigest, sha256) {
      return join(state.scopeRoot, scopeDigest, 'objects', sha256)
    },
    tempPath() {
      return join(state.tempRoot, `${randomUUID()}.part`)
    },
    inspect(path, expected) {
      return inspectObject(path, expected)
    },
    registerHit(scopeDigest, sha256, path, byteSize) {
      return registerHitState(state, scopeDigest, sha256, path, byteSize)
    },
    registerMiss() {
      state.misses += 1
    },
    registerFallback() {
      state.fallbacks += 1
    },
    removeCorrupt(scopeDigest, sha256, path) {
      return removeCorruptState(state, scopeDigest, sha256, path)
    },
    evictFor(incomingBytes, newKey) {
      return evictForState(state, incomingBytes, newKey)
    },
    recordObject(scopeDigest, sha256, path, byteSize) {
      recordObjectState(state, scopeDigest, sha256, path, byteSize)
    },
    discardObject(scopeDigest, sha256, path) {
      return discardObjectState(state, scopeDigest, sha256, path)
    },
    stats() {
      return statsOf(state)
    },
  }
}

export function createCacheIndex(input: {
  readonly root: string
  readonly maxBytes: number
  readonly now: () => Date
}): CacheIndex {
  return createIndexHandle(createState(input))
}
