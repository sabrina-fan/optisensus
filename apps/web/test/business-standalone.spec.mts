import { expect, test } from '@playwright/test'
import * as ic from '../lib/business-api/ic.ts'
import * as cy from '../lib/business-api/cy.ts'
import * as jm from '../lib/business-api/jm.ts'
import * as shared from '../lib/business-api/shared.ts'
import { runBusinessCall } from '../lib/business-api/contract.ts'
import { context, serveHost } from './business-host-support.mts'
import { jobFixture } from './support/frame-jobs-model-fixtures.mts'
import { FRAME_JOBS_BASE_PATH } from './support/frame-jobs-route-shared.mts'

function requestUrl(input: RequestInfo | URL) {
  if (input instanceof Request) return input.url
  return typeof input === 'string' ? input : input.href
}

const original = globalThis.fetch
const scope = { workspaceId: 'w', projectId: 'p', workbench: 'ic' }
test.afterEach(() => {
  globalThis.fetch = original
})

test('Shared 登录与改密分支不能作为成功数据交付', async () => {
  for (const [status, to] of [
    [401, '/login'],
    [403, '/change-password'],
  ] as const) {
    globalThis.fetch = async () =>
      Response.json({ code: status === 401 ? 'UNAUTHENTICATED' : 'PASSWORD_CHANGE_REQUIRED' }, { status })
    const result = await runBusinessCall(() => shared.integration.loadAssetPanel(scope))
    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'rejected', checkOriginal: false, raw: { kind: 'redirect', to } },
    })
  }
})

test('JM 原单冲突需要先查单，价格变化需重新确认，均只发一次', async () => {
  const input = {
    expectedPriceVersion: 'quote-3',
    expectedVersion: 7,
    segmentIndex: 2,
    idempotencyKey: 'order-7',
  }
  for (const [code, kind, checkOriginal] of [
    ['PRICE_CHANGED', 'price-conflict', false],
    ['JM_GENERATION_CONFLICT', 'rejected', true],
  ] as const) {
    const writes: unknown[] = []
    globalThis.fetch = async (_, init) => {
      if (typeof init?.body !== 'string') throw new Error('缺少提交正文')
      writes.push(JSON.parse(init.body))
      return Response.json({ code, message: '请核对' }, { status: 409 })
    }
    const result = await runBusinessCall(() => jm.generation.submitJmGeneration('w', 'p', 'task', input))
    expect(writes).toEqual([input])
    expect(result).toMatchObject({ ok: false, error: { kind, code, status: 409, checkOriginal } })
  }
})

test('CY 只查原取帧任务，保留预算和取消回执', async () => {
  const calls: string[] = []
  const lookup = () =>
    runBusinessCall(() => cy.frameJobs.reconcileFrameJobRequest(FRAME_JOBS_BASE_PATH, 'job'))
  globalThis.fetch = async (url, init) => {
    calls.push(init?.method + ' ' + requestUrl(url))
    return Response.json({
      status: 'ok',
      job: jobFixture({ jobId: 'job', status: calls.length === 1 ? 'running' : 'cancelled' }),
    })
  }
  const pending = await lookup()
  const stopped = await lookup()
  expect(calls).toEqual(Array(2).fill('POST ' + FRAME_JOBS_BASE_PATH + '/job/reconcile'))
  expect(pending).toMatchObject({
    ok: true,
    value: {
      data: {
        job: {
          status: 'running',
          budget: { reservations: [{ estimatedAmount: 300, unit: 'provider_fee_micros' }] },
        },
      },
    },
  })
  expect(stopped).toMatchObject({
    ok: false,
    error: { kind: 'cancelled', raw: { data: { job: { jobId: 'job', status: 'cancelled' } } } },
  })
})

