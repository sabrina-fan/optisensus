import { spawnSync } from 'node:child_process'
import { ffmpegPathForTests } from './hypit-fixtures.mts'
import type { SummaryView } from './usage-http-harness.mts'
import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { createMinimalJpeg } from './frame-studio-image-fixtures.mts'
import { approveStage, editOf, type EditApprovalTarget } from './edit-approval-http-flow.mts'
import { openingIdFor, type PermissionContext } from './permissions-http-flow.mts'
import { configureTestModelBudget } from './model-budget-test-api.mts'
import { revReq } from './edit-revision-http-flow.mts'
import type { Mp003Simulator, SimulatedExecution } from './mp-003-simulator-types.mts'

async function finish(sim: Mp003Simulator, execution: SimulatedExecution, source: Buffer | 'render') {
  const r = execution.request
  assert.ok(r.operation === 'media.frame' && r.selection.strategy === 'timestamp')
  const bytes =
    source === 'render'
      ? await readPreviewFrame(r.transfer.readGrants[0]!.url, r.selection.point.pts)
      : source
  const url = new URL(r.transfer.writeGrant.url)
  assert.equal(url.hostname, '127.0.0.1')
  const reply = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: new Uint8Array(bytes),
    redirect: 'error',
  })
  assert.ok(reply.ok)
  const { writeId, sha256 } = (await reply.json()) as { writeId: string; sha256: string }
  const pts = Math.floor(r.selection.point.pts / 500) * 500
  sim.complete(execution.executionId, {
    objectVersion: writeId,
    sourceObjectVersion: r.assetVersionId,
    byteSize: bytes.length,
    sha256,
    contentType: 'image/jpeg',
    width: 160,
    height: 90,
    actual: { pts, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
  })
}

export function configureMedia(
  sim: Mp003Simulator,
  id: string,
  bytes: Buffer | 'render',
  durationPts = 1000,
  beforeFinish?: () => Promise<void>,
) {
  const points: number[] = []
  sim.setProbe(id, {
    width: 160,
    height: 90,
    codedWidth: 160,
    codedHeight: 90,
    rotation: 0,
    firstPts: 0,
    durationPts,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    frameRateNumerator: 2,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: false,
    videoCodec: 'h264',
  })
  sim.setFrameFixture(id, {
    hold: true,
    onHeld(e) {
      const r = e.request
      assert.ok(r.operation === 'media.frame' && r.selection.strategy === 'timestamp')
      assert.deepEqual(r.output.sizing, { mode: 'box', maxWidth: 640, maxHeight: 960 })
      points.push(r.selection.point.pts)
      void Promise.resolve(beforeFinish?.())
        .then(() => finish(sim, e, bytes))
        .catch(() => sim.fail(e.executionId, 'INVALID_FRAME', false))
    },
  })
  return points
}

async function fund(env: ApiHttpTestEnvironment, group: EditApprovalTarget['group']) {
  await configureTestModelBudget(env.base, group.account, {
    workspaceId: group.workspaceId,
    entitlementId: openingIdFor(group.namespace),
    workbench: 'cy',
    operation: 'media.frame',
    model: 'frame-model-studio',
    taskKind: 'clip_frame',
  })
  await configureTestModelBudget(env.base, group.account, {
    workspaceId: group.workspaceId,
    entitlementId: openingIdFor(group.namespace),
    workbench: 'cy',
    operation: 'recipe.patch',
    model: 'vendor-recipe-patch-vision',
    terms: [{ unit: 'total_tokens', estimateAmount: 1000 }],
  })
}

type Scenario = {
  ctx: PermissionContext
  target: EditApprovalTarget
  editId: string
  base: { profileKey: string }
  profileKey: string
  annotationIds: string[]
}
export async function usage({ ctx, target: { group } }: Scenario) {
  const path = '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/cy/usage/summary'
  const res = await ctx.client.request(path, { cookie: group.account.cookie })
  assert.equal(res.status, 200)
  return res.body as SummaryView
}
function requests(env: ApiHttpTestEnvironment, s: Scenario) {
  const { ctx, target, editId, profileKey } = s
  const calls = () =>
    env.modelsSimulator!.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
  const before = calls().length
  const send = (version: number, annotationIds: string[], overrides = {}) =>
    revReq(ctx, target, editId, '/patches/generate', {
      method: 'POST',
      body: {
        ...s.base,
        profileKey,
        expectedFlowVersion: version,
        visionMode: 'original',
        inputVersion: 2,
        idempotencyKey: 'auto-' + version,
        annotationIds,
        ...overrides,
      },
    })
  return { calls, send, before }
}

