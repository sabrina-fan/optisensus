import { createCanvas, loadImage } from '@napi-rs/canvas'
import { manifestItemMatches } from '../delivery-grant-support.js'
import type { DeliveryStore } from '../delivery-store-types.js'
import { parseImageInfo, parseImageContentType } from '../frame-image-info.js'
import type { PlatformAssetsClient, PlatformCaller, PlatformReadGrant } from '../platform-assets.client.js'
import { readBoundedResponseBytes } from '../platform-upload.ts'
import { resolveApiConfig } from '../platform-readiness.js'
import { parseManifest, sha256Hex } from './manifest.ts'
import type { DeliveryItemRecord, DeliveryScope } from './types.ts'

type Source = { versionId: string; byteSize: number; sha256: string; contentType: string }
type Reader = {
  platform: Pick<PlatformAssetsClient, 'issueReadGrant' | 'getVersion'>
  baseUrl: string
  caller: PlatformCaller
  fetchImage: typeof fetch
}
type Result = { state: 'ready'; jpeg: string; expiresAt: string } | { state: 'expired' | 'unavailable' }
const maxSourceBytes = 2 * 1024 * 1024
const unavailable = { state: 'unavailable' } as const

function sameProject(scope: DeliveryScope, row: DeliveryScope) {
  return (
    row.workspaceId === scope.workspaceId &&
    row.ownerNamespace === scope.ownerNamespace &&
    row.workbench === scope.workbench &&
    row.projectId === scope.projectId
  )
}

type CoverContext = Pick<Reader, 'platform' | 'caller'> & { scope: DeliveryScope; store: DeliveryStore }

export async function projectCoverResult(
  context: CoverContext,
  personalPreview: () => Promise<Source | undefined>,
) {
  const { store, scope, caller, platform } = context
  const source = (await deliveredCover(store, scope)) ?? (await personalPreview())
  const cover = source
    ? await readCover(source, {
        caller,
        platform,
        baseUrl: resolveApiConfig(process.env).platform.baseUrl,
        fetchImage: fetch,
      })
    : { state: 'empty' }
  return { status: 200, headers: { 'Cache-Control': 'private, no-store' }, body: { status: 'ok', cover } }
}

async function deliveredCover(store: DeliveryStore, scope: DeliveryScope): Promise<Source | undefined> {
  const row = await store.coverItem(scope, maxSourceBytes)
  if (!row) return undefined
  const { item } = row
  if (!sameProject(scope, item) || !item.platformVersionId) return undefined
  const manifest = parseManifest(row.manifest, row.manifestSha256)
  if (!matchesManifest(manifest, item)) return undefined
  return {
    versionId: item.platformVersionId,
    contentType: item.contentType,
    sha256: item.sha256,
    byteSize: item.byteSize,
  }
}

function matchesManifest(manifest: ReturnType<typeof parseManifest>, item: DeliveryItemRecord) {
  return (
    manifest.archiveId === item.archiveId &&
    manifest.workbench === item.workbench &&
    manifest.projectId === item.projectId &&
    manifestItemMatches(
      item,
      manifest.items.find((m) => m.itemKey === item.itemKey),
    )
  )
}

function matchesGrant(grant: PlatformReadGrant, source: Source, baseUrl: string) {
  return (
    grant.method === 'GET' &&
    grant.purpose === 'preview' &&
    grant.versionId === source.versionId &&
    allowedGrant(grant, baseUrl)
  )
}

function allowedGrant(grant: PlatformReadGrant, baseUrl: string) {
  const url = new URL(grant.url)
  if (url.username || url.password || url.hash) return false
  const base = new URL(baseUrl)
  const local = base.hostname === '127.0.0.1' && url.hostname === base.hostname && url.protocol === 'http:'
  if (url.origin === base.origin || local)
    return url.pathname === '/v1/cos/grants/' + encodeURIComponent(grant.grantId)
  return (
    url.protocol === 'https:' &&
    !url.port &&
    /^[a-z0-9-]+-\d+\.cos\.[a-z0-9-]+\.myqcloud\.com$/u.test(url.hostname)
  )
}

function validHeaders(response: Response, source: Source) {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  const length = response.headers.get('content-length')
  return (
    response.status === 200 &&
    type === source.contentType &&
    (length === null || Number(length) === source.byteSize)
  )
}

async function readImage(source: Source, grant: PlatformReadGrant, fetchImage: typeof fetch) {
  const response = await fetchImage(grant.url, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  })
  if (!validHeaders(response, source)) {
    await response.body?.cancel()
    return undefined
  }
  const bytes = await readBoundedResponseBytes(response, source.byteSize)
  if (!bytes || bytes.length !== source.byteSize || sha256Hex(bytes) !== source.sha256) return undefined
  const info = parseImageInfo(bytes)
  if (!info.ok || info.info.format !== parseImageContentType(source.contentType)) return undefined
  return bytes
}

async function thumbnail(bytes: Buffer) {
  const image = await loadImage(bytes)
  const scale = Math.min(1, 240 / image.width, 180 / image.height)
  const canvas = createCanvas(
    Math.max(1, Math.round(image.width * scale)),
    Math.max(1, Math.round(image.height * scale)),
  )
  const context = canvas.getContext('2d')
  context.fillStyle = '#fffbf4'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return (await canvas.encode('jpeg', 82)).toString('base64')
}

async function versionExpiry(source: Source, { platform, caller }: Reader) {
  if (!parseImageContentType(source.contentType) || source.byteSize < 1 || source.byteSize > maxSourceBytes)
    return undefined
  const version = await platform.getVersion(caller, source.versionId)
  return version.status === 'ready' &&
    version.retentionClass === 'result' &&
    version.versionId === source.versionId &&
    version.contentType === source.contentType &&
    version.sha256 === source.sha256 &&
    version.byteSize === source.byteSize
    ? Date.parse(version.retentionUntil)
    : undefined
}

export async function readCover(source: Source, reader: Reader): Promise<Result> {
  try {
    const until = await versionExpiry(source, reader)
    if (until === undefined || !Number.isFinite(until)) return unavailable
    if (until <= Date.now()) return { state: 'expired' }
    const grant = await reader.platform.issueReadGrant(reader.caller, source.versionId, 'preview')
    if (!matchesGrant(grant, source, reader.baseUrl)) return unavailable
    const expiry = Math.min(until, Date.parse(grant.expiresAt))
    if (!(expiry > Date.now())) return { state: 'expired' }
    const bytes = await readImage(source, grant, reader.fetchImage)
    if (!bytes) return unavailable
    const jpeg = await thumbnail(bytes)
    if (Date.now() >= expiry) return { state: 'expired' }
    return { state: 'ready', jpeg, expiresAt: new Date(expiry).toISOString() }
  } catch {
    return unavailable
  }
}
