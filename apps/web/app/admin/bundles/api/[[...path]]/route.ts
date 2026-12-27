import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../../../lib/api-base.ts'
import { sameOriginRequest, jsonError } from '../../../../../lib/identity-proxy.ts'
import {
  readBoundedStream,
  readBoundedResponseText,
  requestSignalWithTimeout,
} from '../../../../../lib/proxy-body.ts'

export const dynamic = 'force-dynamic'

function endpoint(request: Request) {
  const url = new URL(request.url)
  if (url.search) return
  const path = url.pathname.slice('/admin/bundles/api'.length)
  if (request.method === 'GET' && /^(?:\/[a-f0-9]{64})?$/u.test(path)) return path
  if (request.method === 'POST' && /^\/(?:preflight|publish|[a-f0-9]{64}\/withdraw)$/u.test(path)) return path
  return undefined
}

function unavailable() {
  return jsonError(502, 'BUNDLE_UNAVAILABLE', '批次服务暂不可用')
}

async function forward(request: Request) {
  const path = endpoint(request)
  if (path === undefined) return jsonError(404, 'NOT_FOUND', '请求不存在')
  if (!sameOriginRequest(request)) return jsonError(403, 'FORBIDDEN', '请求来源不符')
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return jsonError(401, 'UNAUTHORIZED', '请先登录')
  const base = resolveBusinessApiBase()
  if (!base) return unavailable()
  const init = await prepare(request, cookie)
  if (init instanceof Response) return init
  try {
    const res = await fetch(base + '/v1/admin/bundles' + path, init)
    return await respond(res)
  } catch {
    return unavailable()
  }
}

async function prepare(request: Request, cookie: string): Promise<RequestInit | Response> {
  const headers = new Headers({ Cookie: cookie, Accept: 'application/json' })
  const origin = request.headers.get('origin')
  if (origin) headers.set('Origin', origin)
  const init: RequestInit = {
    method: request.method,
    headers,
    cache: 'no-store',
    redirect: 'error',
    signal: requestSignalWithTimeout(request, 60000),
  }
  if (request.method === 'POST') {
    if (
      !origin ||
      request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
    )
      return jsonError(400, 'INVALID_INPUT', '请求格式不正确')
    const body = await readBoundedStream(request.body, 4096)
    if (!body.ok) return jsonError(body.tooLarge ? 413 : 400, 'INVALID_INPUT', '无法读取请求')
    headers.set('Content-Type', 'application/json')
    init.body = new TextDecoder().decode(body.bytes)
  }
  return init
}
async function respond(res: Response) {
  if (!res.ok) {
    await res.body?.cancel()
    return jsonError(res.status, 'BUNDLE_ERROR', '批次操作未完成')
  }
  const text = res.status === 204 ? null : await readBoundedResponseText(res, 16 * 1024 * 1024)
  if (text === undefined || (text !== null && !res.headers.get('content-type')?.includes('application/json')))
    return unavailable()
  return new Response(text, {
    status: res.status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
export { forward as GET, forward as POST }
