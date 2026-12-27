import { createHash } from 'node:crypto'
import { AccessError, accessFail } from './access-policy.ts'
import type { AssetStore } from './asset-store.ts'
import { normalizedContentType } from './asset-views.ts'
import { withoutBundledModel } from './canvas-archive-director-model.ts'
import { directorShot } from './canvas-archive-shot.ts'
import { createCanvasExportPackage } from './canvas/index.ts'
import type { CanvasProject, CanvasScope } from './canvas/index.ts'
import type { CanvasStore } from './canvas-store.ts'
import {
  buildCanvasArchiveZip,
  CanvasArchiveZipError,
  MAX_CANVAS_ARCHIVE_BYTES,
} from './canvas-archive-zip.ts'
import type { PlatformAssetsClient, PlatformCaller, PlatformReadGrant } from './platform-assets.client.ts'
import { readBoundedResponse } from './platform-upload.ts'

type CanvasArchiveIssue = {
  storageKey: string
  path: string
  code: string
  message: string
}

export type CanvasArchiveExportResult =
  | { ok: true; archive: Buffer; fileName: string; canvas: CanvasProject }
  | { ok: false; kind: 'conflict'; issues: CanvasArchiveIssue[] }
  | { ok: false; kind: 'too_large'; message: string }

export type CanvasArchiveExportDeps = {
  canvasStore: Pick<CanvasStore, 'open'>
  assetStore: Pick<AssetStore, 'findReusableImportVersion'>
  platform: Pick<PlatformAssetsClient, 'issueReadGrant'>
  fetchFn?: typeof fetch
  now?: () => string
}

export type ExportCanvasArchiveParams = {
  scope: CanvasScope
  projectId: string
  caller: PlatformCaller
}

type MediaFetch = { ok: true; data: Buffer } | { ok: false; code: string; message: string }

function sha256Of(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function safeGrantUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function grantIsValid(grant: PlatformReadGrant, versionId: string): boolean {
  return (
    grant.versionId === versionId &&
    grant.purpose === 'transfer' &&
    grant.method === 'GET' &&
    safeGrantUrl(grant.url) !== undefined
  )
}

function grantFailure(): never {
  return accessFail(
    'PLATFORM_RESPONSE_INVALID',
    '中台响应异常，请稍后重试',
    502,
    'platform_read_grant_invalid',
  )
}

function mediaFailed(code: string, message: string): MediaFetch {
  return { ok: false, code, message }
}

async function cancelMediaBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined)
}

