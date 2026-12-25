import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PreviewRecipe } from './asset-preview-recipe.ts'
import type { ProbeResultV3 } from './mp-003-contract.ts'

const HASH_PATTERN = /^[a-f0-9]{64}$/u

export type PreviewProxy = {
  readonly versionId: string
  readonly sha256: string
  readonly byteSize: number
  readonly contentType: string
  readonly durationPts: number
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly width: number
  readonly height: number
}

export type PreviewLease = {
  readonly id: string
  readonly expiresAt: string
}

export type PreviewCacheEntry = {
  readonly schemaVersion: 1
  readonly scopeHash: string
  readonly sourceSha256: string
  readonly sourceVersionId?: string
  readonly policyFingerprint?: string
  readonly idempotencyGeneration?: string
  readonly recipeId: string
  readonly recipe: PreviewRecipe
  readonly sourceProbe: ProbeResultV3
  state: 'pending' | 'ready'
  attempt: number
  idempotencyKey: string
  writeId?: string
  writeGrant?: {
    readonly url: string
    readonly expiresAt: string
    readonly maxBytes: number
    readonly contentType: 'video/mp4'
  }
  executionId?: string
  proxyVersionId?: string
  proxy?: PreviewProxy
  readonly holdHolderId: string
  readonly createdAt: string
  updatedAt: string
  expiresAt: string
  lease?: PreviewLease
}

export type CleanupEligibility =
  | { readonly cleanup: true }
  | {
      readonly cleanup: false
      readonly reason: 'in_use' | 'fresh'
      readonly leaseExpiresAt?: string
      readonly expiresAt?: string
    }

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export function previewScopeHash(parts: {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly userId: string
  readonly workbench?: string
  readonly projectId?: string
}): string {
  const workbench = parts.workbench ?? ''
  const projectId = parts.projectId ?? ''
  return sha256(
    `preview-v2\u0000${parts.workspaceId}\u0000${parts.ownerNamespace}\u0000${parts.userId}\u0000${workbench}\u0000${projectId}`,
  )
}

export function previewHolderId(scopeHash: string, sourceSha256: string): string {
  return `pvc:${scopeHash.slice(0, 24)}:${sourceSha256.slice(0, 24)}`
}

export function previewIdempotencyKey(input: {
  readonly scopeHash: string
  readonly sourceSha256: string
  readonly recipeId: string
  readonly attempt: number
  readonly policyFingerprint?: string
  readonly generation?: string
}): string {
  const policy = input.policyFingerprint ?? ''
  const generation = input.generation ?? ''
  const digest = sha256(
    `${input.scopeHash}\u0000${input.sourceSha256}\u0000${input.recipeId}\u0000${String(input.attempt)}\u0000${policy}\u0000${generation}`,
  )
  return `preview-${digest.slice(0, 48)}`
}

export function previewLeaseFor(nowMs: number, ttlSeconds: number): PreviewLease {
  return {
    id: `pls_${randomUUID()}`,
    expiresAt: new Date(nowMs + ttlSeconds * 1000).toISOString(),
  }
}

export function cleanupEligibility(entry: PreviewCacheEntry, nowMs: number): CleanupEligibility {
  if (entry.lease !== undefined && Date.parse(entry.lease.expiresAt) > nowMs) {
    return { cleanup: false, reason: 'in_use', leaseExpiresAt: entry.lease.expiresAt }
  }
  if (nowMs < Date.parse(entry.expiresAt)) {
    return { cleanup: false, reason: 'fresh', expiresAt: entry.expiresAt }
  }
  return { cleanup: true }
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function validHash(value: unknown): boolean {
  return typeof value === 'string' && HASH_PATTERN.test(value)
}

function validAttempt(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function validMetadata(entry: Record<string, unknown>): boolean {
  const texts = ['recipeId', 'holdHolderId', 'idempotencyKey', 'expiresAt', 'createdAt', 'updatedAt']
  return (
    validHash(entry.scopeHash) &&
    validHash(entry.sourceSha256) &&
    texts.every((field) => typeof entry[field] === 'string') &&
    validAttempt(entry.attempt)
  )
}

function validEntry(value: unknown): value is PreviewCacheEntry {
  const entry = recordOf(value)
  if (!entry || entry.schemaVersion !== 1) return false
  if (entry.state !== 'pending' && entry.state !== 'ready') return false
  if (!validMetadata(entry)) return false
  return recordOf(entry.recipe) !== undefined && recordOf(entry.sourceProbe) !== undefined
}

export class PreviewCacheStore {
  private readonly root: string

  constructor(root: string) {
    this.root = root
  }

  private pathFor(scopeHash: string, sourceSha256: string): string {
    if (!HASH_PATTERN.test(scopeHash) || !HASH_PATTERN.test(sourceSha256)) {
      throw new Error('预览缓存键无效')
    }
    return join(this.root, scopeHash, `${sourceSha256}.json`)
  }

  async read(scopeHash: string, sourceSha256: string): Promise<PreviewCacheEntry | undefined> {
    const path = this.pathFor(scopeHash, sourceSha256)
    let text: string
    try {
      text = await readFile(path, 'utf8')
    } catch {
      return undefined
    }
    try {
      const parsed: unknown = JSON.parse(text)
      if (!validEntry(parsed)) return undefined
      if (parsed.scopeHash !== scopeHash || parsed.sourceSha256 !== sourceSha256) return undefined
      return parsed
    } catch {
      return undefined
    }
  }

  async write(entry: PreviewCacheEntry): Promise<void> {
    const path = this.pathFor(entry.scopeHash, entry.sourceSha256)
    const directory = dirname(path)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const temporary = `${path}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, JSON.stringify(entry), { encoding: 'utf8', mode: 0o600 })
      await rename(temporary, path)
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined)
      throw error
    }
  }

  async remove(scopeHash: string, sourceSha256: string): Promise<void> {
    const path = this.pathFor(scopeHash, sourceSha256)
    await rm(path, { force: true })
    await rmdir(dirname(path)).catch(() => undefined)
  }
}
