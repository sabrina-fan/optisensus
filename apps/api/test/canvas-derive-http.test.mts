import { registerWriteAbandonTests } from './support/canvas-derive-abandon.mts'
import { createEmptyCanvasDocument } from '../src/canvas/index.ts'
import {
  archiveSource,
  verifyTask,
  uploaded,
  boundArchive,
  renewalScenario,
  invalidRequests,
  holdExtraction,
  trimScenario,
  revokeDuringHold,
} from './support/canvas-derive-evidence.mts'
import { registerDeriveUsageTests } from './support/canvas-derive-usage.mts'
import { exportArchive } from './support/canvas-archive-http.mts'

import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type PermissionContext,
} from './support/permissions-http-flow.mts'
import { previewContext } from './support/preview-http-flow.mts'
import { createSyntheticGroup, type SyntheticGroup } from './support/projects-http-flow.mts'
import {
  assertCanvasFailure,
  canvasPath,
  createCanvas,
  openCanvas,
  canvasOf,
  renameCanvas,
  saveCanvasDocument,
} from './support/canvas-http-client.mts'
import { canvasFixtureDocument } from './support/canvas-http-fixture.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext
let group: SyntheticGroup

before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'icderive', label: '画布媒体派生', media: true })
  ctx = previewContext(env)
  group = await createSyntheticGroup(ctx, 'derive', 'ic')
})
after(async () => {
  await env?.stop()
})

function request() {
  return { expectedVersion: 1, sourceNodeId: 'video-1', operation: 'audio-extract', requestId: randomUUID() }
}

function post(id: string, body: Record<string, unknown>, actor = group) {
  return ctx.client.request(`${canvasPath(actor, id)}/media/derive`, {
    method: 'POST',
    cookie: actor.account.cookie,
    body,
  })
}

test('IC-003 派生前校验会话、写权限和画布所属空间', async () => {
  const canvas = await createCanvas(ctx, group, { name: '权限' })
  const viewer = await createActiveAccount(ctx, 'derive-viewer@example.test', '只读')
  const invite = await inviteMember(ctx, group.account.cookie, group.workspaceId, viewer.email, 'viewer')
  await acceptInvitation(ctx, viewer.cookie, invite)
  const peer = await createSyntheticGroup(ctx, 'derive-peer', 'ic')
  const body = request()
  const anonymous = await ctx.client.request(`${canvasPath(group, canvas.id)}/media/derive`, {
    method: 'POST',
    body,
  })
  assert.equal(anonymous.status, 401)
  assertCanvasFailure(await post(canvas.id, body, { ...group, account: viewer }), 403, 'ROLE_FORBIDDEN')
  assertCanvasFailure(await post(canvas.id, body, peer), 404, 'CANVAS_PROJECT_NOT_FOUND')
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
})

test('IC-003 拒绝非 UUIDv4、越权字段、抽轨带区间和非法毫秒边界', async () => {
  const canvas = await createCanvas(ctx, group, { name: '边界' })
  for (const body of invalidRequests(request(), group.workspaceId))
    assertCanvasFailure(await post(canvas.id, body), 400, 'INVALID_CANVAS_INPUT')
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
})

test('IC-003 版本冲突、缺失或未登记的来源均不得产生空节点', async () => {
  const canvas = await createCanvas(ctx, group, { name: '未登记', document: canvasFixtureDocument() })
  assertCanvasFailure(
    await post(canvas.id, { ...request(), expectedVersion: 2 }),
    412,
    'CANVAS_VERSION_CONFLICT',
  )
  for (const body of [
    request(),
    { ...request(), sourceNodeId: 'missing' },
    { ...request(), operation: 'video-trim', startMs: 0, endMs: 500 },
    { ...request(), sourceNodeId: 'audio-1', operation: 'audio-trim', startMs: 500, endMs: 1000 },
  ])
    assertCanvasFailure(await post(canvas.id, body), 422, 'CANVAS_DERIVE_SOURCE_INVALID')
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
})

function source(label: string, hasAudio = true) {
  return archiveSource(env, ctx, label, hasAudio)
}

