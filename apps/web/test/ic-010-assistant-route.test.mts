import assert from 'node:assert/strict'
import test from 'node:test'
import { proxyCanvasArchiveToBusinessApi } from '../lib/canvas-archive-proxy.ts'
import { jsonRequest, withUpstream } from './support/route-upstream.mts'

const sessionCookie = 'better-auth.session_token=synthetic'
const sameOriginHeaders = {
  Origin: 'http://127.0.0.1',
  'Sec-Fetch-Site': 'same-origin',
}

type Reply = { status: number; headers?: Record<string, string>; body?: string }

function jsonReply(status: number, body: unknown): Reply {
  return { status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

function writeHeaders(): Record<string, string> {
  return { ...sameOriginHeaders, Cookie: sessionCookie, 'Content-Type': 'application/json' }
}

function proxy(path: string, init?: RequestInit): Promise<Response> {
  return proxyCanvasArchiveToBusinessApi(jsonRequest(path, init))
}

test('IC-010 画布助手代理映射授权与运行路径', async () => {
  const observations: Array<{ method: string | undefined; url: string | undefined; body: string }> = []
  const replies = [
    jsonReply(200, { status: 'ok', grants: [] }),
    jsonReply(201, { status: 'ok', grant: { id: 'cag_1' }, token: 'mcp_synthetic' }),
    jsonReply(200, { status: 'ok', reply: '已完成', toolResults: [], change: null, canvasVersion: 1 }),
  ]
  await withUpstream(
    (observation) => {
      observations.push({ method: observation.method, url: observation.url, body: observation.body })
      return replies.shift() ?? { status: 500 }
    },
    async () => {
      const list = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/assistant/grants', {
        method: 'GET',
        headers: { Cookie: sessionCookie },
      })
      assert.equal(list.status, 200)
      const created = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/assistant/grants', {
        method: 'POST',
        headers: writeHeaders(),
        body: JSON.stringify({ allowedTools: ['get_canvas_summary'], allowedNodeIds: ['text-1'] }),
      })
      assert.equal(created.status, 201)
      assert.equal((await created.json()).token, 'mcp_synthetic')
      const run = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/assistant/run', {
        method: 'POST',
        headers: writeHeaders(),
        body: JSON.stringify({ purpose: 'text.generate', profileKey: 'assistant-canvas' }),
      })
      assert.equal(run.status, 200)
      assert.deepEqual(
        observations.map((item) => `${item.method} ${item.url}`),
        [
          'GET /v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/assistant/grants',
          'POST /v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/assistant/grants',
          'POST /v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/assistant/run',
        ],
      )
    },
  )
})

test('IC-010 画布助手代理映射变更详情、确认与审计路径', async () => {
  const observations: Array<{ method: string | undefined; url: string | undefined }> = []
  const replies = [
    jsonReply(200, { status: 'ok', change: { id: 'chg_1' } }),
    jsonReply(200, { status: 'ok', changes: [] }),
    jsonReply(200, { status: 'ok', change: { id: 'chg_1' }, canvas: { id: 'prj_1', version: 2 } }),
    jsonReply(200, { status: 'ok', audit: [] }),
  ]
  await withUpstream(
    (observation) => {
      observations.push({ method: observation.method, url: observation.url })
      return replies.shift() ?? { status: 500 }
    },
    async () => {
      const detail = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/assistant/changes/chg_1', {
        method: 'GET',
        headers: { Cookie: sessionCookie },
      })
      assert.equal(detail.status, 200)
      const changes = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/assistant/changes?status=pending', {
        method: 'GET',
        headers: { Cookie: sessionCookie },
      })
      assert.equal(changes.status, 200)
      const confirm = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/assistant/changes/chg_1/confirm', {
        method: 'POST',
        headers: writeHeaders(),
        body: '{}',
      })
      assert.equal(confirm.status, 200)
      const audit = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/assistant/audit?outcome=denied', {
        method: 'GET',
        headers: { Cookie: sessionCookie },
      })
      assert.equal(audit.status, 200)
      assert.deepEqual(
        observations.map((item) => `${item.method} ${item.url}`),
        [
          'GET /v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/assistant/changes/chg_1',
          'GET /v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/assistant/changes?status=pending',
          'POST /v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/assistant/changes/chg_1/confirm',
          'GET /v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/assistant/audit?outcome=denied',
        ],
      )
    },
  )
})

test('IC-010 画布助手代理透传撤权冲突并拒绝非法嵌套路径与跨源写入', async () => {
  let upstreamCalls = 0
  const revoked = jsonReply(403, { code: 'ASSISTANT_GRANT_REVOKED', message: '画布助手授权已撤销' })
  await withUpstream(
    () => {
      upstreamCalls += 1
      return revoked
    },
    async () => {
      const response = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/assistant/run', {
        method: 'POST',
        headers: writeHeaders(),
        body: '{}',
      })
      assert.equal(response.status, 403)
      assert.equal((await response.json()).code, 'ASSISTANT_GRANT_REVOKED')
      assert.equal(response.headers.get('cache-control'), 'no-store')

      const callsAfterValid = upstreamCalls
      for (const path of [
        '/api/ic/canvas/ws_1/canvases/prj_1/assistant',
        '/api/ic/canvas/ws_1/canvases/prj_1/assistant/unknown',
        '/api/ic/canvas/ws_1/canvases/prj_1/assistant/grants/cag_1',
        '/api/ic/canvas/ws_1/canvases/prj_1/assistant/grants/cag_1/other',
        '/api/ic/canvas/ws_1/canvases/prj_1/assistant/changes/chg_1/other',
        '/api/ic/canvas/ws_1/canvases/prj_1/assistant/changes/chg_1/confirm/extra',
        '/api/ic/canvas/ws_1/canvases/prj_1/assistant/run/extra',
        '/api/ic/canvas/ws_1/canvases/archive/assistant/grants',
        '/api/ic/canvas/ws_1/canvases/prj_1/assistant/grants/%2e%2e/revoke',
      ]) {
        const invalid = await proxy(path)
        assert.equal(invalid.status, 400, path)
        assert.equal((await invalid.json()).code, 'CANVAS_ARCHIVE_INVALID_PATH', path)
      }
      assert.equal(upstreamCalls, callsAfterValid)

      const crossOrigin = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/assistant/run', {
        method: 'POST',
        headers: {
          Origin: 'http://evil.example.test',
          'Sec-Fetch-Site': 'cross-site',
          'Content-Type': 'application/json',
        },
        body: '{}',
      })
      assert.equal(crossOrigin.status, 403)
      assert.equal((await crossOrigin.json()).code, 'CANVAS_ARCHIVE_ORIGIN_FORBIDDEN')
      assert.equal(upstreamCalls, callsAfterValid)
    },
  )
})