test('CY 独立宿主在调用前撤权时不发取帧请求', async ({ page }) => {
  const state = await serveHost(page, ['host', 'cy'])
  const base = '/api/cy/frame-jobs/w/workbenches/cy/projects/p/frame-jobs'
  const writes: string[] = []
  await page.route('http://127.0.0.1' + base, (route) => {
    writes.push(route.request().postData() ?? '')
    return route.fulfill({ json: { status: 'ok', job: jobFixture() } })
  })
  state.canWrite = true
  const seen = await page.evaluate(
    async ({ binding, base }) => {
      const url = '/cy.js'
      const { frameJobs } = (await import(url)) as typeof import('../lib/business-api/cy.ts')
      const events: string[] = []
      const host = window.__bindBusinessHost({
        ...binding,
        clear: () => events.push('clear'),
        onLoss: (reason) => events.push(reason),
      })
      await host.run(
        () => frameJobs.createFrameJobRequest(base, { intentKey: 'cy-frame-test-1' }),
        (result) => events.push(result.ok ? 'ready' : 'failed'),
      )
      await fetch('/simulate-revocation')
      await host.run(
        () => frameJobs.createFrameJobRequest(base, { intentKey: 'synthetic' }),
        () => events.push('render'),
      )
      return events
    },
    { binding: context('cy', true), base },
  )
  expect(seen).toEqual(['ready', 'clear', 'permissions'])
  expect(writes).toEqual([JSON.stringify({ intentKey: 'cy-frame-test-1' })])
  expect(state.blocked).toEqual([])
})

test('Shared 对账按原任务读取取消和成功状态，不创建任务', async () => {
  const calls: string[] = []
  const read = () => runBusinessCall(() => shared.integration.reconcileTask(scope, 't'))
  globalThis.fetch = async (url, init) => {
    calls.push(init?.method + ' ' + requestUrl(url))
    const task = {
      id: 't',
      progress: 100,
      executionId: 'e',
      usageId: 'u',
      source: { objectVersion: 'v1' },
      writePolicy: { contentType: 'image/png', maxBytes: 300 },
      status: calls.length === 1 ? 'succeeded' : 'cancelled',
    }
    return Response.json({ status: 'ok', task })
  }
  expect(await read()).toMatchObject({
    ok: true,
    value: { data: { id: 't', usageId: 'u', status: 'succeeded' } },
  })
  expect(await read()).toMatchObject({
    ok: false,
    error: { kind: 'cancelled', raw: { data: { id: 't', status: 'cancelled' } } },
  })
  expect(calls).toEqual(
    Array(2).fill('POST /api/workbench/workspaces/w/workbenches/ic/projects/p/tasks/t/reconcile'),
  )
})

test('Shared 区分主动取消与超时，均不重发', async () => {
  const controller = new AbortController()
  let calls = 0
  globalThis.fetch = async (_, init) => {
    calls++
    if (calls === 1) controller.abort()
    init?.signal?.throwIfAborted()
    throw new DOMException('deadline', 'TimeoutError')
  }
  const read = (signal?: AbortSignal) =>
    runBusinessCall(() => shared.integration.loadAssetPanel(scope, signal))
  expect(await read(controller.signal)).toMatchObject({ ok: false, error: { kind: 'cancelled' } })
  expect(await read()).toMatchObject({ ok: false, error: { kind: 'uncertain', checkOriginal: true } })
  expect(calls).toBe(2)
})

test('独立上传拒绝无效分片，隔离会话，CY 下载保留字节和拒绝原因', async () => {
  const seen: Request[] = []
  globalThis.fetch = async (url, init) => {
    const request = new Request(new URL(requestUrl(url), 'http://127.0.0.1'), init)
    seen.push(request)
    if (request.method === 'PUT') return new Response(null, { status: 204 })
    if (seen.length === 2) return Response.json({ code: 'ACCESS_DENIED' }, { status: 403 })
    return new Response(Uint8Array.of(7, 0, 9))
  }
  const send = (part: number) =>
    runBusinessCall(() =>
      shared.upload.sendUploadPart(
        { url: 'https://synthetic.invalid/upload' },
        part,
        'image/png',
        Uint8Array.of(1, 0, 2),
      ),
    )
  expect(await send(0)).toMatchObject({ ok: false, error: { code: 'UPLOAD_GRANT_INVALID' } })
  expect(seen).toHaveLength(0)
  expect((await send(2)).ok).toBe(true)
  expect(seen[0]).toMatchObject({
    method: 'PUT',
    credentials: 'omit',
    redirect: 'error',
    url: 'https://synthetic.invalid/upload?partNumber=2',
  })
  expect(await seen[0]?.bytes()).toEqual(Uint8Array.of(1, 0, 2))
  const download = () =>
    runBusinessCall(() =>
      cy.editorDelivery.downloadEditorExportItem(cy.editor.editorBasePath('w', 'p'), 'export', 'item'),
    )
  expect(await download()).toMatchObject({
    ok: false,
    error: { status: 403, code: 'ACCESS_DENIED', kind: 'rejected' },
  })
  const result = await download()
  expect(result.ok && new Uint8Array(await result.value.blob.arrayBuffer())).toEqual(Uint8Array.of(7, 0, 9))
  expect(seen).toHaveLength(3)
  expect(seen[2]?.credentials).toBe('same-origin')
})