test('IC-003 正式 ZIP 抽轨保留原片和来源边，同单只交付一次并可重新导出', async () => {
  const { actor, canvas, sim, versionId } = await source('extract')
  const bytes = Buffer.from('synthetic wave original track')
  sim.setDeriveFixture(versionId, { output: { format: 'wav' }, bytes })
  const body = request()
  const result = await post(canvas.id, body, actor)
  assert.equal(result.status, 200, result.text)
  const saved = canvasOf(result)
  const { derived } = result.body as { derived: { nodeId: string; edgeId: string } }
  assert.equal(saved.version, canvas.version + 1)
  assert.deepEqual(saved.document.nodes.slice(0, -1), canvas.document.nodes)
  assert.equal(saved.document.nodes.at(-1)?.id, derived.nodeId)
  const edge = saved.document.edges.at(-1)!
  assert.equal(edge.id, derived.edgeId)
  assert.equal(edge.fromNodeId, body.sourceNodeId)
  assert.equal(edge.toNodeId, derived.nodeId)
  assert.equal(saved.document.media.at(-1)?.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.deepEqual(await openCanvas(ctx, actor, canvas.id), saved)
  assert.deepEqual((await post(canvas.id, body, actor)).body, result.body)
  assertCanvasFailure(
    await post(canvas.id, { ...body, operation: 'video-trim', startMs: 0, endMs: 500 }, actor),
    409,
    'CANVAS_DERIVE_CONFLICT',
  )
  assert.equal((await exportArchive(ctx, actor, canvas.id)).status, 200)
})

for (const binding of ['旧 ZIP', '显式引用']) {
  test(`IC-003 ${binding}抽轨回执丢失后查单遇 404 保持未决，重启按原单恢复`, async () => {
    const { actor, canvas, sim, versionId } =
      binding === '旧 ZIP' ? await source('resume') : await boundArchive(env, ctx, 'resume-bound')
    sim.setDeriveFixture(versionId, {
      output: { format: 'wav' },
      bytes: Buffer.from('synthetic resumed track'),
    })
    sim.dropNextReceiptAfterPersist()
    const body = request()
    const first = await post(canvas.id, body, actor)
    assert.equal(first.status, 202, first.text)
    assert.deepEqual(first.body, { status: 'pending' })
    sim.failNextLookup('404')
    assert.equal((await post(canvas.id, body, actor)).status, 202)
    assertCanvasFailure(
      await post(canvas.id, { ...body, expectedVersion: 2 }, actor),
      409,
      'CANVAS_DERIVE_CONFLICT',
    )
    assert.deepEqual(await openCanvas(ctx, actor, canvas.id), canvas)
    await restart()
    const replay = await post(canvas.id, body, actor)
    assert.equal(replay.status, 200, replay.text)
    const matches = [...sim.executions.values()].filter((e) => e.assetVersionId === versionId)
    assert.equal(matches.length, 1)
    assert.equal(sim.submissionsFor(matches[0]!.request.idempotencyKey).length, 1)
    await verifyTask(env, actor, canvas.id, body.requestId)
  })
}

test('IC-003 同单并发仅提交一次，取消确认后不自动重提', async () => {
  const { actor, canvas, sim, versionId } = await source('cancel')
  holdExtraction(sim, versionId, 'audio waiting')
  const body = request()
  const replies = await Promise.all([post(canvas.id, body, actor), post(canvas.id, body, actor)])
  for (const reply of replies) assert.equal(reply.status, 202, reply.text)
  const executions = [...sim.executions.values()].filter((e) => e.assetVersionId === versionId)
  assert.equal(executions.length, 1)
  const execution = executions[0]!
  sim.cancel(execution.executionId)
  for (let i = 0; i < 2; i++)
    assertCanvasFailure(await post(canvas.id, body, actor), 409, 'CANVAS_DERIVE_CANCELLED')
  assert.equal(sim.submissionsFor(execution.idempotencyKey).length, 1)
  assert.deepEqual(await openCanvas(ctx, actor, canvas.id), canvas)
})

test('IC-003 未决期间改稿则取消原执行，保留新稿', async () => {
  const { actor, canvas, sim, versionId } = await source('edit')
  holdExtraction(sim, versionId, 'stale wave')
  const body = request()
  assert.equal((await post(canvas.id, body, actor)).status, 202)
  const edited = await renameCanvas(ctx, actor, {
    canvasId: canvas.id,
    expectedVersion: canvas.version,
    name: '新稿',
  })
  assertCanvasFailure(await post(canvas.id, body, actor), 412, 'CANVAS_VERSION_CONFLICT')
  assert.equal([...sim.executions.values()].find((e) => e.assetVersionId === versionId)?.status, 'cancelled')
  assert.deepEqual(await openCanvas(ctx, actor, canvas.id), edited)
})

test('IC-003 无音轨、源尾越界与失效来源不产生派生节点', async (t) => {
  const { actor, canvas, sim, versionId } = await source('silent', false)
  const disableGrants = env.platform.enableDeriveGrants(versionId)
  t.after(disableGrants)
  sim.setDeriveFixture(versionId, { output: { format: 'wav' }, bytes: Buffer.from('unreachable wave') })
  const silent = await post(canvas.id, request(), actor)
  assert.equal(silent.status, 422, silent.text)
  const interval = { startMs: 2501, endMs: 3001 }
  sim.setDeriveFixture(versionId, {
    output: { format: 'mp4', ...interval },
    bytes: Buffer.from('unreachable video'),
  })
  assert.equal(
    (await post(canvas.id, { ...request(), operation: 'video-trim', ...interval }, actor)).status,
    422,
  )
  assert.ok(env.platform.markPendingDelete(versionId))
  assertCanvasFailure(await post(canvas.id, request(), actor), 422, 'CANVAS_DERIVE_SOURCE_INVALID')
  assert.deepEqual(await openCanvas(ctx, actor, canvas.id), canvas)
})

test('IC-003 VFR 首 500ms 和音频尾 500ms 按时间轴派生，不写估算帧号', async (t) => {
  const { actor, canvas, first, last, disableAudio, disableGrants } = await trimScenario(t, env, ctx)
  const video = await post(canvas.id, { ...request(), operation: 'video-trim', ...first }, actor)
  assert.equal(video.status, 200, video.text)
  const cut = canvasOf(video)
  const metadata = cut.document.nodes.at(-1)!.metadata
  assert.deepEqual(metadata.trimMs, first)
  assert.equal(metadata.durationPts, 500)
  assert.equal(metadata.timeBaseNumerator, 1)
  assert.equal(metadata.timeBaseDenominator, 1000)
  assert.equal(metadata.frameRange, undefined)
  const audio = await post(
    canvas.id,
    { ...request(), operation: 'audio-trim', sourceNodeId: 'audio-1', expectedVersion: cut.version, ...last },
    actor,
  )
  assert.equal(audio.status, 200, audio.text)
  const result = canvasOf(audio)
  assert.equal(result.version, canvas.version + 2)
  assert.deepEqual(result.document.nodes.at(-1)?.metadata.trim, { start: 2.5, end: 3 })
  assert.equal(result.document.nodes.at(-1)?.metadata.durationMs, 500)
  disableGrants()
  disableAudio()
  assert.equal((await exportArchive(ctx, actor, canvas.id)).status, 200)
})

test('IC-003 写授权续签绑定原写入、格式、限额与授权路径', async () => {
  const { renew, next, invalid } = renewalScenario()
  assert.deepEqual(await renew({}), next)
  for (const change of invalid) {
    await assert.rejects(renew(change), { code: 'PLATFORM_RESPONSE_INVALID' })
  }
})

test('IC-003 本空间已登记的 IC 上传原片可抽轨，复制摘要冒充版本不得取用', async () => {
  const { actor, simulator, node, document, reference } = await uploaded(env, 'derive-upload')
  node.metadata.assetReference = { ...reference, versionId: 'wrong' }
  const forged = await createCanvas(ctx, actor, { name: '冒用来源', document })
  const before = env.platform.readGrants.length
  assertCanvasFailure(await post(forged.id, request(), actor), 422, 'CANVAS_DERIVE_SOURCE_INVALID')
  assert.equal(env.platform.readGrants.length, before)
  node.metadata.assetReference = reference
  const canvas = await createCanvas(ctx, actor, { name: '登记原片', document })
  simulator.setDeriveFixture(reference.versionId, {
    output: { format: 'wav' },
    bytes: Buffer.from('uploaded track bytes'),
  })
  const body = request()
  const result = await post(canvas.id, body, actor)
  assert.equal(result.status, 200, result.text)
  assert.deepEqual((await post(canvas.id, body, actor)).body, result.body)
  const added = canvasOf(result).document.nodes.at(-1)!
  assert.equal(added.metadata.sourceNodeId, node.id)
  assert.equal(added.metadata.durationPts, 3000)
  assert.equal(added.metadata.timeBaseDenominator, 1000)
  await verifyTask(env, actor, canvas.id, body.requestId)
})

test('IC-003 原写入目标续签后仅恢复原执行', async (t) => {
  const { actor, canvas, sim, versionId } = await source('renew')
  const disableGrants = env.platform.enableDeriveGrants(versionId)
  t.after(disableGrants)
  holdExtraction(sim, versionId, 'renewed audio')
  const body = request()
  const initial = await post(canvas.id, body, actor)
  assert.equal(initial.status, 202, initial.text)
  const execution = [...sim.executions.values()].find((item) => item.assetVersionId === versionId)!
  sim.loseGrants(execution.executionId)
  const resumed = await post(canvas.id, body, actor)
  assert.equal(resumed.status, 202, resumed.text)
  await sim.completeUploaded(execution.executionId)
  const completed = await post(canvas.id, body, actor)
  assert.equal(completed.status, 200, completed.text)
  assert.equal(await verifyTask(env, actor, canvas.id, body.requestId), 2)
})

test('IC-003 已登记原片导出再导入，裁剪执行丢失授权后沿原写入恢复', async (t) => {
  const { actor, canvas, sim, versionId } = await boundArchive(env, ctx)
  const disable = env.platform.enableDeriveGrants(versionId)
  t.after(disable)
  const range = { startMs: 2500, endMs: 3000 }
  sim.setDeriveFixture(versionId, {
    output: { format: 'mp4', ...range },
    bytes: Buffer.from('trimmed registered video'),
    hold: true,
  })
  const body = { ...request(), operation: 'video-trim', ...range }
  const pending = await post(canvas.id, body, actor)
  assert.equal(pending.status, 202, pending.text)
  const execution = [...sim.executions.values()].find((e) => e.assetVersionId === versionId)!
  sim.loseGrants(execution.executionId)
  assert.equal((await post(canvas.id, body, actor)).status, 202)
  await sim.completeUploaded(execution.executionId)
  const result = await post(canvas.id, body, actor)
  assert.equal(result.status, 200, result.text)
  assert.deepEqual(canvasOf(result).document.nodes.at(-1)?.metadata.trimMs, range)
  assert.equal(await verifyTask(env, actor, canvas.id, body.requestId), 2)
  disable()
  assert.equal((await exportArchive(ctx, actor, canvas.id)).status, 200)
})

test('IC-003 失去原写授权时停止原执行，重试不得转写到另一目标', async (t) => {
  const { actor, canvas, sim, versionId } = await source('expire')
  t.after(env.platform.enableDeriveGrants(versionId))
  holdExtraction(sim, versionId, 'expired audio')
  const body = request()
  assert.equal((await post(canvas.id, body, actor)).status, 202)
  const execution = [...sim.executions.values()].find((e) => e.assetVersionId === versionId)!
  const grantId = new URL(execution.request.transfer.writeGrant.url).pathname.split('/').at(-1)!
  env.platform.revokeGrant(grantId)
  sim.loseGrants(execution.executionId)
  const prior = env.platform.requests.length
  const response = await post(canvas.id, body, actor)
  assert.equal(response.status, 409, response.text)
  assert.equal(sim.executionOf(execution.executionId)?.status, 'cancelled')
  assert.equal(sim.submissionsFor(execution.idempotencyKey).length, 1)
  assert.ok(!env.platform.requests.slice(prior).some((item) => item.pathname === '/v1/storage/write-grants'))
  assert.deepEqual(await openCanvas(ctx, actor, canvas.id), canvas)
})

test('IC-003 确认写入短暂失败后只恢复原单交付', async (t) => {
  const { actor, canvas, sim, versionId } = await boundArchive(env, ctx, 'derive-write')
  t.after(env.platform.enableDeriveGrants(versionId))
  sim.setDeriveFixture(versionId, { output: { format: 'wav' }, bytes: Buffer.from('write retry') })
  const body = request()
  env.platform.failNext('writeComplete')
  const pending = await post(canvas.id, body, actor)
  assert.equal(pending.status, 202, pending.text)
  assert.deepEqual(await openCanvas(ctx, actor, canvas.id), canvas)
  const completed = await post(canvas.id, body, actor)
  assert.equal(completed.status, 200, completed.text)
  assert.equal(await verifyTask(env, actor, canvas.id, body.requestId), 1)
})

test('IC-003 删除原节点后仍应按原单取消未决执行', async (t) => {
  const { actor, canvas, sim, versionId } = await source('remove')
  t.after(env.platform.enableDeriveGrants(versionId))
  holdExtraction(sim, versionId, 'deleted source')
  const body = request()
  assert.equal((await post(canvas.id, body, actor)).status, 202)
  const edited = await saveCanvasDocument(ctx, actor, {
    canvasId: canvas.id,
    expectedVersion: canvas.version,
    document: createEmptyCanvasDocument(),
  })
  assertCanvasFailure(await post(canvas.id, body, actor), 412, 'CANVAS_VERSION_CONFLICT')
  assert.equal([...sim.executions.values()].find((e) => e.assetVersionId === versionId)?.status, 'cancelled')
  assert.deepEqual(await openCanvas(ctx, actor, canvas.id), edited)
})

test('IC-003 持有期间撤权回滚派生结果，禁止继续会话取用', async (t) => {
  const { actor, canvas, sim, versionId } = await boundArchive(env, ctx, 'revoke-derive')
  t.after(env.platform.enableDeriveGrants(versionId))
  sim.setDeriveFixture(versionId, { output: { format: 'wav' }, bytes: Buffer.from('revoked') })
  const body = request()
  const send = () => post(canvas.id, body, actor)
  await revokeDuringHold(env, ctx, actor, send)
  const held = env.platform.holdEvents.find((e) => e.holderId.startsWith('canvas-derived:' + canvas.id + ':'))
  assert.ok(held)
  assert.equal(env.platform.isHeld(held.versionId, held.holderId), false)
  assert.equal((await send()).status, 403)
  await verifyTask(env, actor, canvas.id, body.requestId, 'failed')
})

test('IC-003 本空间 IC 已登记音频原件可剪辑，伪造引用不得读取', async (t) => {
  const { actor, simulator, node, document, reference } = await uploaded(env, 'direct-audio', 'audio')
  t.after(env.platform.enableDeriveGrants(reference.versionId))
  const range = { startMs: 2500, endMs: 3000 }
  const body = { ...request(), sourceNodeId: node.id, operation: 'audio-trim', ...range }
  node.metadata.assetReference = { ...reference, referenceId: 'forged' }
  const forged = await createCanvas(ctx, actor, { name: '伪造', document })
  const before = env.platform.readGrants.length
  assertCanvasFailure(await post(forged.id, body, actor), 422, 'CANVAS_DERIVE_SOURCE_INVALID')
  assert.equal(env.platform.readGrants.length, before)
  node.metadata.assetReference = reference
  const canvas = await createCanvas(ctx, actor, { name: '上传音频', document })
  simulator.setDeriveFixture(reference.versionId, {
    output: { format: 'wav', ...range },
    bytes: Buffer.from('direct audio output'),
  })
  const response = await post(canvas.id, body, actor)
  assert.equal(response.status, 200, response.text)
  assert.equal(canvasOf(response).document.nodes.at(-1)?.metadata.durationMs, 500)
})

test('IC-003 待处理原件失效时取消执行，不再签发读写授权', async () => {
  const { actor, canvas, sim, versionId } = await source('lost-source')
  holdExtraction(sim, versionId, 'expired source')
  const body = request()
  assert.equal((await post(canvas.id, body, actor)).status, 202)
  assert.ok(env.platform.markPendingDelete(versionId))
  const before = env.platform.readGrants.length
  const response = await post(canvas.id, body, actor)
  assert.equal(response.status, 422, response.text)
  assert.equal([...sim.executions.values()].find((e) => e.assetVersionId === versionId)?.status, 'cancelled')
  assert.equal(env.platform.readGrants.length, before)
  assert.deepEqual(await openCanvas(ctx, actor, canvas.id), canvas)
})

async function restart() {
  await env.restart()
  ctx = previewContext(env)
}

registerDeriveUsageTests({ environment: () => env, source, request, post, restart })
registerWriteAbandonTests()
