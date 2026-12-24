import { chmod, rename } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { driverError, isSpaceError, StorageDriverError } from './errors.mts'
import { deliverDirect, deliverTemp, ensureDirectory, mapObject, removeFile, verifyFile } from './files.mts'
import { createCacheIndex, type CacheIndex, type StorageDriverStats } from './cache-index.mts'
import {
  projectScopeDigest,
  validateByteSize,
  validateProjectScope,
  validateSha256,
  type ProjectScope,
} from './scope.mts'

export interface StorageDriverFaults {
  readonly write?: (input: {
    readonly scopeDigest: string
    readonly sha256: string
    readonly byteSize: number
  }) => Error | undefined
  readonly commit?: (input: {
    readonly scopeDigest: string
    readonly sha256: string
    readonly byteSize: number
  }) => Error | undefined
}

export interface StorageDriverOptions {
  readonly root: string
  readonly maxBytes: number
  readonly authorize?: (scope: ProjectScope) => boolean | Promise<boolean>
  readonly faults?: StorageDriverFaults
  readonly now?: () => Date
}

export interface MaterializeRequest {
  readonly name?: string
  readonly sha256: string
  readonly byteSize: number
  readonly destination: string
  readonly fetch: (targetPath: string) => Promise<void>
  readonly signal?: AbortSignal
}

export interface MaterializedObject {
  readonly path: string
  readonly sha256: string
  readonly byteSize: number
  readonly hit: boolean
  readonly cached: boolean
  readonly mapping: 'hardlink' | 'copy'
}

export interface ProjectCache {
  readonly scopeDigest: string
  materialize(request: MaterializeRequest): Promise<MaterializedObject>
  objectPath(sha256: string): string
}

export interface StorageDriver {
  project(scope: ProjectScope): Promise<ProjectCache>
  objectPath(scope: ProjectScope, sha256: string): string
  stats(): StorageDriverStats
}

interface ResultBase {
  readonly destination: string
  readonly sha256: string
  readonly byteSize: number
}

interface ResultFlags {
  readonly hit: boolean
  readonly cached: boolean
  readonly mapping: 'hardlink' | 'copy'
}

interface DriverDeps {
  readonly root: string
  readonly options: StorageDriverOptions
  readonly index: CacheIndex
}

interface MaterializeContext extends ResultBase {
  readonly deps: DriverDeps
  readonly request: MaterializeRequest
  readonly scopeDigest: string
  readonly path: string
  readonly key: string
}

interface TempState {
  tempExists: boolean
  created: boolean
}

type TempOutcome =
  | { readonly kind: 'temp'; readonly tempPath: string }
  | { readonly kind: 'result'; readonly result: MaterializedObject }

function resultOf(base: ResultBase, flags: ResultFlags): MaterializedObject {
  return {
    path: base.destination,
    sha256: base.sha256,
    byteSize: base.byteSize,
    hit: flags.hit,
    cached: flags.cached,
    mapping: flags.mapping,
  }
}

function expectedOf(ctx: MaterializeContext): { readonly sha256: string; readonly byteSize: number } {
  return { sha256: ctx.sha256, byteSize: ctx.byteSize }
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted === true) throw new StorageDriverError('CACHE_CANCELLED')
}

function validateDriverOptions(options: StorageDriverOptions): void {
  if (typeof options.root !== 'string' || options.root.trim().length === 0) {
    throw new StorageDriverError('CACHE_INVALID', '缓存根目录不能为空')
  }
  if (!Number.isSafeInteger(options.maxBytes) || options.maxBytes < 1) {
    throw new StorageDriverError('CACHE_INVALID', '缓存配额无效')
  }
}

function createContext(
  deps: DriverDeps,
  scopeDigest: string,
  request: MaterializeRequest,
): MaterializeContext {
  const sha256 = validateSha256(request.sha256)
  const byteSize = validateByteSize(request.byteSize)
  const destination = resolve(request.destination)
  if (destination === deps.root || destination.startsWith(`${deps.root}${sep}`)) {
    throw new StorageDriverError('CACHE_INVALID', '缓存映射目标无效')
  }
  assertNotAborted(request.signal)
  return {
    deps,
    request,
    scopeDigest,
    destination,
    sha256,
    byteSize,
    path: deps.index.objectPath(scopeDigest, sha256),
    key: `${scopeDigest}:${sha256}`,
  }
}

async function directFallback(ctx: MaterializeContext): Promise<MaterializedObject> {
  ctx.deps.index.registerFallback()
  await deliverDirect(ctx.destination, {
    sha256: ctx.sha256,
    byteSize: ctx.byteSize,
    fetch: ctx.request.fetch,
  })
  return resultOf(ctx, { hit: false, cached: false, mapping: 'copy' })
}

async function fallbackTemp(
  ctx: MaterializeContext,
  tempPath: string,
  flags: TempState,
): Promise<MaterializedObject> {
  ctx.deps.index.registerFallback()
  const mapping = await deliverTemp(tempPath, ctx.destination)
  flags.tempExists = false
  return resultOf(ctx, { hit: false, cached: false, mapping })
}

async function tryHit(ctx: MaterializeContext): Promise<MaterializedObject | undefined> {
  const index = ctx.deps.index
  return index.withLock(async () => {
    const state = await index.inspect(ctx.path, expectedOf(ctx))
    if (state === 'corrupt') await index.removeCorrupt(ctx.scopeDigest, ctx.sha256, ctx.path)
    if (state !== 'hit') return undefined
    await index.registerHit(ctx.scopeDigest, ctx.sha256, ctx.path, ctx.byteSize)
    const mapping = await mapObject(ctx.path, ctx.destination)
    return resultOf(ctx, { hit: true, cached: true, mapping })
  })
}

