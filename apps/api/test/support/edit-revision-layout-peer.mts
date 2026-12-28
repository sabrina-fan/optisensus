import { assetsPath } from './assets-http-flow.mts'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { startOnFreePort } from '../../../../tools/dev/services-harness.mts'
import { taskApiEnv } from './tasks-env.mts'
import { createApiClient } from './identity-http-client.mts'
import { startPlatformGateway } from './platform-gateway.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './hypit-fixtures.mts'
import { revReq } from './edit-revision-http-flow.mts'
import { usage, configureMedia } from './edit-revision-auto-frames.mts'

type Scenario = Parameters<typeof usage>[0]
async function peer(env: ApiHttpTestEnvironment) {
  const gateway = await startPlatformGateway({
    routes: ['/v2/', '/v3/'].map((prefix) => ({ prefix, target: env.simulator!.url })),
    fallback: env.platform.url,
  })
  const config = {
    runtimeEnv: env.space.runtimeEnv,
    simulatorUrl: gateway.url,
    extraEnv: {
      NODE_ENV: 'test',
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  }
  try {
    const api = await startOnFreePort({
      cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
      args: ['apps/api/dist/main.js'],
      label: 'CY-007 layout peer',
      env: (port) => ({ ...process.env, ...taskApiEnv(config, port) }),
      health: (port) => 'http://127.0.0.1:' + port + '/health',
    })
    return {
      client: createApiClient('http://127.0.0.1:' + api.port),
      close: async () => {
        try {
          await api.running.stop()
        } finally {
          await gateway.close()
        }
      },
    }
  } catch (error) {
    await gateway.close()
    throw error
  }
}

async function flowStamp({ ctx, target, editId }: Scenario) {
  const reply = await revReq(ctx, target, editId, '')
  assert.equal(reply.status, 200)
  const { edit } = reply.body as { edit: { version: number; updatedAt: string } }
  assert.equal(edit.version, 1)
  assert.ok(Number.isFinite(Date.parse(edit.updatedAt)))
  return edit.updatedAt
}

export async function checkPair(env: ApiHttpTestEnvironment, s: Scenario) {
  const { ctx, target, editId } = s
  const prepare = (client: typeof ctx.client, renderId?: string) =>
    revReq({ ...ctx, client }, target, editId, '/layout-preview', {
      method: 'POST',
      body: { expectedFlowVersion: 1, slot: 'A', renderId },
    })
  const stamp = await flowStamp(s)
  const second = await peer(env)
  try {
    const before = env.platform.holdEvents.length
    const [a, b] = await Promise.all([prepare(ctx.client), prepare(second.client)])
    assert.equal(a.status, 200)
    assert.equal(b.status, 200)
    const rows = [a, b].map((r) => r.body as { renderId: string; outputVersionId: string })
    const outputs = [...new Set(rows.map((r) => r.outputVersionId))]
    const points = outputs.map((id) => configureMedia(env.simulator!, id, 'render'))
    const initial = await usage(s)
    const [left, right] = await Promise.all([
      prepare(ctx.client, rows[0]!.renderId),
      prepare(second.client, rows[1]!.renderId),
    ])
    const after = await usage(s)
    checkMeter(initial, after)
    const counts = {
      versions: outputs.length,
      holds: env.platform.holdEvents
        .slice(before)
        .filter((e) => e.action === 'acquire' && e.holderId.startsWith('animation:')).length,
      points,
      reservations: after.reservations.length - initial.reservations.length,
      status: [left.status, right.status],
    }
    console.info('CY-007 pair', JSON.stringify(counts))
    assert.deepEqual(counts, { versions: 1, holds: 1, points: [[500]], reservations: 2, status: [200, 200] })
    assert.deepEqual(a.body, b.body)
    assert.equal(await flowStamp(s), stamp)
    const preview = (response: typeof a) => (response.body as { layoutPreview: unknown }).layoutPreview
    assert.ok(preview(left))
    assert.deepEqual(preview(left), preview(right))
    await env.restart()
    ctx.client = createApiClient(env.base)
    assert.deepEqual((await prepare(ctx.client)).body, a.body)
    assert.deepEqual(preview(await prepare(ctx.client, rows[0]!.renderId)), preview(left))
    assert.deepEqual((await usage(s)).counts, after.counts)
    assert.deepEqual(points, [[500]])
    assert.equal(await flowStamp(s), stamp)
    assert.equal(
      env.platform.holdEvents.slice(before).filter((e) => e.holderId.startsWith('animation:')).length,
      1,
    )
    assert.ok(env.platform.isHeld(rows[0]!.outputVersionId, 'animation:' + rows[0]!.renderId))
  } finally {
    await second.close()
  }
}

async function renderIds({ ctx, target, editId }: Scenario) {
  const res = await revReq(ctx, target, editId, '/revisions')
  assert.equal(res.status, 200)
  return (
    res.body as { workspace: { currentRevision: { renders: { renderId: string }[] } } }
  ).workspace.currentRevision.renders.map((r) => r.renderId)
}
export async function staleDuringHold(env: ApiHttpTestEnvironment, s: Scenario, failRelease = false) {
  const { ctx, target, editId } = s
  const before = await renderIds(s)
  const usageBefore = (await usage(s)).counts
  const retained = env.platform.holdEvents.filter(
    (e) =>
      e.action === 'acquire' &&
      before.some((id) => e.holderId === 'animation:' + id) &&
      env.platform.isHeld(e.versionId, e.holderId),
  )
  const count = env.platform.holdEvents.length
  const gate = env.platform.pauseNextHold()
  const pending = revReq(ctx, target, editId, '/layout-preview', {
    method: 'POST',
    body: { expectedFlowVersion: 1, slot: 'C' },
  })
  try {
    await Promise.race([
      gate.started,
      pending.then((r) => {
        throw new Error('提前返回 ' + r.status)
      }),
    ])
    const changed = await revReq(ctx, target, editId, '/rechoose', { method: 'POST', body: { version: 1 } })
    assert.equal(changed.status, 200)
    if (failRelease) env.platform.failNext('release')
  } finally {
    gate.release()
  }
  assert.equal((await pending).status, 409)
  const events = env.platform.holdEvents.slice(count)
  const kept = await renderIds(s)
  console.info(
    'CY-007 invalidation',
    JSON.stringify({ actions: events.map((e) => e.action), renderDelta: kept.length - before.length }),
  )
  assert.deepEqual(
    events.map((e) => e.action),
    ['acquire', 'release'],
  )
  const hold = events[0]!
  assert.equal(events[1]!.holderId, hold.holderId)
  assert.equal(events[1]!.versionId, hold.versionId)
  if (failRelease) {
    assert.ok(env.platform.isHeld(hold.versionId, hold.holderId))
    await recover(env, s)
  }
  assert.equal(env.platform.isHeld(hold.versionId, hold.holderId), false)
  assert.deepEqual(kept, before)
  assert.deepEqual((await usage(s)).counts, usageBefore)
  if (!failRelease) assert.ok(retained.length >= 2)
  for (const prior of retained) assert.ok(env.platform.isHeld(prior.versionId, prior.holderId))
}

type Summary = Awaited<ReturnType<typeof usage>>
function checkMeter(initial: Summary, after: Summary) {
  const terms = after.reservations.filter((row) => !initial.reservations.some((prior) => prior.id === row.id))
  const ledger = after.ledgerEntries.filter(
    (row) => !initial.ledgerEntries.some((prior) => prior.id === row.id),
  )
  console.info(
    'CY-007 usage',
    JSON.stringify(
      terms.map(({ unit, status, settledAmount, estimatedAmount }) => [
        unit,
        status,
        estimatedAmount,
        settledAmount,
      ]),
    ),
    ledger
      .map((e) => e.kind)
      .sort()
      .join(','),
  )
  assert.equal(new Set(terms.map((row) => row.taskId)).size, 1)
  assert.equal(new Set(terms.map((row) => row.executionId)).size, 1)

  assert.ok(terms.every((t) => t.executionId && t.usageId && t.status === 'settled'))
  assert.deepEqual(
    terms.toSorted((a, b) => a.unit.localeCompare(b.unit)).map((t) => [t.unit, t.settledAmount]),
    [
      ['compute_ms', 1200],
      ['provider_fee_micros', 360],
    ],
  )
  assert.deepEqual(ledger.map((e) => e.kind).sort(), ['reserve', 'reserve', 'settle', 'settle'])
}

async function recover(env: ApiHttpTestEnvironment, s: Scenario) {
  await env.restart()
  s.ctx.client = createApiClient(env.base)
  const { group, project } = s.target
  for (const drained of [1, 0]) {
    const reply = await s.ctx.client.request(assetsPath(group, project.id) + '/reconcile', {
      cookie: group.account.cookie,
      method: 'POST',
      body: {},
    })
    assert.equal(reply.status, 200)
    assert.deepEqual(reply.body, { status: 'ok', outbox: { drained, pending: 0 } })
  }
}
