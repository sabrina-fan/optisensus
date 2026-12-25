import assert from 'node:assert/strict'
import { createServer, type ServerResponse } from 'node:http'
import { GET, POST } from '../../app/api/cy/frame-jobs/[...path]/route.ts'
import { FRAME_JOBS_BASE_PATH, sameOriginHeaders, statusAndCode } from './frame-jobs-route-shared.mts'
import { jsonRequest } from './route-upstream.mts'

type Captured = { method?: string; url?: string; headers: Record<string, unknown>; body: Buffer }
type GrantMode = 'ok' | 'denied' | 'put_conflict' | 'put_fail'
type UploadState = { grantMode: GrantMode; port: number }

function sendError(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(body)
}

function sendGrant(response: ServerResponse, state: UploadState): void {
  if (state.grantMode === 'denied') {
    sendError(response, 403, '{"status":"error","code":"UPLOAD_GRANT_FORBIDDEN","message":"无权续签"}')
    return
  }
  response.writeHead(200, { 'Content-Type': 'application/json' })
  response.end(
    JSON.stringify({
      status: 'ok',
      upload: {
        uploadId: 'upl_1',
        contentType: 'video/mp4',
        uploadGrant: {
          url: `http://127.0.0.1:${state.port}/v1/cos/grants/g1?sig=fresh`,
          method: 'PUT',
        },
      },
    }),
  )
}

function sendGrantPut(response: ServerResponse, grantMode: GrantMode): void {
  if (grantMode === 'put_conflict') {
    sendError(response, 409, '{"status":"error","code":"UPLOAD_PART_EXISTS","message":"分片已完成"}')
    return
  }
  if (grantMode === 'put_fail') {
    sendError(response, 503, '{"status":"error","code":"COS_UNAVAILABLE","message":"暂不可用"}')
    return
  }
  response.writeHead(200, { 'Content-Type': 'application/json' })
  response.end('{"status":"ok"}')
}

function routeUploadRequest(response: ServerResponse, method: string, url: string, state: UploadState): void {
  if (method === 'POST' && url.endsWith('/assets/uploads/upl_1/grant')) {
    sendGrant(response, state)
    return
  }
  if (method === 'PUT' && url.startsWith('/v1/cos/grants/g1')) {
    sendGrantPut(response, state.grantMode)
    return
  }
  sendError(response, 404, '{"status":"error","code":"NOT_FOUND"}')
}

function createUploadServer(captured: Captured[], state: UploadState) {
  return createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const body = Buffer.concat(chunks)
      captured.push({
        method: request.method ?? '',
        url: request.url ?? '',
        headers: request.headers,
        body,
      })
      routeUploadRequest(response, request.method ?? '', request.url ?? '', state)
    })
  })
}

async function assertGrantRenewedPartPut(captured: Captured[], part: Uint8Array<ArrayBuffer>): Promise<void> {
  const ok = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/upl_1/parts/2`, {
      method: 'POST',
      headers: sameOriginHeaders({
        'Content-Type': 'video/mp4',
        Cookie: 'better-auth.session_token=signed.session',
      }),
      body: part,
    }),
  )
  assert.equal(ok.status, 200)
  const okBody = await ok.json()
  assert.deepEqual(okBody, { status: 'ok', partNumber: 2, uploadId: 'upl_1' })
  assert.equal(captured.length, 2)
  assert.equal(captured[0]?.method, 'POST')
  assert.equal(
    captured[0]?.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/assets/uploads/upl_1/grant',
  )
  assert.equal(captured[0]?.headers.cookie, 'better-auth.session_token=signed.session')
  assert.equal(captured[0]?.headers.origin, 'http://127.0.0.1')
  assert.equal(captured[1]?.method, 'PUT')
  assert.equal(captured[1]?.url, '/v1/cos/grants/g1?sig=fresh&partNumber=2')
  assert.equal(captured[1]?.headers['content-type'], 'video/mp4')
  assert.equal(captured[1]?.headers.cookie, undefined)
  assert.deepEqual([...captured[1]!.body], [1, 2, 3, 4, 5])
  const responseText = JSON.stringify(okBody)
  assert.doesNotMatch(responseText, /sig=fresh|cos\/grants/u)
}

async function assertInvalidUploadMethodsAndOrigin(part: Uint8Array<ArrayBuffer>): Promise<void> {
  const getPart = await GET(jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/upl_1/parts/2`))
  assert.equal(getPart.status, 405)
  assert.equal(getPart.headers.get('allow'), 'POST')
  const crossOrigin = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/upl_1/parts/2`, {
      method: 'POST',
      headers: {
        'Content-Type': 'video/mp4',
        Origin: 'https://evil.example',
        'Sec-Fetch-Site': 'cross-site',
      },
      body: part,
    }),
  )
  assert.deepEqual(await statusAndCode(crossOrigin), { status: 403, code: 'FRAME_JOB_ORIGIN_FORBIDDEN' })
}

async function assertGrantFailures(part: Uint8Array<ArrayBuffer>, state: UploadState): Promise<void> {
  state.grantMode = 'denied'
  const denied = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/upl_1/parts/1`, {
      method: 'POST',
      headers: sameOriginHeaders({ 'Content-Type': 'video/mp4' }),
      body: part,
    }),
  )
  assert.deepEqual(await statusAndCode(denied), { status: 403, code: 'UPLOAD_GRANT_FORBIDDEN' })

  state.grantMode = 'put_conflict'
  const conflict = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/upl_1/parts/1`, {
      method: 'POST',
      headers: sameOriginHeaders({ 'Content-Type': 'video/mp4' }),
      body: part,
    }),
  )
  assert.deepEqual(await statusAndCode(conflict), { status: 409, code: 'UPLOAD_PART_EXISTS' })

  state.grantMode = 'put_fail'
  const unavailable = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/upl_1/parts/1`, {
      method: 'POST',
      headers: sameOriginHeaders({ 'Content-Type': 'video/mp4' }),
      body: part,
    }),
  )
  assert.deepEqual(await statusAndCode(unavailable), {
    status: 503,
    code: 'FRAME_JOB_UPSTREAM_UNAVAILABLE',
  })
}

export async function runUploadGrantFlow(): Promise<void> {
  const captured: Captured[] = []
  const state: UploadState = { grantMode: 'ok', port: 0 }
  const server = createUploadServer(captured, state)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('no address')
  state.port = address.port
  const previous = process.env.OPTISENSUS_API_BASE_URL
  process.env.OPTISENSUS_API_BASE_URL = `http://127.0.0.1:${address.port}`
  try {
    const part = new Uint8Array([1, 2, 3, 4, 5])
    await assertGrantRenewedPartPut(captured, part)
    await assertInvalidUploadMethodsAndOrigin(part)
    await assertGrantFailures(part, state)
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_API_BASE_URL
    else process.env.OPTISENSUS_API_BASE_URL = previous
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
