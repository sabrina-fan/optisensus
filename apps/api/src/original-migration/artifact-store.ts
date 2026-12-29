import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ArtifactRecord } from './types.ts'
import { sha256 } from './util.ts'

export type ArtifactKind = ArtifactRecord['storageKind']

function pathFor(root: string, kind: ArtifactKind, digest: string): string {
  return join(root, kind, digest.slice(0, 2), digest)
}

export class ArtifactStore {
  private readonly records = new Map<string, ArtifactRecord>()

  constructor(private readonly root: string) {}

  listRecords(): ArtifactRecord[] {
    return [...this.records.values()].sort((left, right) => left.digest.localeCompare(right.digest))
  }

  async put(kind: ArtifactKind, data: Buffer, credentialBearing: boolean): Promise<ArtifactRecord> {
    const digest = sha256(data)
    const existing = this.records.get(digest)
    if (existing !== undefined && existing.storageKind === kind) return existing
    const target = pathFor(this.root, kind, digest)
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    const temporary = `${target}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, data, { mode: 0o600, flag: 'wx' })
      await rename(temporary, target)
      await chmod(target, 0o600)
    } finally {
      await rm(temporary, { force: true })
    }
    const record: ArtifactRecord = {
      digest,
      bytes: data.byteLength,
      storageKind: existing?.storageKind === 'quarantine' || kind === 'quarantine' ? 'quarantine' : kind,
      credentialBearing: credentialBearing || existing?.credentialBearing === true,
    }
    this.records.set(digest, record)
    return record
  }

  async verify(record: ArtifactRecord): Promise<boolean> {
    try {
      const data = await readFile(pathFor(this.root, record.storageKind, record.digest))
      return data.byteLength === record.bytes && sha256(data) === record.digest
    } catch {
      return false
    }
  }

  async read(record: ArtifactRecord): Promise<Buffer | null> {
    try {
      return await readFile(pathFor(this.root, record.storageKind, record.digest))
    } catch {
      return null
    }
  }
}
