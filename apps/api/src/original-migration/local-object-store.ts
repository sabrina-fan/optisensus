import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { PlatformCaller, PlatformUpload, PlatformVersion } from '../platform-assets.client.ts'
import type { UploadPartFn } from '../imports-upload.ts'
import { sqliteMainTables } from './local-sqlite.ts'
import { sha256 } from './util.ts'

type Row = Record<string, unknown>
type UploadInput = {
  fileName: string
  contentType: string
  byteSize: number
  retentionClass?: 'temp' | 'original' | 'result'
}

const PART_SIZE = 1024 * 1024
const UPLOAD_TTL_MS = 60 * 60 * 1000

const SCHEMA: readonly (readonly [string, string])[] = [
  [
    'uploads',
    `CREATE TABLE [uploads] (
  upload_id TEXT PRIMARY KEY,
  caller TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  retention_class TEXT NOT NULL,
  part_size INTEGER NOT NULL,
  part_count INTEGER NOT NULL,
  status TEXT NOT NULL,
  version_id TEXT,
  expires_at TEXT NOT NULL
)`,
  ],
  [
    'parts',
    `CREATE TABLE [parts] (
  upload_id TEXT NOT NULL,
  part_number INTEGER NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  object_path TEXT NOT NULL,
  PRIMARY KEY (upload_id, part_number)
)`,
  ],
  [
    'versions',
    `CREATE TABLE [versions] (
  version_id TEXT PRIMARY KEY,
  digest TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  content_type TEXT NOT NULL,
  file_name TEXT NOT NULL,
  retention_class TEXT NOT NULL,
  object_path TEXT NOT NULL,
  created_at TEXT NOT NULL
)`,
  ],
  [
    'holds',
    `CREATE TABLE [holds] (
  version_id TEXT NOT NULL,
  holder_id TEXT NOT NULL,
  caller TEXT NOT NULL,
  batch_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (version_id, holder_id)
)`,
  ],
]

function text(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error('local object store state is invalid')
  return value
}

function integer(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  throw new Error('local object store state is invalid')
}

function callerKey(caller: PlatformCaller): string {
  return `${caller.ownerNamespace}\u0000${caller.actorId}`
}

function normalizedMime(value: string): string {
  return value.split(';')[0]?.trim().toLowerCase() ?? ''
}

function versionIdOf(digest: string, contentType: string): string {
  return `ver_${digest.slice(0, 20)}_${sha256(normalizedMime(contentType)).slice(0, 8)}`
}

function timestamp(value: Date): string {
  return value.toISOString()
}

function platformError(code: string): never {
  const error = new Error(code)
  error.name = 'LocalObjectStoreError'
  throw error
}

export class LocalObjectStorePlatform {
  private readonly db: DatabaseSync
  private batchId: string | null = null