async function fetchTemp(ctx: MaterializeContext): Promise<TempOutcome> {
  const deps = ctx.deps
  const fault = deps.options.faults?.write?.({
    scopeDigest: ctx.scopeDigest,
    sha256: ctx.sha256,
    byteSize: ctx.byteSize,
  })
  if (fault !== undefined) {
    return { kind: 'result', result: await directFallback(ctx) }
  }
  const tempPath = deps.index.tempPath()
  let tempExists = false
  try {
    await ensureDirectory(dirname(tempPath))
    tempExists = true
    await ctx.request.fetch(tempPath)
    assertNotAborted(ctx.request.signal)
    await verifyFile(tempPath, ctx.sha256, ctx.byteSize)
    return { kind: 'temp', tempPath }
  } catch (error) {
    if (tempExists) await removeFile(tempPath)
    if (isSpaceError(error)) {
      return { kind: 'result', result: await directFallback(ctx) }
    }
    throw driverError(error)
  }
}

async function storeTemp(
  ctx: MaterializeContext,
  tempPath: string,
  flags: TempState,
): Promise<MaterializedObject> {
  const { index } = ctx.deps
  await ensureDirectory(dirname(ctx.path))
  await chmod(tempPath, 0o444)
  try {
    await rename(tempPath, ctx.path)
    flags.tempExists = false
    flags.created = true
  } catch (error) {
    if (!isSpaceError(error)) throw error
    return fallbackTemp(ctx, tempPath, flags)
  }
  if (!(await index.evictFor(ctx.byteSize, ctx.key))) {
    index.registerFallback()
    const mapping = await mapObject(ctx.path, ctx.destination)
    await index.discardObject(ctx.scopeDigest, ctx.sha256, ctx.path)
    flags.created = false
    return resultOf(ctx, { hit: false, cached: false, mapping })
  }
  index.recordObject(ctx.scopeDigest, ctx.sha256, ctx.path, ctx.byteSize)
  const mapping = await mapObject(ctx.path, ctx.destination)
  return resultOf(ctx, { hit: false, cached: true, mapping })
}

async function finishTemp(
  ctx: MaterializeContext,
  tempPath: string,
  flags: TempState,
): Promise<MaterializedObject> {
  const { index, options } = ctx.deps
  const state = await index.inspect(ctx.path, expectedOf(ctx))
  if (state === 'corrupt') await index.removeCorrupt(ctx.scopeDigest, ctx.sha256, ctx.path)
  if (state === 'hit') {
    await index.registerHit(ctx.scopeDigest, ctx.sha256, ctx.path, ctx.byteSize)
    const mapping = await mapObject(ctx.path, ctx.destination)
    await removeFile(tempPath)
    flags.tempExists = false
    return resultOf(ctx, { hit: true, cached: true, mapping })
  }
  const fault = options.faults?.commit?.({
    scopeDigest: ctx.scopeDigest,
    sha256: ctx.sha256,
    byteSize: ctx.byteSize,
  })
  if (fault !== undefined || ctx.byteSize > options.maxBytes) {
    return fallbackTemp(ctx, tempPath, flags)
  }
  return storeTemp(ctx, tempPath, flags)
}

async function commitTemp(ctx: MaterializeContext, tempPath: string): Promise<MaterializedObject> {
  const flags: TempState = { tempExists: true, created: false }
  return ctx.deps.index.withLock(async () => {
    try {
      return await finishTemp(ctx, tempPath, flags)
    } catch (error) {
      if (flags.tempExists) await removeFile(tempPath)
      if (flags.created) {
        await ctx.deps.index.discardObject(ctx.scopeDigest, ctx.sha256, ctx.path)
      }
      throw driverError(error)
    }
  })
}

async function materializeScoped(
  deps: DriverDeps,
  scopeDigest: string,
  request: MaterializeRequest,
): Promise<MaterializedObject> {
  const ctx = createContext(deps, scopeDigest, request)
  await deps.index.withLock(() => deps.index.prepare())
  const existing = await tryHit(ctx)
  if (existing !== undefined) return existing
  deps.index.registerMiss()
  const outcome = await fetchTemp(ctx)
  if (outcome.kind === 'result') return outcome.result
  return commitTemp(ctx, outcome.tempPath)
}

export function createStorageDriver(options: StorageDriverOptions): StorageDriver {
  validateDriverOptions(options)
  const root = resolve(options.root)
  const deps: DriverDeps = {
    root,
    options,
    index: createCacheIndex({
      root,
      maxBytes: options.maxBytes,
      now: options.now ?? (() => new Date()),
    }),
  }
  return {
    async project(scope) {
      const validated = validateProjectScope(scope)
      const scopeDigest = projectScopeDigest(validated)
      if (options.authorize !== undefined && !(await options.authorize(validated))) {
        throw new StorageDriverError('CACHE_ACCESS_DENIED')
      }
      return {
        scopeDigest,
        materialize: (request) => materializeScoped(deps, scopeDigest, request),
        objectPath(sha256) {
          return deps.index.objectPath(scopeDigest, validateSha256(sha256))
        },
      }
    },
    objectPath(scope, sha256) {
      return deps.index.objectPath(projectScopeDigest(scope), validateSha256(sha256))
    },
    stats() {
      return deps.index.stats()
    },
  }
}
