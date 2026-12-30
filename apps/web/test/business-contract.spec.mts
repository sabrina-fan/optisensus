import { expect, test } from '@playwright/test'
import { fetchImageProjects, submitImageGeneration } from '../lib/image-creation-client.ts'
import { jmGenerationErrorInfo, submitJmGeneration } from '../lib/jm-generation-client.ts'
import { applyNarrationLibrary } from '../lib/narration-client.ts'
import { NarrationClientError } from '../lib/narration-access.ts'
import { createProjectIntent } from '../lib/project-intent.ts'
import { libraryApi } from '../lib/jm-library-client.ts'
import { loadAssetPanel } from '../lib/integration-request.ts'
import { createProject, readSession } from '../lib/workspace-client.ts'
import { normalizeBusinessError, runBusinessCall } from '../lib/business-api/contract.ts'
import { editorBasePath, fetchEditorState, EditorApiError } from '../lib/editor-client.ts'

const originalFetch = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = originalFetch
})

test('JM 套用素材库区分任务版本冲突、素材已删除与本地版本校验', async () => {
  let calls = 0
  for (const [code, kind] of [
    ['JM_TASK_CONFLICT', 'version-conflict'],
    ['JM_LIBRARY_DELETED', 'rejected'],
  ]) {
    globalThis.fetch = async () => {
      calls++
      return Response.json({ code, message: '冲突' }, { status: 409 })
    }
    const result = await runBusinessCall(() => applyNarrationLibrary('w', 'p', 't', 'lib', 2))
    expect(result).toMatchObject({ ok: false, error: { source: 'thrown', kind, code, status: 409 } })
    if (!result.ok) expect(result.error.raw).toBeInstanceOf(NarrationClientError)
  }
  expect(await runBusinessCall(() => applyNarrationLibrary('w', 'p', 't', 'lib', 0))).toMatchObject({
    ok: false,
    error: { kind: 'rejected', code: 'JM_TASK_VERSION_INVALID', status: 0, checkOriginal: false },
  })
  expect(calls).toBe(2)
})

test('建项键冲突或原项目已删除须核对原请求，保留响应', async () => {
  for (const code of ['PROJECT_CREATE_CONFLICT', 'PROJECT_CREATE_DELETED']) {
    const response = Response.json({ code, message: '请核对' }, { status: 409 })
    globalThis.fetch = async () => response
    const result = await runBusinessCall(() => createProject('w', 'jm', '项目', 'intent_1234567890'))
    expect(result).toMatchObject({
      ok: false,
      error: { source: 'response', kind: 'rejected', code, status: 409, checkOriginal: true },
    })
    if (!result.ok) expect(result.error.raw).toBe(response)
    expect(response.bodyUsed).toBe(false)
  }
})

test('建项意图保留错误和忙碌回执，并发时只提交一次', async () => {
  let writes = 0
  globalThis.fetch = async (_, init) => {
    if (init?.method !== 'POST') return Response.json({ status: 'ok', user: { id: 'account' } })
    writes++
    return Response.json({ status: 'ok', project: { id: 'prj_sample' } }, { status: 201 })
  }
  const intent = createProjectIntent()
  expect(await runBusinessCall(() => intent.submit('w', 'jm', ' '))).toMatchObject({
    ok: false,
    error: { source: 'result', message: '请输入项目名称。', raw: { error: '请输入项目名称。' } },
  })
  const submit = () => intent.submit('w', 'jm', '项目')
  const first = runBusinessCall(submit)
  expect(await runBusinessCall(submit)).toMatchObject({
    ok: false,
    error: { source: 'result', checkOriginal: true, raw: { busy: true } },
  })
  expect(await first).toEqual({ ok: true, value: { id: 'prj_sample' } })
  expect(writes).toBe(1)
  const receipt = { id: 'prj_sample', error: '历史提示', busy: true }
  const success = await runBusinessCall(() => receipt)
  expect(success.ok && success.value).toBe(receipt)
})