  constructor(private readonly root: string) {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(root, 'object-store.sqlite'))
    this.db.exec('PRAGMA journal_mode = WAL;')
    const existing = sqliteMainTables(this.db)
    for (const [name, sql] of SCHEMA) if (!existing.has(name)) this.db.exec(sql)
  }

  close(): void {
    this.db.close()
  }

  beginBatch(batchId: string): void {
    this.batchId = batchId
  }

  endBatch(): void {
    this.batchId = null
  }

  async createUpload(caller: PlatformCaller, input: UploadInput): Promise<PlatformUpload> {
    const uploadId = `upl_${randomUUID()}`
    const partCount = Math.max(1, Math.ceil(input.byteSize / PART_SIZE))
    const expires = new Date(Date.now() + UPLOAD_TTL_MS)
    const retentionClass = input.retentionClass ?? 'original'
    this.db
      .prepare(
        `INSERT INTO [uploads]
          (upload_id, caller, file_name, content_type, byte_size, retention_class, part_size, part_count,
           status, version_id, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?)`,
      )
      .run(
        uploadId,
        callerKey(caller),
        input.fileName,
        input.contentType,
        input.byteSize,
        retentionClass,
        PART_SIZE,
        partCount,
        timestamp(expires),
      )
    return {
      uploadId,
      status: 'pending',
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: input.byteSize,
      retentionClass,
      partSizeBytes: PART_SIZE,
      partCount,
      uploadedParts: [],
      expiresAt: timestamp(expires),
      graceUntil: timestamp(new Date(expires.getTime() + UPLOAD_TTL_MS)),
      uploadGrant: {
        url: `http://local-object-store.invalid/uploads/${uploadId}/parts`,
        method: 'PUT',
        expiresAt: timestamp(expires),
      },
    }
  }

  private async verifiedParts(
    uploadId: string,
    expectedCount: number,
    input: { sha256: string; byteSize: number },
  ): Promise<Buffer> {
    const parts = this.db
      .prepare('SELECT * FROM [parts] WHERE upload_id = ? ORDER BY part_number')
      .all(uploadId) as Row[]
    if (parts.length !== expectedCount) platformError('UPLOAD_INCOMPLETE')
    const buffers: Buffer[] = []
    for (const part of parts) {
      const bytes = await readFile(text(part, 'object_path'))
      if (sha256(bytes) !== text(part, 'sha256')) platformError('PART_DIGEST_MISMATCH')
      buffers.push(bytes)
    }
    const combined = Buffer.concat(buffers)
    if (combined.byteLength !== input.byteSize || sha256(combined) !== input.sha256) {
      platformError('UPLOAD_DIGEST_MISMATCH')
    }
    return combined
  }

  async completeUpload(
    caller: PlatformCaller,
    uploadId: string,
    input: { sha256: string; byteSize: number },
  ): Promise<{ version: PlatformVersion; deduplicated: boolean }> {
    const upload = this.db.prepare('SELECT * FROM [uploads] WHERE upload_id = ?').get(uploadId) as
      | Row
      | undefined
    if (upload === undefined || text(upload, 'caller') !== callerKey(caller))
      platformError('UPLOAD_NOT_FOUND')
    if (text(upload, 'status') !== 'pending') platformError('UPLOAD_NOT_PENDING')
    if (integer(upload, 'byte_size') !== input.byteSize) platformError('UPLOAD_SIZE_MISMATCH')
    const combined = await this.verifiedParts(uploadId, integer(upload, 'part_count'), input)
    const versionId = versionIdOf(input.sha256, text(upload, 'content_type'))
    const existing = this.db.prepare('SELECT * FROM [versions] WHERE version_id = ?').get(versionId) as
      | Row
      | undefined
    if (existing === undefined) await this.persistObject(input.sha256, combined)
    const version = existing ?? this.insertVersion(upload, input, versionId)
    this.db
      .prepare("UPDATE [uploads] SET status = 'completed', version_id = ? WHERE upload_id = ?")
      .run(versionId, uploadId)
    return { version: this.versionOf(version), deduplicated: existing !== undefined }
  }

  async acquireHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    const version = this.db.prepare('SELECT version_id FROM [versions] WHERE version_id = ?').get(versionId)
    if (version === undefined) platformError('VERSION_NOT_FOUND')
    this.db
      .prepare(
        `INSERT OR IGNORE INTO [holds] (version_id, holder_id, caller, batch_id, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(versionId, holderId, callerKey(caller), this.batchId, new Date().toISOString())
  }

  async releaseHold(caller: PlatformCaller, versionId: string, holderId: string): Promise<void> {
    this.db
      .prepare('DELETE FROM [holds] WHERE version_id = ? AND holder_id = ? AND caller = ?')
      .run(versionId, holderId, callerKey(caller))
  }

  uploadPart: UploadPartFn = async (url, bytes, contentType) => {
    const parsed = this.parsePartUrl(url)
    if (parsed === null) return false
    const upload = this.db.prepare('SELECT * FROM [uploads] WHERE upload_id = ?').get(parsed.uploadId) as
      | Row
      | undefined
    if (upload === undefined || text(upload, 'status') !== 'pending') return false
    if (normalizedMime(text(upload, 'content_type')) !== normalizedMime(contentType)) return false
    if (parsed.partNumber < 1 || parsed.partNumber > integer(upload, 'part_count')) return false
    const remaining = integer(upload, 'byte_size') - (parsed.partNumber - 1) * integer(upload, 'part_size')
    const expected = Math.min(integer(upload, 'part_size'), remaining)
    if (bytes.byteLength !== expected) return false
    const target = join(this.root, 'parts', parsed.uploadId, String(parsed.partNumber))
    await this.writeAtomic(target, bytes)
    const digest = sha256(bytes)
    this.db
      .prepare(
        `INSERT INTO [parts] (upload_id, part_number, byte_size, sha256, object_path)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(upload_id, part_number) DO UPDATE /* local sqlite upsert */ SET byte_size=excluded.byte_size,
           sha256=excluded.sha256, object_path=excluded.object_path`,
      )
      .run(parsed.uploadId, parsed.partNumber, bytes.byteLength, digest, target)
    return true
  }

  releaseBatchHolds(batchId: string): number {
    const result = this.db.prepare('DELETE FROM [holds] WHERE batch_id = ?').run(batchId)
    return Number(result.changes)
  }

  holdCount(): number {
    const row = this.db.prepare('SELECT count(*) AS count FROM [holds]').get() as Row
    return integer(row, 'count')
  }

  versionCount(): number {
    const row = this.db.prepare('SELECT count(*) AS count FROM [versions]').get() as Row
    return integer(row, 'count')
  }

  batchHoldCount(batchId: string): number {
    const row = this.db
      .prepare('SELECT count(*) AS count FROM [holds] WHERE batch_id = ?')
      .get(batchId) as Row
    return integer(row, 'count')
  }

  private parsePartUrl(url: string): { uploadId: string; partNumber: number } | null {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return null
    }
    if (parsed.protocol !== 'http:' || parsed.hostname !== 'local-object-store.invalid') return null
    const match = /^\/uploads\/(upl_[a-f0-9-]+)\/parts(?:\/(\d+))?$/u.exec(parsed.pathname)
    if (match === null) return null
    const partNumber = Number(parsed.searchParams.get('partNumber') ?? match[2])
    return Number.isSafeInteger(partNumber) ? { uploadId: match[1]!, partNumber } : null
  }

  private async persistObject(digest: string, bytes: Buffer): Promise<string> {
    const target = join(this.root, 'objects', digest.slice(0, 2), digest)
    await this.writeAtomic(target, bytes)
    return target
  }

  private insertVersion(upload: Row, input: { sha256: string; byteSize: number }, versionId: string): Row {
    const objectPath = join(this.root, 'objects', input.sha256.slice(0, 2), input.sha256)
    const createdAt = new Date().toISOString()
    this.db
      .prepare(
        `INSERT INTO [versions]
          (version_id, digest, byte_size, content_type, file_name, retention_class, object_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        versionId,
        input.sha256,
        input.byteSize,
        text(upload, 'content_type'),
        text(upload, 'file_name'),
        text(upload, 'retention_class'),
        objectPath,
        createdAt,
      )
    return this.db.prepare('SELECT * FROM [versions] WHERE version_id = ?').get(versionId) as Row
  }

  private versionOf(row: Row): PlatformVersion {
    const createdAt = text(row, 'created_at')
    const created = new Date(createdAt)
    return {
      versionId: text(row, 'version_id'),
      status: 'ready',
      sha256: text(row, 'digest'),
      byteSize: integer(row, 'byte_size'),
      contentType: text(row, 'content_type'),
      fileName: text(row, 'file_name'),
      retentionClass: text(row, 'retention_class'),
      createdAt,
      graceUntil: new Date(created.getTime() + 86_400_000).toISOString(),
      retentionUntil: new Date(created.getTime() + 365 * 86_400_000).toISOString(),
    }
  }

  private async writeAtomic(target: string, bytes: Buffer): Promise<void> {
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    const temporary = `${target}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' })
      await rename(temporary, target)
    } finally {
      await rm(temporary, { force: true })
    }
  }
}
