import assert from 'node:assert/strict'
import { GET, POST } from '../../app/api/cy/frame-jobs/[...path]/route.ts'
import { FRAME_JOBS_BASE_PATH, sameOriginHeaders, statusAndCode } from './frame-jobs-route-shared.mts'
import { jsonRequest, withUpstream, type Observation } from './route-upstream.mts'

const UPLOAD_BODY =
  '{"status":"ok","upload":{"uploadId":"upl_1","status":"pending","uploadGrant":{"url":"http://127.0.0.1/secret","method":"PUT"}}}'

async function assertAssetListAndUpload(observations: Observation[]): Promise<void> {
  const assets = await GET(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets`, {
      headers: { Cookie: 'better-auth.session_token=signed.session' },
    }),
  )
  assert.equal(assets.status, 200)
  assert.equal(observations[0]?.url, '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/assets')
  assert.equal(observations[0]?.method, 'GET')
  const created = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads`, {
      method: 'POST',
      headers: sameOriginHeaders({ Cookie: 'better-auth.session_token=signed.session' }),
      body: JSON.stringify({ fileName: 'clip.mp4', contentType: 'video/mp4', byteSize: 10 }),
    }),
  )
  assert.equal(created.status, 201)
  assert.equal(
    observations[1]?.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/assets/uploads',
  )
  const createdText = await created.text()
  assert.doesNotMatch(createdText, /uploadGrant|secret/u)
  assert.match(createdText, /upl_1/u)
}

async function assertUploadDetailCompleteAndReadiness(observations: Observation[]): Promise<void> {
  const detail = await GET(jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/upl_1`))
  assert.equal(detail.status, 200)
  assert.equal(
    observations[2]?.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/assets/uploads/upl_1',
  )
  const complete = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/upl_1/complete`, {
      method: 'POST',
      headers: sameOriginHeaders(),
      body: JSON.stringify({ sha256: 'a'.repeat(64) }),
    }),
  )
  assert.equal(complete.status, 200)
  assert.equal(
    observations[3]?.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/assets/uploads/upl_1/complete',
  )
  const readiness = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/source-readiness`, {
      method: 'POST',
      headers: sameOriginHeaders(),
      body: JSON.stringify({ kind: 'upload', uploadId: 'upl_1' }),
    }),
  )
  assert.equal(readiness.status, 200)
  assert.equal(
    observations[4]?.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/frame-jobs/source-readiness',
  )
  assert.equal(observations[4]?.body, '{"kind":"upload","uploadId":"upl_1"}')
}

async function assertPreviewLinkRoutes(observations: Observation[]): Promise<void> {
  const issue = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/tsk_1/preview-links`, {
      method: 'POST',
      headers: sameOriginHeaders(),
      body: '{}',
    }),
  )
  assert.equal(issue.status, 200)
  assert.equal(observations[5]?.url?.endsWith('/frame-jobs/tsk_1/preview-links'), true)
  const refresh = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/tsk_1/preview-links/refresh`, {
      method: 'POST',
      headers: sameOriginHeaders(),
      body: '{}',
    }),
  )
  assert.equal(refresh.status, 200)
  const revoke = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/tsk_1/preview-revoke`, {
      method: 'POST',
      headers: sameOriginHeaders(),
      body: '{}',
    }),
  )
  assert.equal(revoke.status, 200)
  const expired = await GET(jsonRequest(`${FRAME_JOBS_BASE_PATH}/tsk_1/preview/tok_1`))
  assert.deepEqual(await statusAndCode(expired), { status: 410, code: 'PREVIEW_LINK_EXPIRED' })
}

async function postLifecycle(path: string, body?: unknown) {
  const headers = sameOriginHeaders({ Cookie: 'better-auth.session_token=signed.session' })
  return POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}${path}`, {
      method: 'POST',
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  )
}

function expectLifecycleSent(
  sent: Observation[],
  index: number,
  tail: string,
  body: string,
  contentType: string | undefined,
): void {
  const item = sent[index]
  assert.ok(item !== undefined)
  assert.equal(String(item.url).endsWith(`/frame-jobs/tsk_1/${tail}`), true)
  assert.equal(item.method, 'POST')
  assert.equal(item.contentType, contentType)
  assert.equal(item.body, body)
}

async function assertLifecycleRoutes(observations: Observation[]): Promise<void> {
  const start = observations.length
  const expires = '2030-01-01T00:00:00.000Z'
  assert.equal((await postLifecycle('/tsk_1/authorization', { authorizationExpiresAt: expires })).status, 200)
  assert.equal((await postLifecycle('/tsk_1/cancel')).status, 200)
  const retryAuth = { intentKey: 'cy-studio-retry', authorizationExpiresAt: expires }
  assert.equal((await postLifecycle('/tsk_1/retry', retryAuth)).status, 200)
  const sent = observations.slice(start)
  assert.equal(sent.length, 3)
  expectLifecycleSent(
    sent,
    0,
    'authorization',
    JSON.stringify({ authorizationExpiresAt: expires }),
    'application/json',
  )
  expectLifecycleSent(sent, 1, 'cancel', '', undefined)
  expectLifecycleSent(sent, 2, 'retry', JSON.stringify(retryAuth), 'application/json')
  const badTail = await postLifecycle('/tsk_1/retry/extra', {})
  assert.deepEqual(await statusAndCode(badTail), { status: 400, code: 'FRAME_JOB_INVALID_PATH' })
}

async function assertInvalidStudioPaths(): Promise<void> {
  const badGrant = await POST(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/upl_1/check`, {
      method: 'POST',
      headers: sameOriginHeaders(),
      body: '{}',
    }),
  )
  assert.deepEqual(await statusAndCode(badGrant), { status: 400, code: 'FRAME_JOB_INVALID_PATH' })
  const badUploadId = await GET(jsonRequest(`${FRAME_JOBS_BASE_PATH}/assets/uploads/..%2Fadmin`))
  assert.deepEqual(await statusAndCode(badUploadId), { status: 400, code: 'FRAME_JOB_INVALID_PATH' })
}

