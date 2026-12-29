import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'
import { startApiHttpTestEnvironment } from './api-http-test-env.mts'
import { archiveSource, holdExtraction } from './canvas-derive-evidence.mts'
import { assertCanvasFailure, canvasPath, openCanvas } from './canvas-http-client.mts'
import { startPlatformGateway } from './platform-gateway.mts'
import { previewContext } from './preview-http-flow.mts'

async function abandonEndpoint(t: TestContext, receipts: object[]) {
  const requests: string[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      body += chunk
    })
    req.on('end', () => {
      requests.push([req.method, req.url, body].join(' '))
      const writeId = req.url?.split('/').at(-2)
      const write = {
        writeId,
        status: 'abandoned',
        retentionClass: 'result',
        abandonedAt: new Date().toISOString(),
        reclaimAfter: new Date(Date.now() + 60000).toISOString(),
      }
      res.setHeader('content-type', 'application/json')
      if (receipts.length) {
        res.end(JSON.stringify({ write: { writeId, retentionClass: 'result', ...receipts.shift() } }))
        return
      }
      if (requests.length === 1) {
        res.statusCode = 503
        res.end(JSON.stringify({ code: 'PLATFORM_UNAVAILABLE', message: 'private-upstream-error' }))
        return
      }
      if (requests.length === 2) write.writeId = 'other-write'
      res.end(JSON.stringify({ write }))
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return { requests, target: 'http://127.0.0.1:' + address.port }
}

async function setup(t: TestContext, receipts: object[]) {
  const extraEnv: Record<string, string> = {}
  const env = await startApiHttpTestEnvironment({
    batch: 'icabandon',
    label: '派生取消',
    media: true,
    extraEnv,
  })
  t.after(() => env.stop())
  const endpoint = await abandonEndpoint(t, receipts)
  const gateway = await startPlatformGateway({
    routes: [
      { prefix: '/v3/', target: env.simulator!.url },
      { prefix: '/v1/storage/write-grants/', target: endpoint.target },
    ],
    fallback: env.platform.url,
  })
  t.after(() => gateway.close())
  extraEnv.TC_PLATFORM_BASE_URL = gateway.url
  await env.restart()
  const { connectTaskDatabase } = (await import(
    new URL('../../dist/task-store.js', import.meta.url).href
  )) as typeof import('../../src/task-store.ts')
  const store = await connectTaskDatabase(env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  t.after(() => store.disconnect())
  return { env, store, requests: endpoint.requests }
}

async function pending(t: TestContext, receipts: object[] = []) {
  const { env, store, requests } = await setup(t, receipts)
  const { actor, canvas, sim, versionId } = await archiveSource(env, previewContext(env), 'abandon')
  const scope = {
    workspaceId: actor.workspaceId,
    ownerNamespace: actor.namespace,
    workbench: actor.workbench,
    projectId: canvas.id,
  }
  const model = 'synthetic-derive'
  const now = new Date()
  const unit = 'compute_ms'
  await store.setBudgetAccount({
    ...scope,
    userId: actor.account.userId,
    model,
    unit,
    now,
    limitAmount: 50000,
  })
  await store.createPricingRule({
    ...scope,
    model,
    now,
    operation: 'canvas.derive',
    taskKind: 'canvas_derive',
    terms: [{ unit, estimateAmount: 5000, multiplierNumerator: 1, multiplierDenominator: 1 }],
  })
  holdExtraction(sim, versionId, 'cancelled audio')
  const body = {
    expectedVersion: 1,
    sourceNodeId: 'video-1',
    operation: 'audio-extract',
    requestId: randomUUID(),
  }
  const send = () =>
    previewContext(env).client.request(canvasPath(actor, canvas.id) + '/media/derive', {
      method: 'POST',
      cookie: actor.account.cookie,
      body,
    })
  const initial = await send()
  assert.equal(initial.status, 202, initial.text)
  const execution = [...sim.executions.values()].find((item) => item.assetVersionId === versionId)
  assert.ok(execution)
  const id = execution.idempotencyKey
  const events = () => store.listEvents(scope, id, 0)
  const task = await store.findTask(scope, id)
  assert.ok(task)
  const { writeId } = task.outputJson as { writeId: string }
  assert.ok(writeId)
  return { send, requests, env, store, sim, execution, actor, canvas, events, writeId, id, scope }
}

async function conflictingTransfer(t: TestContext) {
  const { send, requests, store, sim, execution, events, id, scope } = await pending(t)
  const transfer = (await events()).find((e) => e.type === 'canvas.derive.transfer')
  assert.ok(transfer)
  await store.transaction((tx) =>
    tx.insertEvent(
      scope,
      id,
      transfer.type,
      { ...(transfer.payload as object), writeId: 'foreign' },
      new Date(),
    ),
  )
  sim.cancel(execution.executionId)
  for (let n = 0; n < 2; n++) assertCanvasFailure(await send(), 409, 'CANVAS_DERIVE_CANCELLED')
  assert.deepEqual(requests, [])
  assert.equal(
    (await events()).some((e) => e.type === 'canvas.derive.abandon'),
    false,
  )
}

type Pending = Awaited<ReturnType<typeof pending>>

async function replayConcurrently(send: Pending['send']) {
  const replies = await Promise.all([send(), send()])
  assert.ok(replies.some((r) => r.status === 409))
  for (const reply of replies)
    if (reply.status !== 202) assertCanvasFailure(reply, 409, 'CANVAS_DERIVE_CANCELLED')
}

async function assertReleasedOnce({ store, id, events, sim, env }: Pending, holds: number) {
  assert.deepEqual(
    (await store.listReservations(id)).map((r) => [r.status, r.settledAmount]),
    [['released', 0]],
  )
  assert.equal((await events()).filter((e) => e.type === 'task.budget_released').length, 1)
  assert.equal(sim.submissionsFor(id).length, 1)
  assert.equal(env.platform.holdEvents.length, holds)
}

async function releasedCancellation(t: TestContext) {
  const context = await pending(t)
  const { send, requests, env, store, sim, execution, actor, canvas, events, writeId, id, scope } = context
  const holds = env.platform.holdEvents.length
  sim.cancel(execution.executionId)
  execution.usageState = 'reserved'
  assert.equal((await send()).status, 202)
  assert.deepEqual(requests, [])
  assert.deepEqual(
    (await store.listReservations(id)).map((r) => r.status),
    ['reserved'],
  )
  execution.usageState = 'released'
  const expected = 'POST /v1/storage/write-grants/' + writeId + '/abandon {}'
  const cancelled = async () => assertCanvasFailure(await send(), 409, 'CANVAS_DERIVE_CANCELLED')
  await cancelled()
  assert.deepEqual(requests, [expected])
  assert.equal((await store.findTask(scope, id))?.status, 'cancelled')
  await env.restart()
  await cancelled()
  assert.deepEqual(requests, [expected, expected])
  await replayConcurrently(send)
  await cancelled()
  assert.deepEqual(requests, [expected, expected, expected])
  const audit = (await events()).filter((e) => e.type === 'canvas.derive.abandon')
  assert.deepEqual(
    audit.map((e) => e.payload),
    [
      { state: 'attempt' },
      { state: 'deferred' },
      { state: 'attempt' },
      { state: 'deferred' },
      { state: 'attempt' },
      { state: 'confirmed' },
    ],
  )
  await assertReleasedOnce(context, holds)
  assert.deepEqual(await openCanvas(previewContext(env), actor, canvas.id), canvas)
}

async function reclaimedCancellation(t: TestContext) {
  const abandonedAt = '2026-12-29T00:00:00Z'
  const reclaimAfter = '2026-12-29T00:05:00Z'
  const abandoned = { status: 'abandoned', abandonedAt, reclaimAfter }
  const expired = { ...abandoned, status: 'expired', reclaimedAt: reclaimAfter }
  const invalid = [
    { status: 'abandoned', abandonedAt },
    { ...abandoned, reclaimedAt: reclaimAfter },
    { ...abandoned, reclaimAfter: abandonedAt, abandonedAt: '2026-12-29T00:00:00.000001Z' },
    { status: 'expired' },
    { status: 'expired', reclaimedAt: reclaimAfter },
    { ...expired, reclaimAfter: undefined },
    { ...expired, reclaimedAt: undefined },
    { ...expired, abandonedAt: '2026-02-30T00:00:00Z' },
    { ...expired, reclaimAfter: '2026-12-29T00:03:00' },
    { ...expired, reclaimedAt: abandonedAt },
    { ...expired, writeId: 'foreign' },
    { ...expired, retentionClass: 'temporary' },
    { ...expired, versionId: 'registered' },
  ]
  const context = await pending(t, [...invalid, expired])
  const { send, requests, env, sim, execution, events, writeId } = context
  const holds = env.platform.holdEvents.length
  sim.cancel(execution.executionId)
  const audit = async () =>
    (await events()).filter((e) => e.type === 'canvas.derive.abandon').map((e) => e.payload)
  const cancelled = async () => assertCanvasFailure(await send(), 409, 'CANVAS_DERIVE_CANCELLED')
  for (const [index, receipt] of invalid.entries()) {
    await cancelled()
    assert.equal(requests.length, index + 1)
    assert.deepEqual((await audit()).at(-1), { state: 'deferred' }, JSON.stringify(receipt))
  }
  await env.restart()
  await replayConcurrently(send)
  await env.restart()
  await cancelled()
  assert.deepEqual(
    requests,
    Array(invalid.length + 1).fill('POST /v1/storage/write-grants/' + writeId + '/abandon {}'),
  )
  assert.deepEqual(await audit(), [
    ...invalid.flatMap(() => [{ state: 'attempt' }, { state: 'deferred' }]),
    { state: 'attempt' },
    { state: 'confirmed' },
  ])
  await assertReleasedOnce(context, holds)
}

export function registerWriteAbandonTests() {
  test('BPA-21 IC-003 仅原单完整放弃证据可确认退役回执，重启并发重放不重复弃用', reclaimedCancellation)
  test('BPA-21 IC-003 原授权证据冲突时即使确认取消也不弃用', conflictingTransfer)
  test('BPA-21 IC-003 取消须等用量释放，异常后仅原单重放可重试，确认后不重发', releasedCancellation)
}