test('建项意图折叠非法成功后保留提示，不推断状态或重发', async () => {
  let writes = 0
  globalThis.fetch = async (_, init) => {
    if (init?.method !== 'POST') return Response.json({ status: 'ok', user: { id: 'account' } })
    writes++
    return Response.json({ status: 'ok' }, { status: 201 })
  }
  const intent = createProjectIntent()
  const result = await runBusinessCall(() => intent.submit('w', 'jm', '项目'))
  expect(writes).toBe(1)
  expect(result.ok).toBe(false)
  if (!result.ok) {
    expect(result.error.checkOriginal).toBe(true)
    expect(result.error.status).toBeUndefined()
    expect(result.error.code).toBeUndefined()
    expect(result.error.raw).toEqual({ error: result.error.message })
  }
})

test('JM 素材库超时、断网及非法成功都需核对原请求', async () => {
  const rename = () => libraryApi('w').rename('lib', '名称')
  for (const [status, code] of [
    [408, 'NARRATION_REQUEST_FAILED'],
    [0, 'NARRATION_UNAVAILABLE'],
    [200, 'NARRATION_RESPONSE_INVALID'],
  ] as const) {
    globalThis.fetch = async () => {
      if (!status) throw new TypeError('offline')
      return Response.json({}, { status })
    }
    const outcome = await runBusinessCall(rename)
    expect(outcome).toMatchObject({
      ok: false,
      error: { source: 'thrown', kind: 'uncertain', status, code, checkOriginal: true },
    })
    if (!outcome.ok) expect(outcome.error.raw).toBeInstanceOf(NarrationClientError)
  }
  globalThis.fetch = async () => Response.json({ status: 'ok', library: { id: 'lib', name: '名称' } })
  expect(await runBusinessCall(rename)).toEqual({ ok: true, value: 'lib' })
})

test('shared 客户端判定成功正文非法时须核对', async () => {
  globalThis.fetch = async () => Response.json({})
  const scope = { workspaceId: 'w', workbench: 'jm', projectId: 'p' }
  expect(await runBusinessCall(() => loadAssetPanel(scope))).toMatchObject({
    ok: false,
    error: { kind: 'uncertain', checkOriginal: true, raw: { error: { kind: 'invalid-response' } } },
  })
})

test('CY 剪辑保留版本冲突与原始异常', async () => {
  globalThis.fetch = async () =>
    Response.json({ code: 'EDITOR_VERSION_CONFLICT', message: '版本已变化' }, { status: 409 })
  const result = await runBusinessCall(() => fetchEditorState(editorBasePath('workspace', 'project')))
  expect(result).toMatchObject({
    ok: false,
    error: { source: 'thrown', kind: 'version-conflict', code: 'EDITOR_VERSION_CONFLICT', status: 409 },
  })
  if (!result.ok) expect(result.error.raw).toBeInstanceOf(EditorApiError)
})

test('shared 会话响应失败时读取副本，成功时透明返回', async () => {
  const denied = Response.json({ code: 'ACCESS_DENIED', message: '访问受限' }, { status: 403 })
  const result = await runBusinessCall(() => readSession(undefined, async () => denied))
  expect(result).toMatchObject({
    ok: false,
    error: { source: 'response', status: 403, code: 'ACCESS_DENIED', message: '访问受限' },
  })
  if (!result.ok) expect(result.error.raw).toBe(denied)
  expect(await denied.json()).toMatchObject({ code: 'ACCESS_DENIED' })
  const session = Response.json({ user: { id: 'sample' } })
  const success = await runBusinessCall(() => readSession(undefined, async () => session))
  expect(success.ok && success.value).toBe(session)
  expect(session.bodyUsed).toBe(false)
})

test('取消与非 Error 异常保留原对象', async () => {
  const aborted = new DOMException('已中止', 'AbortError')
  const result = await runBusinessCall(() => readSession(undefined, async () => Promise.reject(aborted)))
  expect(result).toMatchObject({ ok: false, error: { kind: 'cancelled', source: 'thrown' } })
  if (!result.ok) expect(result.error.raw).toBe(aborted)
  expect(normalizeBusinessError('中止原因')).toMatchObject({ raw: '中止原因', message: '中止原因' })
  expect(await runBusinessCall(() => ({ kind: 'cancelled' }))).toMatchObject({
    ok: false,
    error: { source: 'result', kind: 'cancelled' },
  })
})

