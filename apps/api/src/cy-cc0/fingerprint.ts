import { createHash } from 'node:crypto'
import type { CyCc0CatalogEntry, CyCc0Mode } from './types.ts'
export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

function canonicalEntry(entry: CyCc0CatalogEntry): string {
  return JSON.stringify({
    assetId: entry.assetId,
    versionId: entry.versionId,
    pageUrl: entry.pageUrl,
    downloadUrl: entry.downloadUrl,
    title: entry.title,
    author: entry.author,
    license: entry.license,
    licenseUrl: entry.licenseUrl,
    reviewStatus: entry.reviewStatus,
    format: entry.format,
    contentType: entry.contentType,
    bytes: entry.bytes,
    sha256: entry.sha256,
    durationSeconds: entry.durationSeconds,
    terms: entry.terms,
    kinds: entry.kinds,
    usageScope: entry.usageScope,
  })
}

export function catalogFingerprint(mode: CyCc0Mode, entries: readonly CyCc0CatalogEntry[]): string {
  return sha256(JSON.stringify({ mode, entries: entries.map(canonicalEntry) }))
}
