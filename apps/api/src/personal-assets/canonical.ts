import { createHash } from 'node:crypto'
import type { PersonalAssetRecord } from './types.js'

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`
}

function canonicalReference(reference: PersonalAssetRecord['references'][number]) {
  return { id: reference.id, target: reference.target }
}

function canonicalFile(file: PersonalAssetRecord['file']) {
  if (!file) return null
  return {
    assetVersionId: file.assetVersionId,
    fileName: file.fileName,
    contentType: file.contentType,
    byteSize: file.byteSize,
    sha256: file.sha256,
    width: file.width,
    height: file.height,
    durationMs: file.durationMs,
  }
}

function canonicalEntry(entry: PersonalAssetRecord) {
  return {
    id: entry.id,
    kind: entry.kind,
    title: entry.title,
    content: entry.content,
    assetVersionId: entry.assetVersionId,
    tags: entry.tags,
    category: entry.category,
    source: entry.source,
    metadata: entry.metadata,
    file: canonicalFile(entry.file),
    references: entry.references
      .filter((reference) => reference.state === 'active')
      .map(canonicalReference)
      .sort((left, right) => left.id.localeCompare(right.id)),
  }
}

export function snapshotDigest(entries: readonly PersonalAssetRecord[]): {
  digest: string
  entryCount: number
} {
  const active = entries
    .filter((entry) => entry.status === 'active')
    .map(canonicalEntry)
    .sort((left, right) => left.id.localeCompare(right.id))
  return { digest: sha256Hex(canonicalJson(active)), entryCount: active.length }
}