async function requestMedia(fetchFn: typeof fetch, url: string): Promise<Response | undefined> {
  try {
    return await fetchFn(url, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    return undefined
  }
}

function declaredSizeTooLarge(response: Response): boolean {
  const declared = Number(response.headers.get('content-length') ?? '0')
  return Number.isFinite(declared) && declared > MAX_CANVAS_ARCHIVE_BYTES
}

function mediaDataFailure(data: Buffer, expectedBytes: number, expectedSha: string): MediaFetch | undefined {
  if (data.length > MAX_CANVAS_ARCHIVE_BYTES) {
    return mediaFailed('MEDIA_TOO_LARGE', '媒体超过归档大小上限')
  }
  if (data.length !== expectedBytes) {
    return mediaFailed('MEDIA_SIZE_MISMATCH', '媒体大小与画布摘要不一致')
  }
  if (sha256Of(data) !== expectedSha) {
    return mediaFailed('MEDIA_DIGEST_MISMATCH', '媒体摘要与画布记录不一致')
  }
  return undefined
}

async function fetchMediaBytes(
  fetchFn: typeof fetch,
  url: string,
  expectedBytes: number,
  expectedSha: string,
): Promise<MediaFetch> {
  const response = await requestMedia(fetchFn, url)
  if (response === undefined) return mediaFailed('MEDIA_DOWNLOAD_FAILED', '媒体下载失败')
  if (!response.ok) {
    await cancelMediaBody(response)
    return mediaFailed('MEDIA_DOWNLOAD_FAILED', '媒体下载失败')
  }
  if (declaredSizeTooLarge(response)) {
    await cancelMediaBody(response)
    return mediaFailed('MEDIA_TOO_LARGE', '媒体超过归档大小上限')
  }
  const read = await readBoundedResponse(response, MAX_CANVAS_ARCHIVE_BYTES)
  if (!read.ok) {
    return read.reason === 'too_large'
      ? mediaFailed('MEDIA_TOO_LARGE', '媒体超过归档大小上限')
      : mediaFailed('MEDIA_DOWNLOAD_FAILED', '媒体下载失败')
  }
  return mediaDataFailure(read.bytes, expectedBytes, expectedSha) ?? { ok: true, data: read.bytes }
}

function issueOf(
  media: { storageKey: string; path: string },
  code: string,
  message: string,
): CanvasArchiveIssue {
  return { storageKey: media.storageKey, path: media.path, code, message }
}

function reusableVersionMatches(
  reusable: { link: { byteSize: number; contentType: string } } | null,
  media: { bytes: number; mimeType: string },
): boolean {
  if (reusable === null) return false
  const sameSize = reusable.link.byteSize === media.bytes
  const sameType = normalizedContentType(reusable.link.contentType) === normalizedContentType(media.mimeType)
  return sameSize && sameType
}

async function readGrant(
  deps: CanvasArchiveExportDeps,
  params: ExportCanvasArchiveParams,
  versionId: string,
): Promise<PlatformReadGrant | MediaFetch> {
  try {
    const grant = await deps.platform.issueReadGrant(params.caller, versionId, 'transfer')
    if (!grantIsValid(grant, versionId)) grantFailure()
    return grant
  } catch (error) {
    if (error instanceof AccessError && error.code === 'ASSET_VERSION_UNAVAILABLE') {
      return mediaFailed('MEDIA_VERSION_NOT_FOUND', '媒体版本不可用')
    }
    throw error
  }
}

async function downloadMedia(
  document: CanvasProject['document'],
  media: CanvasProject['document']['media'][number],
  params: ExportCanvasArchiveParams,
  deps: CanvasArchiveExportDeps,
  fetchFn: typeof fetch,
): Promise<MediaFetch | { document: CanvasProject['document'] }> {
  const sha256 = media.sha256
  if (sha256 === undefined || sha256.length !== 64) {
    return mediaFailed('MEDIA_DIGEST_MISSING', '媒体摘要缺失')
  }
  const reusable = await deps.assetStore.findReusableImportVersion(
    sha256,
    media.mimeType,
    params.scope.workspaceId,
    params.scope.ownerNamespace,
  )
  if (reusable === null) {
    const projected = withoutBundledModel(document, media)
    if (projected) return { document: projected }
    const data = directorShot(document, media)
    if (data) return mediaDataFailure(data, media.bytes, sha256) ?? { ok: true, data }
  }
  if (!reusableVersionMatches(reusable, media) || reusable === null) {
    return mediaFailed('MEDIA_VERSION_NOT_FOUND', '媒体版本不可用')
  }
  const grant = await readGrant(deps, params, reusable.link.platformVersionId)
  if ('ok' in grant) return grant
  return fetchMediaBytes(fetchFn, grant.url, media.bytes, sha256)
}

export async function exportCanvasArchive(
  params: ExportCanvasArchiveParams,
  deps: CanvasArchiveExportDeps,
): Promise<CanvasArchiveExportResult> {
  const canvas = await deps.canvasStore.open({ scope: params.scope, projectId: params.projectId })
  const fetchFn = deps.fetchFn ?? fetch
  const issues: CanvasArchiveIssue[] = []
  const dataByKey = new Map<string, Buffer>()
  let document = canvas.document
  const seenPaths = new Set<string>()
  for (const media of canvas.document.media) {
    if (seenPaths.has(media.path)) {
      issues.push(issueOf(media, 'DUPLICATE_MEDIA_PATH', '媒体路径重复'))
      continue
    }
    seenPaths.add(media.path)
    const downloaded = await downloadMedia(document, media, params, deps, fetchFn)
    if ('document' in downloaded) {
      document = downloaded.document
      continue
    }
    if (!downloaded.ok) {
      issues.push(issueOf(media, downloaded.code, downloaded.message))
      continue
    }
    dataByKey.set(media.storageKey, downloaded.data)
  }
  if (issues.length > 0) return { ok: false, kind: 'conflict', issues }
  return packArchive(canvas, document, dataByKey, deps)
}

function packArchive(
  canvas: CanvasProject,
  document: CanvasProject['document'],
  dataByKey: Map<string, Buffer>,
  deps: CanvasArchiveExportDeps,
): CanvasArchiveExportResult {
  const exportedAt = (deps.now ?? (() => new Date().toISOString()))()
  const canvasPackage = createCanvasExportPackage({ projects: [{ ...canvas, document }], exportedAt })
  const entries = [
    { name: 'projects.json', data: Buffer.from(JSON.stringify(canvasPackage), 'utf8') },
    ...document.media.map((media) => ({ name: media.path, data: dataByKey.get(media.storageKey)! })),
  ]
  try {
    const archive = buildCanvasArchiveZip(entries)
    return { ok: true, archive, fileName: `canvas-${canvas.id}.zip`, canvas }
  } catch (error) {
    if (!(error instanceof CanvasArchiveZipError)) throw error
    if (error.code === 'too_large') return { ok: false, kind: 'too_large', message: error.message }
    return {
      ok: false,
      kind: 'conflict',
      issues: [{ storageKey: '', path: 'archive', code: 'ARCHIVE_ENTRY_INVALID', message: error.message }],
    }
  }
}
