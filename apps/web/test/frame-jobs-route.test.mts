import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GET, POST } from '../app/api/cy/frame-jobs/[...path]/route.ts'
import { proxyFrameJobsToBusinessApi } from '../lib/frame-jobs-proxy.ts'
import {
  FRAME_JOBS_BASE_PATH as BASE_PATH,
  sameOriginHeaders,
  statusAndCode,
} from './support/frame-jobs-route-shared.mts'
import { runSourceAndPreviewFlow, runStudioRoutesFlow } from './support/frame-jobs-route-studio.mts'
import { runUploadGrantFlow } from './support/frame-jobs-route-upload.mts'
import { jsonRequest, withUpstream, type Observation } from './support/route-upstream.mts'

type ForwardRun = {
  readonly observations: Observation[]
  readonly created: Response
  readonly resumed: Response
  readonly reconciled: Response
}

async function forwardThreeRequests(): Promise<ForwardRun> {
  const observations: Observation[] = []
  const responses: Response[] = []
  await withUpstream(
    (observation) => {
      observations.push(observation)
      return { status: 201, body: JSON.stringify({ status: 'ok', job: { jobId: 'tsk_1' }, replayed: false }) }
    },
    async () => {
      responses.push(
        await POST(
          jsonRequest(BASE_PATH, {
            method: 'POST',
            headers: sameOriginHeaders({
              Cookie: 'better-auth.session_token=signed.session',
              'User-Agent': 'synthetic-browser',
            }),
            body: JSON.stringify({ intentKey: 'cy-frame-1', attachmentsBefore: 2 }),
          }),
        ),
        await GET(
          jsonRequest(`${BASE_PATH}/tsk_1/events?after=3`, {
            headers: { Cookie: 'better-auth.session_token=signed.session', 'Last-Event-ID': '3' },
          }),
        ),
        await POST(
          jsonRequest(`${BASE_PATH}/tsk_1/reconcile`, {
            method: 'POST',
            headers: sameOriginHeaders({ Cookie: 'better-auth.session_token=signed.session' }),
          }),
        ),
      )
    },
  )
  const [created, resumed, reconciled] = responses
  if (created === undefined || resumed === undefined || reconciled === undefined) {
    throw new Error('应记录创建、查询与查单三条响应')
  }
  return { observations, created, resumed, reconciled }
}

