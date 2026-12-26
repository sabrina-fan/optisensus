import { accessFail, isIdentifier } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import type { HttpResult } from './http-result.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'
import { resolveApiUploadLimits } from './upload-limits.ts'
import { readBoundedResponse } from './platform-upload.ts'

type SourceDeps = {
  readonly assetStore: AssetStore
  readonly platform: PlatformAssetsClient
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly userId: string
}

type SourceCaller = { readonly ownerNamespace: string; readonly actorId: string }

function rangeOf(value: string | undefined): string | undefined {
  if (value === undefined || value.length > 128) return undefined
  return /^bytes=\d+-\d*$/u.test(value.trim()) ? value.trim() : undefined
}

function safeFileName(versionId: string): string {
  return `frame-source-${versionId.replace(/[^A-Za-z0-9._-]/gu, '_')}.mp4`
}

async function ensureSourceReady(deps: SourceDeps, versionId: string): Promise<void> {
  if (!isIdentifier(versionId)) {
    accessFail('FRAME_SOURCE_NOT_FOUND', '素材版本不存在或不可访问', 404, 'source_not_found')
  }
  const link = await deps.assetStore.versionLinkByPlatformId(versionId, deps.workspaceId, deps.ownerNamespace)
  if (link === null) accessFail('FRAME_SOURCE_NOT_FOUND', '素材版本不存在或不可访问', 404, 'source_not_found')
  const asset = await deps.assetStore.assetById(link.assetId, deps.workspaceId, deps.ownerNamespace)
  if (asset === null || asset.status !== 'active') {
    accessFail('FRAME_SOURCE_NOT_READY', '素材版本未就绪', 409, 'source_not_ready')
  }
  const reference = await deps.assetStore.referenceFor(
    deps.projectId,
    asset.id,
    deps.workspaceId,
    deps.ownerNamespace,
  )
  if (reference === null || reference.state !== 'active') {
    accessFail('FRAME_SOURCE_NOT_READY', '素材版本引用未确认', 409, 'reference_unconfirmed')
  }
}

async function readyVersion(deps: SourceDeps, caller: SourceCaller, versionId: string) {
  let version
  try {
    version = await deps.platform.getVersion(caller, versionId)
  } catch {
    accessFail('FRAME_SOURCE_NOT_READY', '素材对象不可用', 409, 'source_missing')
  }
  if (version.status !== 'ready' || !version.contentType.toLowerCase().startsWith('video/')) {
    accessFail('FRAME_SOURCE_NOT_READY', '素材版本不是可用视频', 409, 'source_not_video')
  }
  return version
}

async function readGrantUrl(deps: SourceDeps, caller: SourceCaller, versionId: string): Promise<string> {
  try {
    const grant = await deps.platform.issueReadGrant(caller, versionId, 'preview')
    return grant.url
  } catch {
    accessFail('FRAME_SOURCE_UPSTREAM_FAILED', '素材读取授权暂不可用', 502, 'grant_failed')
  }
}

async function fetchUpstream(grantUrl: string, range: string | undefined): Promise<Response> {
  try {
    return await fetch(grantUrl, {
      method: 'GET',
      headers: range === undefined ? {} : { Range: range },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    accessFail('FRAME_SOURCE_UPSTREAM_FAILED', '素材对象暂不可用', 502, 'upstream_failed')
  }
}

function sourceHeaders(versionId: string): Record<string, string> {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Accept-Ranges': 'bytes',
    'Content-Disposition': `inline; filename="${safeFileName(versionId)}"`,
  }
}

async function sourceResponse(
  upstream: Response,
  contentType: string,
  versionId: string,
): Promise<HttpResult> {
  const partial = upstream.status === 416
  let bytes: Buffer
  if (partial) {
    await upstream.body?.cancel().catch(() => undefined)
    bytes = Buffer.alloc(0)
  } else {
    const read = await readBoundedResponse(upstream, resolveApiUploadLimits().binaryBytes)
    if (!read.ok) {
      accessFail('FRAME_SOURCE_UPSTREAM_FAILED', '素材对象暂不可用', 502, 'upstream_failed')
    }
    bytes = read.bytes
  }
  const headers = sourceHeaders(versionId)
  const contentRange = upstream.headers.get('content-range')
  if (contentRange !== null) headers['Content-Range'] = contentRange
  headers['Content-Length'] = String(bytes.length)
  return {
    status: upstream.status,
    body: bytes,
    contentType: partial ? 'application/octet-stream' : contentType,
    headers,
  }
}

export async function readSourceVideo(
  deps: SourceDeps,
  versionId: string,
  rangeHeader: string | undefined,
): Promise<HttpResult> {
  await ensureSourceReady(deps, versionId)
  const caller = { ownerNamespace: deps.ownerNamespace, actorId: deps.userId }
  const version = await readyVersion(deps, caller, versionId)
  const grantUrl = await readGrantUrl(deps, caller, versionId)
  const upstream = await fetchUpstream(grantUrl, rangeOf(rangeHeader))
  if (upstream.status !== 200 && upstream.status !== 206 && upstream.status !== 416) {
    accessFail('FRAME_SOURCE_UPSTREAM_FAILED', '素材对象暂不可用', 502, 'upstream_status')
  }
  return sourceResponse(upstream, version.contentType, versionId)
}