export async function checkAutomatic(env: ApiHttpTestEnvironment, s: Scenario) {
  const { ctx, target, editId } = s
  const { group } = target
  const bytes = await createMinimalJpeg(160, 90)
  await fund(env, group)
  const { calls, send, before } = requests(env, s)
  const sample = editOf(
    await approveStage(ctx, target, editId, { stage: 'screenshots', version: 1, slot: 'B' }),
  ).sample!
  const wrong = configureMedia(env.simulator!, sample.outputVersionId, bytes, 2000)
  const rejected = await send(2, [])
  assert.equal(rejected.status, 409)
  assert.equal((rejected.body as { code: string }).code, 'EDIT_REVISION_FRAME_JOB_UNAVAILABLE')
  assert.deepEqual(wrong, [])
  assert.equal(calls().length, before)
  const points = configureMedia(env.simulator!, sample.outputVersionId, bytes)
  assert.equal((await send(2, [], { profileKey: s.base.profileKey })).status, 400)
  assert.deepEqual(points, [])
  env.simulator!.dropNextReceiptAfterPersist()
  env.modelsSimulator!.loseNextResponseAfterCommit()
  const res = await send(2, [])
  assert.equal(res.status, 201, res.text.slice(0, 170))
  assert.deepEqual(points, [120, 500, 880])
  const afterSample = await usage(s)
  assert.equal(afterSample.reservations.filter((r) => r.model === 'frame-model-studio').length, 6)
  assert.equal(afterSample.reservations.filter((r) => r.model === 'vendor-recipe-patch-vision').length, 1)
  assert.equal((await send(2, [])).status, 200)
  assert.deepEqual((await usage(s)).counts, afterSample.counts)
  assert.equal(points.length, 3)
  assert.equal(calls().length, before + 1)
  const final = editOf(await approveStage(ctx, target, editId, { stage: 'sample', version: 2 })).final!
  const last = configureMedia(env.simulator!, final.outputVersionId, bytes)
  const reply = await send(3, s.annotationIds)
  assert.equal(reply.status, 201, reply.text.slice(0, 170))
  assert.deepEqual(last, [120, 500, 880])
  assert.equal(calls().length, before + 2)
  const afterFinal = await usage(s)
  assert.equal((await send(3, s.annotationIds)).status, 200)
  assert.deepEqual((await usage(s)).counts, afterFinal.counts)
  assert.equal(afterFinal.reservations.filter((r) => r.model === 'frame-model-studio').length, 12)
  checkPackets(calls().slice(before), sample.outputVersionId, final.outputVersionId)
  const reused = await send(3, [], { idempotencyKey: 'another-revision' })
  assert.equal(reused.status, 201, reused.text.slice(0, 170))
  assert.deepEqual(last, [120, 500, 880])
  assert.equal(calls().length, before + 3)
  assert.equal((await usage(s)).reservations.filter((r) => r.model === 'frame-model-studio').length, 12)
}
function checkPackets(rows: { body?: unknown }[], sample: string, final: string) {
  for (const [i, n] of [3, 6].entries()) {
    const packet = rows[i]!.body as {
      input: { messages: { content: [{ text: string }, ...{ sample: { assetVersionId: string } }[]] }[] }
    }
    const [text, ...images] = packet.input.messages[1]!.content
    assert.equal(images.length, n)
    const context = JSON.parse(text.text.split('\n上下文：')[1]!) as { automaticFrames: unknown[] }
    assert.deepEqual(
      context.automaticFrames,
      [0.12, 0.5, 0.88].map((seconds, index) => ({
        image: n - 2 + index,
        seconds,
        version: i ? final : sample,
      })),
    )
    assert.equal(new Set(images.map((x) => x.sample.assetVersionId)).size, n)
  }
}

async function readPreviewFrame(url: string, pts: number) {
  assert.equal(new URL(url).hostname, '127.0.0.1')
  const response = await fetch(url, { redirect: 'error' })
  assert.ok(response.ok)
  const input = Buffer.from(await response.arrayBuffer())
  const frame = spawnSync(
    ffmpegPathForTests(),
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'pipe',
      '-i',
      'pipe:0',
      '-ss',
      String(pts / 1000),
      '-frames:v',
      '1',
      '-f',
      'mjpeg',
      'pipe:1',
    ],
    { input, timeout: 10000 },
  )
  assert.equal(frame.status, 0)
  assert.ok(frame.stdout.length > 100)
  return frame.stdout
}
