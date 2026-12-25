import type { IncomingMessage, ServerResponse } from 'node:http'
import { readBody } from './frame-studio-platform-http-utils.mts'
import type { PlatformState, UploadSourceInfo } from './frame-studio-platform-state.mts'

export function forwardedHeaders(request: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const name of ['authorization', 'content-type', 'range', 'x-trace-id', 'accept']) {
    const value = request.headers[name]
    if (typeof value === 'string') headers[name] = value
  }
  return headers
}

function responseHeadersOf(upstream: Response): Record<string, string> {
  const responseHeaders: Record<string, string> = {}
  for (const name of ['content-type', 'content-range', 'content-length', 'accept-ranges', 'cache-control']) {
    const value = upstream.headers.get(name)
    if (value !== null) responseHeaders[name] = value
  }
  return responseHeaders
}

function parseUploadedVersion(bytes: Buffer): UploadSourceInfo | undefined {
  try {
    const parsed = JSON.parse(bytes.toString('utf8')) as { version?: Record<string, unknown> }
    const version = parsed.version
    if (version === undefined) return undefined
    if (typeof version.versionId !== 'string') return undefined
    if (typeof version.fileName !== 'string') return undefined
    if (typeof version.sha256 !== 'string') return undefined
    if (typeof version.contentType !== 'string') return undefined
    if (typeof version.byteSize !== 'number') return undefined
    return {
      versionId: version.versionId,
      fileName: version.fileName,
      sha256: version.sha256,
      contentType: version.contentType,
      byteSize: version.byteSize,
    }
  } catch {
    return undefined
  }
}

function trackUploadedSource(state: PlatformState, bytes: Buffer): void {
  const info = parseUploadedVersion(bytes)
  if (info === undefined) return
  const resolve = state.resolveUploadSource
  if (resolve === undefined) return
  const sourcePath = resolve(info)
  if (sourcePath !== undefined) state.sources.set(info.versionId, { path: sourcePath })
}

function shouldTrackUpload(
  state: PlatformState,
  method: string,
  upstream: Response,
  pathname: string,
): boolean {
  if (method !== 'POST') return false
  if (!upstream.ok) return false
  if (!/^\/v1\/storage\/uploads\/[^/]+\/complete$/u.test(pathname)) return false
  return state.resolveUploadSource !== undefined
}

export async function proxyToAssets(
  state: PlatformState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
  const headers = forwardedHeaders(request)
  const method = request.method ?? 'GET'
  const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(request)
  const upstream = await fetch(`${state.assetsUrl}${url.pathname}${url.search}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
  })
  const responseHeaders = responseHeadersOf(upstream)
  const bytes = Buffer.from(await upstream.arrayBuffer())
  if (shouldTrackUpload(state, method, upstream, url.pathname)) trackUploadedSource(state, bytes)
  response.writeHead(upstream.status, responseHeaders)
  response.end(bytes)
}
