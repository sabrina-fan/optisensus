import { accessFail } from './access-policy.js'
import type { DepthArtifactRecord } from './depth-store-types.js'
import type { PlatformReadGrant } from './platform-assets.client.js'

export type DepthVideoStream = {
  readonly status: 200
  readonly contentType: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: ReadableStream<Uint8Array>
  readonly release: () => Promise<void>
}

const VIDEO_FETCH_TIMEOUT_MS = 60_000

export function validReadGrant(grant: PlatformReadGrant, versionId: string, now: number): boolean {
  if (grant.purpose !== 'transfer' || grant.method !== 'GET') return false
  if (grant.versionId !== versionId) return false
  const expiresAt = Date.parse(grant.expiresAt)
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return false
  try {
    const url = new URL(grant.url)
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
  } catch {
    return false
  }
}

function invalidVideoResponse(): never {
  accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_video_invalid')
}

function upstreamVideoError(status: number): never {
  if (status === 403 || status === 404) {
    accessFail(
      'ASSET_VERSION_UNAVAILABLE',
      '素材版本不可用，请重新选择或上传',
      409,
      'platform_version_unavailable',
    )
  }
  if (status >= 500) {
    accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
  }
  accessFail('PLATFORM_REQUEST_FAILED', '中台拒绝或无法完成请求', 502, 'platform_rejected')
}

function platformUnavailable(): never {
  accessFail('PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试', 503, 'platform_unavailable')
}

async function fetchUpstream(url: string, accept: string, controller: AbortController): Promise<Response> {
  const timer = setTimeout(() => controller.abort(), VIDEO_FETCH_TIMEOUT_MS)
  try {
    return await fetch(url, {
      method: 'GET',
      headers: { Accept: accept },
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    })
  } catch {
    platformUnavailable()
  } finally {
    clearTimeout(timer)
  }
}

function validUpstreamResponse(
  upstream: Response,
  artifact: DepthArtifactRecord,
): ReadableStream<Uint8Array> {
  if (upstream.status !== 200) upstreamVideoError(upstream.status)
  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  const contentLength = upstream.headers.get('content-length')
  const body = upstream.body
  if (
    !contentType.startsWith('video/x-msvideo') ||
    contentLength !== String(artifact.bytes) ||
    body === null
  ) {
    invalidVideoResponse()
  }
  return body
}

function videoHeaders(jobId: string, artifact: DepthArtifactRecord): Record<string, string> {
  return {
    'Content-Disposition': `attachment; filename="depth-${jobId}.avi"`,
    'Content-Length': String(artifact.bytes),
    'X-Content-Type-Options': 'nosniff',
    'X-Depth-Frames': String(artifact.frameCount),
    'X-Depth-Interval-Ms': String(artifact.frameIntervalMs),
    'X-Depth-Sha256': artifact.sha256,
    'X-Depth-Timebase-Numerator': String(artifact.timeBaseNumerator),
    'X-Depth-Timebase-Denominator': String(artifact.timeBaseDenominator),
  }
}

export async function openVideoStream(
  jobId: string,
  artifact: DepthArtifactRecord,
  grant: PlatformReadGrant,
  signal?: AbortSignal,
): Promise<DepthVideoStream> {
  if (!validReadGrant(grant, artifact.platformVersionId, Date.now())) invalidVideoResponse()
  const controller = new AbortController()
  const stop = (): void => controller.abort()
  if (signal?.aborted) controller.abort()
  else signal?.addEventListener('abort', stop, { once: true })
  const upstream = await fetchUpstream(grant.url, artifact.contentType, controller).catch(
    (error: unknown) => {
      signal?.removeEventListener('abort', stop)
      throw error
    },
  )
  const release = async (): Promise<void> => {
    signal?.removeEventListener('abort', stop)
    controller.abort()
    await upstream.body?.cancel().catch(() => undefined)
  }
  try {
    const body = validUpstreamResponse(upstream, artifact)
    return {
      status: 200,
      contentType: artifact.contentType,
      headers: videoHeaders(jobId, artifact),
      body,
      release,
    }
  } catch (error) {
    await release()
    throw error
  }
}