async function assertCreatedResponse(created: Response): Promise<void> {
  assert.equal(created.status, 201)
  assert.equal(created.headers.get('cache-control'), 'no-store')
  assert.equal(created.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(created.headers.get('referrer-policy'), 'no-referrer')
  assert.deepEqual(await created.json(), { status: 'ok', job: { jobId: 'tsk_1' }, replayed: false })
}

function assertForwarding(observations: Observation[]): void {
  assert.equal(observations.length, 3)
  const createObservation = observations[0]
  const readObservation = observations[1]
  const reconcileObservation = observations[2]
  assert.ok(createObservation)
  assert.ok(readObservation)
  assert.ok(reconcileObservation)
  assert.equal(createObservation.method, 'POST')
  assert.equal(
    createObservation.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/frame-jobs',
  )
  assert.equal(createObservation.cookie, 'better-auth.session_token=signed.session')
  assert.equal(createObservation.origin, 'http://127.0.0.1')
  assert.equal(createObservation.userAgent, 'synthetic-browser')
  assert.ok(createObservation.contentType)
  assert.match(createObservation.contentType, /application\/json/u)
  assert.equal(createObservation.body, '{"intentKey":"cy-frame-1","attachmentsBefore":2}')
  assert.equal(readObservation.method, 'GET')
  assert.equal(
    readObservation.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/frame-jobs/tsk_1/events?after=3',
  )
  assert.equal(readObservation.lastEventId, '3')
  assert.equal(
    reconcileObservation.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/frame-jobs/tsk_1/reconcile',
  )
  assert.equal(reconcileObservation.contentType, undefined)
  assert.equal(reconcileObservation.body, '')
}

test('取帧 BFF 转发创建、查询、查单与事件游标，并保留安全响应头', async () => {
  const run = await forwardThreeRequests()
  await assertCreatedResponse(run.created)
  assert.equal(run.resumed.status, 201)
  assert.equal(run.reconciled.status, 201)
  assertForwarding(run.observations)
})

test('取帧 BFF 透传 SSE 流并设置禁止缓冲与缓存的响应头', async () => {
  await withUpstream(
    () => ({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
      body: 'id: 1\nevent: task\ndata: {"seq":1}\n\nid: 2\nevent: end\ndata: {"status":"succeeded"}\n\n',
    }),
    async () => {
      const response = await GET(
        jsonRequest(`${BASE_PATH}/tsk_1/events/stream?after=0`, {
          headers: { Accept: 'text/event-stream', Cookie: 'better-auth.session_token=signed.session' },
        }),
      )
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8')
      assert.equal(response.headers.get('cache-control'), 'no-store, no-transform')
      assert.equal(response.headers.get('x-accel-buffering'), 'no')
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
      assert.match(await response.text(), /event: end/u)
    },
  )
})

test('取帧 BFF 拒绝跨站、非法路径、错误方法、超限请求与不可用上游', async () => {
  let called = false
  await withUpstream(
    () => {
      called = true
      return { status: 200, body: '{}' }
    },
    async () => {
      const crossSite = await POST(
        jsonRequest(BASE_PATH, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://attacker.example',
            'Sec-Fetch-Site': 'cross-site',
          },
          body: '{}',
        }),
      )
      assert.deepEqual(await statusAndCode(crossSite), { status: 403, code: 'FRAME_JOB_ORIGIN_FORBIDDEN' })
      const traversal = await GET(jsonRequest(`${BASE_PATH}/tsk_1%2F..%2Fadmin`))
      assert.deepEqual(await statusAndCode(traversal), { status: 400, code: 'FRAME_JOB_INVALID_PATH' })
      const wrongMethod = await proxyFrameJobsToBusinessApi(
        new Request(`http://127.0.0.1${BASE_PATH}`, { method: 'DELETE' }),
      )
      assert.equal(wrongMethod.status, 405)
      assert.equal(wrongMethod.headers.get('allow'), 'GET, POST')
      const wrongPost = await POST(
        jsonRequest(`${BASE_PATH}/tsk_1`, { method: 'POST', headers: sameOriginHeaders(), body: '{}' }),
      )
      assert.deepEqual(await statusAndCode(wrongPost), { status: 405, code: 'FRAME_JOB_METHOD_NOT_ALLOWED' })
      assert.equal(wrongPost.headers.get('allow'), 'GET')
      const oversized = await POST(
        jsonRequest(BASE_PATH, {
          method: 'POST',
          headers: sameOriginHeaders(),
          body: 'x'.repeat(1024 * 1024 + 1),
        }),
      )
      assert.deepEqual(await statusAndCode(oversized), { status: 413, code: 'FRAME_JOB_PAYLOAD_TOO_LARGE' })
    },
  )
  assert.equal(called, false)
})

test('取帧 BFF 将上游故障与非法响应归一为 503/502', async () => {
  await withUpstream(
    () => ({ status: 500, body: '{"error":"internal"}' }),
    async () => {
      const response = await GET(jsonRequest(`${BASE_PATH}/tsk_1`))
      assert.deepEqual(await statusAndCode(response), { status: 503, code: 'FRAME_JOB_UPSTREAM_UNAVAILABLE' })
      const stream = await GET(jsonRequest(`${BASE_PATH}/tsk_1/events/stream`))
      assert.deepEqual(await statusAndCode(stream), { status: 503, code: 'FRAME_JOB_UPSTREAM_UNAVAILABLE' })
    },
  )
  await withUpstream(
    () => ({ status: 200, body: 'not-json' }),
    async () => {
      const response = await GET(jsonRequest(`${BASE_PATH}/tsk_1`))
      assert.deepEqual(await statusAndCode(response), {
        status: 502,
        code: 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID',
      })
    },
  )
})

test('Studio BFF 将素材、就绪与预览路由映射到项目级业务接口并去除上传授权链接', async () => {
  await runStudioRoutesFlow()
})

test('Studio BFF 转发源视频 Range/416 与预览二进制，拒绝危险类型并保留安全头', async () => {
  await runSourceAndPreviewFlow()
})

test('Studio BFF 上传分片服务端续签授权并转发 COS PUT，浏览器不接触授权链接', async () => {
  await runUploadGrantFlow()
})