test('JM 提交价格变化保留私有错误类型和单号，不重试', async () => {
  const requests: unknown[] = []
  globalThis.fetch = async (_path, init) => {
    if (typeof init?.body !== 'string') throw new Error('缺少提交正文')
    requests.push(JSON.parse(init.body))
    return Response.json({ code: 'PRICE_CHANGED', message: '请重新报价' }, { status: 409 })
  }
  const input = { expectedPriceVersion: 'p1', expectedVersion: 2, segmentIndex: 1, idempotencyKey: 'order1' }
  const result = await runBusinessCall(() => submitJmGeneration('w', 'p', 'task', input))
  expect(requests).toEqual([input])
  expect(result).toMatchObject({ ok: false, error: { source: 'thrown', kind: 'price-conflict' } })
  if (!result.ok) {
    expect(jmGenerationErrorInfo(result.error.raw)).toEqual({
      code: 'PRICE_CHANGED',
      message: '请重新报价',
      status: 409,
    })
  }
})

test('IC 断网区分 ok:false 与任务回执，保留原单供核对', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    throw new TypeError('offline')
  }
  const list = await runBusinessCall(() => fetchImageProjects('w'))
  expect(list).toMatchObject({
    ok: false,
    error: { source: 'result', kind: 'uncertain', code: 'IMAGE_NETWORK_ERROR', raw: { ok: false } },
  })
  const submission = await runBusinessCall(() =>
    submitImageGeneration({
      workspaceId: 'w',
      projectId: 'p',
      taskId: 'task',
      idempotencyKey: 'order1',
      snapshot: { prompt: '测试', profileKey: 'sample', aspectRatio: '1:1', count: 1, references: [] },
    }),
  )
  expect(calls).toBe(2)
  expect(submission).toMatchObject({
    ok: false,
    error: {
      kind: 'uncertain',
      checkOriginal: true,
      code: 'IMAGE_NETWORK_ERROR',
      raw: { task: { status: 'uncertain', idempotencyKey: 'order1' } },
    },
  })
})

test('JM 无法确认提交或回执未知时核对原单', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    throw new TypeError('offline')
  }
  const result = await runBusinessCall(() =>
    submitJmGeneration('w', 'p', 'task', { expectedVersion: 2, segmentIndex: 1, idempotencyKey: 'order1' }),
  )
  expect(calls).toBe(1)
  expect(result).toMatchObject({
    ok: false,
    error: { status: 0, code: 'JM_GENERATION_UNAVAILABLE', kind: 'uncertain', checkOriginal: true },
  })
  const receipt = { attempt: { status: 'uncertain', errorCode: 'MODEL_INVOCATION_UNKNOWN' } }
  const outcome = await runBusinessCall(() => receipt)
  expect(outcome).toMatchObject({
    ok: false,
    error: { code: 'MODEL_INVOCATION_UNKNOWN', checkOriginal: true },
  })
  if (!outcome.ok) expect(outcome.error.raw).toBe(receipt)
})

test('成功结果不解包，模型未知回执不作为成功', async () => {
  globalThis.fetch = async () => Response.json({ status: 'ok', projects: [] })
  expect(await runBusinessCall(() => fetchImageProjects('w'))).toEqual({
    ok: true,
    value: { ok: true, projects: [] },
  })
  const pending = { invocation: { status: 'running' } }
  expect(await runBusinessCall(() => pending)).toEqual({ ok: true, value: pending })
  const unknown = { invocation: { status: 'unknown', id: 'order' } }
  expect(await runBusinessCall(() => unknown)).toMatchObject({
    ok: false,
    error: { kind: 'uncertain', checkOriginal: true, raw: unknown },
  })
})

test('返回的失败和同步抛出保留嵌套错误及不可读响应', async () => {
  const failed = { ok: false, error: { code: 'PRICE_CHANGED', status: 409, message: '价格已变化' } }
  expect(await runBusinessCall(() => failed)).toMatchObject({
    ok: false,
    error: { kind: 'price-conflict', status: 409, code: 'PRICE_CHANGED', raw: failed },
  })
  const response = new Response('网关错误', { status: 502 })
  await response.text()
  const result = await runBusinessCall(() => {
    throw response
  })
  expect(result).toMatchObject({ ok: false, error: { source: 'response', status: 502, checkOriginal: true } })
  if (!result.ok) expect(result.error.raw).toBe(response)
})
