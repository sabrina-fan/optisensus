import { fundVideo, videoPrice } from './support/ic-video-price.mts'
import { confirmVideos } from './support/script-video-http-videos.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beforeSubmission } from './support/qa-icsv-receipt.mts'
import { invocationView } from './support/mp-005-simulator-model.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import { modelRequests, modelSubmitBody, taskOf } from './support/script-video-http-model-helpers.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  scriptVideoContextOf,
  scriptVideoRequest,
  seedScriptVideoModels,
  type ScriptDetail,
} from './support/script-video-http-flow.mts'

for (const kind of ['storyboard', 'video']) {
  test('IC-017 ' + kind + ' 受理后丢回执，重启重开和同键重放只受理一次', async (t) => {
    const harness = await startModelHarness()
    t.after(() => harness.close())
    const ctx = scriptVideoContextOf(harness)
    const target = await createScriptVideoTarget(ctx, 'recover-' + kind)
    const sim = harness.simulator
    seedScriptVideoModels(sim, target)
    const input = {
      requestKey: 'recover-' + kind,
      scriptsText: '横屏 8 秒\n旁白：甲\r乙',
      name: '合成回执',
      settings:
        kind === 'storyboard'
          ? { aiStoryboard: true, storyboardProfileKey: 'storyboard-default' }
          : { autoGenerate: true, videoProfileKey: 'video-default' },
    }
    if (kind === 'video') {
      videoPrice(sim, 'video-default')
      await fundVideo(harness.base, target.group, 'vendor-l-video-v1')
    }
    sim.loseNextResponseAfterCommit()
    const initial = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'POST', '', input), 201)
    if (kind === 'video') {
      assert.equal(initial.tasks[0]?.status, 'pending')
      assert.equal(modelRequests(sim).length, 0)
    }
    const created = kind === 'video' ? await confirmVideos(ctx, target, initial) : initial
    assert.equal(created.tasks[0]?.status, 'succeeded', JSON.stringify(created.tasks))
    await harness.restart()
    const next = scriptVideoContextOf(harness)
    const opened = bodyOf<ScriptDetail>(
      await scriptVideoRequest(next, target, 'GET', '/' + created.copy.copyId),
      200,
    )
    const replay = bodyOf<ScriptDetail>(await scriptVideoRequest(next, target, 'POST', '', input), 200)
    assert.deepEqual(opened.tasks, created.tasks)
    assert.deepEqual(replay.tasks, created.tasks)
    assert.equal(sim.operations.length, 1)
    assert.equal(modelRequests(sim).length, 1)
    const sent = modelSubmitBody(modelRequests(sim)[0]!)
    assert.ok(
      sim.requests.some(
        (entry) =>
          entry.method === 'GET' &&
          new URLSearchParams(entry.search).get('idempotencyKey') === sent.idempotencyKey,
      ),
    )
    if (kind === 'storyboard') {
      const { messages } = sent.input as { messages: { content: string }[] }
      assert.equal(
        messages[1]!.content,
        String.raw`{"画幅":"16:9","总秒数":8,"拍摄要求":"真人生活短剧，中文同期声，无字幕、无配乐。保留原对白，开场直接进入动作，问答紧接，动作与台词同步，留足最后一句。","原稿":"横屏 8 秒\n旁白：甲\r乙"}`,
      )
    }
  })
}

test('IC-017 分镜供应商状态不明，重开重试只查原单，不换档案送新单', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ctx = scriptVideoContextOf(harness)
  const target = await createScriptVideoTarget(ctx, 'uncertain')
  const sim = harness.simulator
  seedScriptVideoModels(sim, target)
  sim.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const created = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'unknown-receipt',
      name: '待核对',
      scriptsText: '旁白：早安',
      settings: { aiStoryboard: true, storyboardProfileKey: 'storyboard-default' },
    }),
    201,
  )
  assert.equal(created.tasks[0]?.status, 'failed')
  await harness.restart()
  const reopened = scriptVideoContextOf(harness)
  const beforeRetry = sim.requests.length
  const retry = bodyOf<ScriptDetail>(
    await scriptVideoRequest(reopened, target, 'POST', '/' + created.copy.copyId + '/tasks/retry', {
      kind: 'storyboard',
      storyboardProfileKey: 'storyboard-backup',
    }),
    200,
  )
  assert.equal(modelRequests(sim).length, 1)
  assert.deepEqual(
    sim.operations.map((operation) => operation.outcome),
    ['failed'],
  )
  assert.equal(retry.tasks[0]?.attempt, 1)
  assert.equal(retry.tasks[0]?.status, 'failed')
  const key = modelSubmitBody(modelRequests(sim)[0]!).idempotencyKey
  assert.ok(
    sim.requests
      .slice(beforeRetry)
      .some(
        (entry) => entry.method === 'GET' && new URLSearchParams(entry.search).get('idempotencyKey') === key,
      ),
  )
})