export async function runStudioRoutesFlow(): Promise<void> {
  const observations: Observation[] = []
  await withUpstream(
    (observation) => {
      observations.push(observation)
      if (observation.url?.endsWith('/assets/uploads')) {
        return { status: 201, body: UPLOAD_BODY }
      }
      if (observation.url?.includes('/preview/')) {
        return {
          status: 410,
          body: '{"status":"error","code":"PREVIEW_LINK_EXPIRED","message":"预览链接已过期"}',
        }
      }
      return { status: 200, body: '{"status":"ok"}' }
    },
    async () => {
      await assertAssetListAndUpload(observations)
      await assertUploadDetailCompleteAndReadiness(observations)
      await assertPreviewLinkRoutes(observations)
      await assertLifecycleRoutes(observations)
      await assertInvalidStudioPaths()
    },
  )
}

type SourceMode = 'video206' | 'html' | 'expired' | 'preview'
type SourceState = { mode: SourceMode }

function sourceReply(mode: SourceMode): {
  status: number
  headers: Record<string, string>
  body: string
} {
  if (mode === 'video206') {
    return {
      status: 206,
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Range': 'bytes 0-7/100',
        'Content-Length': '8',
        'Accept-Ranges': 'bytes',
        'Content-Disposition': 'inline',
      },
      body: 'MP4BYTES',
    }
  }
  if (mode === 'html') {
    return { status: 200, headers: { 'Content-Type': 'text/html' }, body: '<h1>x</h1>' }
  }
  if (mode === 'expired') {
    return {
      status: 416,
      headers: { 'Content-Type': 'application/json' },
      body: '{"status":"error","code":"RANGE_NOT_SATISFIABLE"}',
    }
  }
  return {
    status: 200,
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=60' },
    body: 'JPEGDATA',
  }
}

async function assertSourceAndPreview(observations: Observation[], state: SourceState): Promise<void> {
  const source = await GET(
    jsonRequest(`${FRAME_JOBS_BASE_PATH}/sources/astv_1/video`, {
      headers: { Range: 'bytes=0-7', Cookie: 'better-auth.session_token=signed.session' },
    }),
  )
  assert.equal(source.status, 206)
  assert.equal(source.headers.get('content-type'), 'video/mp4')
  assert.equal(source.headers.get('content-range'), 'bytes 0-7/100')
  assert.equal(source.headers.get('content-length'), '8')
  assert.equal(source.headers.get('accept-ranges'), 'bytes')
  assert.equal(source.headers.get('content-disposition'), 'inline')
  assert.equal(source.headers.get('cache-control'), 'no-store')
  assert.equal(source.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(source.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(await source.text(), 'MP4BYTES')
  assert.equal(observations[0]?.range, 'bytes=0-7')
  assert.equal(
    observations[0]?.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/frame-jobs/sources/astv_1/video',
  )
  state.mode = 'html'
  const unsafe = await GET(jsonRequest(`${FRAME_JOBS_BASE_PATH}/sources/astv_1/video`))
  assert.deepEqual(await statusAndCode(unsafe), {
    status: 502,
    code: 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID',
  })
  state.mode = 'expired'
  const rangeError = await GET(jsonRequest(`${FRAME_JOBS_BASE_PATH}/sources/astv_1/video`))
  assert.deepEqual(await statusAndCode(rangeError), { status: 416, code: 'RANGE_NOT_SATISFIABLE' })
  state.mode = 'preview'
  const preview = await GET(jsonRequest(`${FRAME_JOBS_BASE_PATH}/tsk_1/preview/tok_1`))
  assert.equal(preview.status, 200)
  assert.equal(preview.headers.get('content-type'), 'image/jpeg')
  assert.equal(preview.headers.get('cache-control'), 'no-store')
  assert.equal(preview.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(await preview.text(), 'JPEGDATA')
  assert.equal(
    observations.at(-1)?.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/frame-jobs/tsk_1/preview/tok_1',
  )
}

export async function runSourceAndPreviewFlow(): Promise<void> {
  const observations: Observation[] = []
  const state: SourceState = { mode: 'video206' }
  await withUpstream(
    (observation) => {
      observations.push(observation)
      return sourceReply(state.mode)
    },
    async () => {
      await assertSourceAndPreview(observations, state)
    },
  )
}