const fee = { currency: 'CNY', amount: '0.000081' }
function imageReply(status: string) {
  const invocation = {
    invocationId: 'inv',
    status,
    purpose: 'media.generate',
    profileKey: 'sample',
    configVersion: 1,
    provider: 'http',
    modelId: 'model',
    credentialAlias: 'synthetic',
    parameters: {},
    inputDigest: 'a'.repeat(64),
    providerRequestId: null,
    cancelRequested: false,
    output: null,
    error: null,
    usage: { providerFeeCny: fee },
    createdAt: '2026-12-24T01:00:00.000Z',
    updatedAt: '2026-12-24T01:00:01.000Z',
    completedAt: null,
  }
  return Response.json({ status: 'ok', replayed: true, invocation, generation: null, registered: [] })
}

test('IC 模型回执未知时保留原单，不能按普通进行中处理', async () => {
  let writes = 0
  globalThis.fetch = async () => {
    writes++
    return imageReply('unknown')
  }
  const outcome = await runBusinessCall(() =>
    ic.image.submitImageGeneration({
      workspaceId: 'w',
      projectId: 'p',
      taskId: 't',
      idempotencyKey: 'original',
      snapshot: {
        prompt: '测试',
        profileKey: 'sample',
        modelId: 'model',
        configVersion: 1,
        aspectRatio: '1:1',
        count: 1,
        references: [],
      },
    }),
  )
  expect(writes).toBe(1)
  expect(outcome).toMatchObject({
    ok: false,
    error: {
      kind: 'uncertain',
      checkOriginal: true,
      raw: { task: { idempotencyKey: 'original', invocation: { status: 'unknown' } } },
    },
  })
})

test('IC 超时后只按原单恢复，保留人民币微元精度', async () => {
  const requests: Request[] = []
  globalThis.fetch = async (url, init) => {
    requests.push(new Request(new URL(requestUrl(url), 'http://127.0.0.1'), init))
    if (requests.length === 1) throw new DOMException('timeout', 'TimeoutError')
    return imageReply('running')
  }
  const result = await runBusinessCall(() =>
    ic.image.submitImageGeneration({
      workspaceId: 'w',
      projectId: 'p',
      taskId: 't',
      idempotencyKey: 'order1',
      snapshot: { prompt: '测试', profileKey: 'sample', aspectRatio: '1:1', count: 1, references: [] },
    }),
  )
  expect(result).toMatchObject({
    ok: false,
    error: { kind: 'uncertain', checkOriginal: true, raw: { task: { idempotencyKey: 'order1' } } },
  })
  const body: unknown = await requests[0]?.json()
  expect(body).toMatchObject({ idempotencyKey: 'order1' })
  const recovered = await runBusinessCall(() =>
    ic.image.lookupImagePart('w', 'p', shared.identity.asRecord(body) ?? {}),
  )
  expect(recovered).toMatchObject({
    ok: true,
    value: { replayed: true, invocation: { invocationId: 'inv', usage: { providerFeeCny: fee } } },
  })
  const path = '/api/workbench/workspaces/w/workbenches/ic/projects/p/models/generate'
  expect(requests.map((r) => new URL(r.url).pathname)).toEqual([path, path + '/recover'])
  expect(await requests[1]?.json()).toEqual(body)
  expect(requests[1]?.redirect).toBe('error')
  expect(requests.map((r) => r.headers.get('X-Optisensus-Money'))).toEqual(['CNY', 'CNY'])
})