test('IC-017 指定未绑定工作流时不降级到普通视频模型，也不先扣分镜', async (t) => {
  const harness = await startModelHarness()
  t.after(() => harness.close())
  const ctx = scriptVideoContextOf(harness)
  const target = await createScriptVideoTarget(ctx, 'workflow')
  const sim = harness.simulator
  seedScriptVideoModels(sim, target)
  const response = await scriptVideoRequest(ctx, target, 'POST', '', {
    requestKey: 'workflow-priority',
    name: '工作流优先',
    scriptsText: '竖屏 8 秒\n旁白：出发',
    settings: {
      videoWorkflowRef: 'unbound',
      autoGenerate: true,
      videoProfileKey: 'video-default',
      aiStoryboard: true,
      storyboardProfileKey: 'storyboard-default',
    },
  })
  assert.equal(modelRequests(sim).length, 0)
  assert.equal(response.status, 422)
})

test('IC-017 分镜取消、状态未知或查单超时时停止后续分镜和自动出片', async (t) => {
  const h = await startModelHarness()
  t.after(() => h.close())
  const ctx = scriptVideoContextOf(h)
  const target = await createScriptVideoTarget(ctx, 'stop')
  const sim = h.simulator
  seedScriptVideoModels(sim, target)
  const settings = { aiStoryboard: true, storyboardProfileKey: 'storyboard-default' }
  const seed = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'seed-stop',
      name: '合成',
      scriptsText: '旁白：早安',
      settings,
    }),
    201,
  )
  const original = sim.invocation(target.group.namespace, seed.tasks[0]!.invocationId!)
  assert.ok(original)
  for (const status of ['cancelled', 'unknown', 'pending']) {
    const before = modelRequests(sim).length
    const stopOverride = beforeSubmission(sim.url, () =>
      sim.overrideNext(202, {
        contractVersion: SIM005_VERSION,
        traceId: 'trace-icsv-' + status,
        replayed: false,
        invocation: {
          ...invocationView(original),
          invocationId: 'inv_icsv' + status,
          usageId: 'usage_icsv' + status,
          status,
          completedAt: null,
          output: null,
          usage: null,
        },
      }),
    )
    t.after(stopOverride)
    const copy = bodyOf<ScriptDetail>(
      await scriptVideoRequest(ctx, target, 'POST', '', {
        requestKey: 'stop-' + status,
        name: '合成',
        scriptsText: '旁白：甲\n---\n旁白：乙',
        settings: { ...settings, autoGenerate: true, videoProfileKey: 'video-default' },
      }),
      201,
    )
    assert.equal(sim.operations.length, 1)
    assert.equal(modelRequests(sim).length, before + 1)
    assertStoppedTasks(copy, status)

    if (status !== 'pending') continue
    await verifyTimeoutRetry(h, target, copy)
  }
})

function assertStoppedTasks(copy: ScriptDetail, status: string) {
  assert.equal(copy.tasks.length, 4)
  const first = taskOf(copy, 'storyboard', '01')
  assert.equal(first.status, status === 'cancelled' ? 'cancelled' : 'failed')
  assert.equal(first.errorCode, status === 'cancelled' ? null : 'SCRIPT_VIDEO_RECEIPT_UNKNOWN')
  assert.equal(first.invocationId, 'inv_icsv' + status)
  for (const task of [
    taskOf(copy, 'storyboard', '02'),
    taskOf(copy, 'video', '01'),
    taskOf(copy, 'video', '02'),
  ]) {
    assert.equal(task.status, 'stopped')
    assert.equal(task.invocationId, null)
  }
}

async function verifyTimeoutRetry(
  h: Awaited<ReturnType<typeof startModelHarness>>,
  target: Awaited<ReturnType<typeof createScriptVideoTarget>>,
  copy: ScriptDetail,
) {
  const sim = h.simulator
  await h.restart()
  const endpoint = '/' + copy.copy.copyId + '/tasks/retry'
  const before = sim.requests.length
  const retry = bodyOf<ScriptDetail>(
    await scriptVideoRequest(scriptVideoContextOf(h), target, 'POST', endpoint, {
      kind: 'storyboard',
      itemKey: '01',
    }),
    200,
  )
  const order = retry.tasks.find((task) => task.invocationId)
  assert.equal(order?.invocationId, 'inv_icsvpending')
  assert.equal(order?.attempt, 1)
  assert.equal(order?.errorCode, 'SCRIPT_VIDEO_RECEIPT_UNKNOWN')
  assert.ok(
    sim.requests.slice(before).some((req) => req.method === 'GET' && req.path.endsWith('/inv_icsvpending')),
  )
  assert.equal(sim.operations.length, 1)
}
