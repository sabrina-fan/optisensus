import {
  allDefined,
  intAtLeast,
  isRec,
  nullableStr,
  num,
  parseArray,
  str,
  type Rec,
} from './script-video-parse-base.ts'
import type { ScriptArchive, ScriptArchiveItem, ScriptDownloadGrant } from './script-video-types.ts'

function parseArchiveItem(value: unknown): ScriptArchiveItem | undefined {
  if (!isRec(value)) return undefined
  const item = {
    id: str(value.id),
    itemKey: str(value.itemKey),
    kind: str(value.kind),
    fileName: str(value.fileName),
    contentType: str(value.contentType),
    byteSize: num(value.byteSize),
    sha256: str(value.sha256),
    status: str(value.status),
    versionId: nullableStr(value.versionId),
    attempts: intAtLeast(value.attempts, 0),
    lastErrorCode: nullableStr(value.lastErrorCode),
  }
  if (!allDefined(item)) return undefined
  return item
}

function archiveStatusOf(value: unknown): ScriptArchive['status'] | undefined {
  return value === 'archiving' || value === 'partial_failure' || value === 'complete' ? value : undefined
}

function parseArchive(value: unknown): ScriptArchive | undefined {
  if (!isRec(value)) return undefined
  const manifest = value.manifest === null || isRec(value.manifest) ? value.manifest : undefined
  const archive = {
    id: str(value.id),
    projectId: str(value.projectId),
    workbench: str(value.workbench),
    archiveKey: nullableStr(value.archiveKey),
    status: archiveStatusOf(value.status),
    manifestSha256: nullableStr(value.manifestSha256),
    generatedAt: nullableStr(value.generatedAt),
    itemCount: intAtLeast(value.itemCount, 0),
    uploadedCount: intAtLeast(value.uploadedCount, 0),
    manifest,
    items: parseArray(value.items, parseArchiveItem),
  }
  if (!allDefined(archive)) return undefined
  return { ...archive, manifest: archive.manifest === null ? null : (archive.manifest as Rec) }
}

export function parseArchiveEnvelope(payload: unknown): ScriptArchive | undefined {
  if (!isRec(payload) || payload.status !== 'ok') return undefined
  return parseArchive(payload.archive)
}

function parseGrant(value: unknown): ScriptDownloadGrant | undefined {
  if (!isRec(value)) return undefined
  const grantId = str(value.grantId)
  const archiveId = str(value.archiveId)
  const itemId = str(value.itemId)
  const versionId = str(value.versionId)
  const url = str(value.url)
  const method = str(value.method)
  const purpose = str(value.purpose)
  const expiresAt = str(value.expiresAt)
  if (
    grantId === undefined ||
    archiveId === undefined ||
    itemId === undefined ||
    versionId === undefined ||
    url === undefined ||
    method === undefined ||
    purpose === undefined ||
    expiresAt === undefined
  ) {
    return undefined
  }
  return { grantId, archiveId, itemId, versionId, url, method, purpose, expiresAt }
}

export function parseGrantEnvelope(payload: unknown): ScriptDownloadGrant | undefined {
  if (!isRec(payload) || payload.status !== 'ok') return undefined
  return parseGrant(payload.grant)
}
