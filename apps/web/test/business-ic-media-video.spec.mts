import { video } from '../lib/business-api/ic.ts'
import {
  date,
  expect,
  invocation,
  project,
  projectId,
  reply,
  test,
  workspaceId,
} from './business-ic-media-http.mts'

const base = project + '/models/generate'
const body = { invocationId: 'inv/1' }
const collect = { method: 'POST' as const, url: base + '/video/collect', body }
const cancel = { ...collect, url: base + '/video/cancel' }
const recover = {
  method: 'POST' as const,
  url: base + '/video/recover',
  body: { operation: 'video.generate', idempotencyKey: 'original-key' },
}
const query = (cancelOrder = false) =>
  video.collectVideoGeneration(workspaceId, projectId, 'inv/1', 'ic', cancelOrder)
const lookup = () =>
  video.recoverVideoGeneration(video.videoPath(workspaceId, projectId), {
    purpose: 'video.generate',
    idempotencyKey: 'original-key',
  })

function receipt(fields = {}) {
  return reply({
    invocation: { ...invocation, purpose: 'video.generate', ...fields },
    generation: null,
    registered: [],
    replayed: true,
  })
}

function missing() {
  return Response.json({ code: 'VIDEO_ORDER_NOT_FOUND' }, { status: 404 })
}

test('IC-008 取消原调用，只返回已取消状态且无归档', async ({ serve }) => {
  serve({ ...cancel, response: receipt({ status: 'cancelled', cancelRequested: true, completedAt: date }) })
  expect(await query(true)).toMatchObject({
    invocation: { ...body, status: 'cancelled', cancelRequested: true },
    generation: null,
    registered: [],
  })
})

test('IC-008 取消找不到订单时不回退历史也不重提', async ({ serve }) => {
  serve({ ...cancel, response: missing() })
  await expect(query(true)).rejects.toMatchObject({ code: 'VIDEO_ORDER_NOT_FOUND', status: 404 })
})

test('IC-008 账单回查已受理调用仍在运行，不重复提交', async ({ serve }) => {
  serve({ ...collect, response: receipt() })
  expect(await query()).toMatchObject({ invocation: { ...body, status: 'running' }, registered: [] })
})

test('IC-008 查无订单按调用编号读取历史，保留未知状态', async ({ serve }) => {
  serve({ ...collect, response: missing() })
  serve({ method: 'GET', url: base + '/inv%2F1', response: receipt({ status: 'unknown' }) })
  expect(await query()).toMatchObject({ invocation: { ...body, status: 'unknown' }, registered: [] })
})

test('IC-008 拒绝串单的历史回执', async ({ serve }) => {
  serve({ ...collect, response: missing() })
  serve({ method: 'GET', url: base + '/inv%2F1', response: receipt({ invocationId: 'other' }) })
  await expect(query()).rejects.toMatchObject({ code: 'VIDEO_RESPONSE_INVALID' })
})

test('IC-008 无权限查单不读取历史', async ({ serve }) => {
  const code = 'PROJECT_FORBIDDEN'
  serve({ ...collect, response: Response.json({ code }, { status: 403 }) })
  await expect(query()).rejects.toMatchObject({ code, status: 403 })
})

test('IC-008 账单缺少调用编号，用原操作和原键找回受理回执', async ({ serve }) => {
  serve({ ...recover, response: receipt({ status: 'pending' }) })
  expect(await lookup()).toMatchObject({
    replayed: true,
    invocation: { ...body, status: 'pending' },
    registered: [],
  })
})

test('IC-008 原键未查到不新建订单', async ({ serve }) => {
  serve({ ...recover, response: missing() })
  await expect(lookup()).rejects.toMatchObject({ code: 'VIDEO_ORDER_NOT_FOUND', status: 404 })
})
