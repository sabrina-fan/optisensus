import { videoPrice, videoBudget } from './support/ic-video-price.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import { channel } from 'node:diagnostics_channel'
import type { IncomingMessage } from 'node:http'
import { beforeSubmission, holdReceipt } from './support/qa-icsv-receipt.mts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import { modelRequests, modelSubmitBody } from './support/script-video-http-model-helpers.mts'
import {
  errorOf,
  bodyOf,
  createScriptVideoTarget,
  scriptVideoContextOf,
  scriptVideoRequest,
  seedScriptVideoModels,
  type ScriptDetail,
} from './support/script-video-http-flow.mts'
import { model, seedDirectVideo, seedWorkflow, workflow } from './support/qa-icsv-workflow.mts'

const ordinaryModel = 'vendor-l-video-v1'
const settings = { autoGenerate: true, videoProfileKey: 'scene-flow', videoWorkflowRef: workflow }
const input = { requestKey: 'scene-test', name: '合成工作流', scriptsText: '横屏 8 秒\n旁白：早安', settings }

async function fixture(t: TestContext, modelId = model, operation = 'media.generate') {
  const h = await startModelHarness()
  t.after(() => h.close())
  const target = await createScriptVideoTarget(scriptVideoContextOf(h), 'scene')
  const sim = h.simulator
  seedScriptVideoModels(sim, target)
  seedWorkflow(sim, target.group.namespace, modelId)
  const direct = operation === 'video.generate'
  if (direct) seedDirectVideo(sim, target.group.namespace, 'happywan')
  const ordinary = modelId === ordinaryModel || direct
  if (ordinary) videoPrice(sim, direct ? 'happywan' : 'video-default', true)
  await configureTestModelBudget(h.base, target.group.account, {
    entitlementId: openingIdFor(target.group.namespace),
    workspaceId: target.group.workspaceId,
    workbench: 'ic',
    model: modelId,
    operation,
    ...(ordinary && { limitAmountCny: videoBudget.limitAmountCny }),
    terms: [{ unit: 'total_tokens', estimateAmount: 100 }, ...(ordinary ? videoBudget.terms : [])],
  })
  const summary = async () =>
    bodyOf<SummaryView>(
      await h.request(usagePath(target, '/summary'), { cookie: target.group.account.cookie }),
      200,
    )
  const request = (method: 'POST' | 'GET' | 'PATCH', path: string, body?: unknown) =>
    scriptVideoRequest(scriptVideoContextOf(h), target, method, path, body)
  async function prepare(order: unknown) {
    if (!ordinary) return () => request('POST', '', order)
    const copy = bodyOf<ScriptDetail>(await request('POST', '', order), 201)
    const task = copy.tasks[0]!
    assert.equal(task.status, 'pending')
    const path = '/' + copy.copy.copyId + '/tasks/retry'
    const ref = { taskId: task.taskId, version: task.version }
    const { quote } = bodyOf<{ quote: { confirmation: string; priceVersion: string; estimate: number } }>(
      await request('POST', path, { ...ref, videoAction: 'quote' }),
      200,
    )
    assert.equal(quote.priceVersion, 'known-1')
    assert.equal(quote.estimate, 100)
    assert.equal(modelRequests(sim).length, 0)
    assert.equal((await summary()).reservations.length, 0)
    return async () => {
      const response = await request('POST', path, {
        ...ref,
        videoAction: 'confirm',
        confirmation: quote.confirmation,
      })
      if (response.status === 409) {
        const current = bodyOf<ScriptDetail>(await request('GET', '/' + copy.copy.copyId), 200)
        assert.equal(current.tasks[0]?.invocationId, null)
      }
      return response
    }
  }
  return { h, sim, request, summary, target, prepare }
}

test('IC-017 具名工作流按发布版本生成，丢回执重开只结算一笔', async (t) => {
  const { h, sim, request, summary } = await fixture(t)
  sim.loseNextResponseAfterCommit()
  const created = bodyOf<ScriptDetail>(await request('POST', '', input), 201)
  const task = created.tasks[0]!
  assert.equal(task.status, 'succeeded', JSON.stringify(task))
  assert.equal(task.result.mediaType, 'video/mp4')
  assert.ok(task.result.assetVersionId && task.result.durationMs)
  assert.deepEqual(created.version.settings.videoWorkflowRef, workflow)
  const sent = modelSubmitBody(modelRequests(sim)[0]!)
  assert.deepEqual(sent.input, {
    generation: {
      kind: 'workflow',
      workflow,
      references: [],
      count: 1,
      aspectRatio: '16:9',
      resolution: '720p',
    },
  })
  assert.ok(JSON.stringify(sent.parameters).includes('旁白：早安'))
  assert.ok(
    sim.requests.some(
      (r) =>
        r.method === 'GET' && new URLSearchParams(r.search).get('idempotencyKey') === sent.idempotencyKey,
    ),
  )
  const bill = await summary()
  assert.equal(bill.reservations.length, 1)
  assert.equal(bill.totals.settledAmount, 70)
  await h.restart()
  assert.deepEqual(
    bodyOf<ScriptDetail>(await request('GET', '/' + created.copy.copyId), 200).tasks,
    created.tasks,
  )
  assert.deepEqual(bodyOf<ScriptDetail>(await request('POST', '', input), 200).tasks, created.tasks)
  assert.equal(modelRequests(sim).length, 1)
  assert.deepEqual((await summary()).ledgerEntries, bill.ledgerEntries)
})

test('IC-017 未发布或不在具名白名单的版本先阻断分镜', async (t) => {
  const { request, sim } = await fixture(t)
  for (const version of ['v1', 'v3']) {
    const response = await request('POST', '', {
      ...input,
      settings: {
        ...settings,
        aiStoryboard: true,
        storyboardProfileKey: 'storyboard-default',
        videoWorkflowRef: { ...workflow, version },
      },
    })
    assert.equal(response.status, 422)
  }
  assert.equal(modelRequests(sim).length, 0)
})

test('IC-017 工作流图片不入库，重试只核原单', async (t) => {
  const { request, sim, h } = await fixture(t, 'synthetic-workflow-image')
  const created = bodyOf<ScriptDetail>(await request('POST', '', input), 201)
  assert.equal(created.tasks[0]?.status, 'failed')
  assert.ok(created.tasks[0]?.invocationId)
  await h.restart()
  const retry = bodyOf<ScriptDetail>(
    await request('POST', '/' + created.copy.copyId + '/tasks/retry', {
      kind: 'video',
      videoProfileKey: 'video-default',
    }),
    200,
  )
  assert.equal(retry.tasks[0]?.status, 'failed')
  assert.equal(retry.tasks[0]?.attempt, 1)
  assert.equal(modelRequests(sim).length, 1)
  assert.ok(!sim.requests.some((r) => r.path.includes('/holds')))
})

test('IC-017 异步工作流收到取消终态后不再送下一条', async (t) => {
  const { request, sim, h, target } = await fixture(t)
  const hold = holdReceipt(sim.url)
  const create = request('POST', '', { ...input, scriptsText: '甲\n---\n乙' })
  try {
    await hold.ready
    const id = sim.operations[0]!.invocationId
    const cancel = await h.api(target, '/invocations/' + id + '/cancel', { method: 'POST', body: {} })
    assert.equal(cancel.status, 202)
  } finally {
    hold.close()
    await create
  }
  const result = bodyOf<ScriptDetail>(await create, 201)
  assert.deepEqual(
    result.tasks.map((task) => task.status),
    ['cancelled', 'stopped'],
  )
  assert.equal(modelRequests(sim).length, 1)
})

test('IC-017 仅工作流档案必须指定版本，未命名限制时按发布列表，分镜文案不变', async (t) => {
  const { sim, request, target, h } = await fixture(t, 'synthetic-workflow-video')
  await configureTestModelBudget(h.base, target.group.account, {
    entitlementId: openingIdFor(target.group.namespace),
    workspaceId: target.group.workspaceId,
    workbench: 'ic',
    model: 'vendor-l-storyboard-v1',
    operation: 'script.storyboard',
    terms: [{ unit: 'total_tokens', estimateAmount: 10 }],
  })
  sim.publish(target.group.namespace, settings.videoProfileKey, {
    capabilities: ['media.generate', 'generation.workflow'],
  })
  const board = { ...settings, aiStoryboard: true, storyboardProfileKey: 'storyboard-default' }
  const blocked = await request('POST', '', { ...input, settings: { ...board, videoWorkflowRef: null } })
  assert.equal(blocked.status, 422)
  assert.equal(modelRequests(sim).length, 0)
  const ref = { key: workflow.key, version: 'v1' }
  const created = bodyOf<ScriptDetail>(
    await request('POST', '', { ...input, settings: { ...board, videoWorkflowRef: ref } }),
    201,
  )
  assert.deepEqual(
    created.tasks.map((task) => task.status),
    ['succeeded', 'succeeded'],
  )
  const sent = modelSubmitBody(modelRequests(sim, 'media.generate')[0]!)
  const prompt = created.tasks.find((task) => task.kind === 'storyboard')!.result.promptText
  assert.deepEqual(sent.parameters, {
    prompt: '根据下方完整分镜拍成一条视频。\n\n' + String(prompt),
    durationSec: 8,
    generateAudio: true,
  })
  assert.deepEqual((sent.input as { generation: { workflow: unknown } }).generation.workflow, ref)
})

for (const variant of [
  { label: '具名工作流', settings, modelId: model, operation: 'media.generate' },
  {
    label: '普通视频',
    settings: { autoGenerate: true, videoProfileKey: 'video-default' },
    modelId: ordinaryModel,
    operation: 'media.generate',
  },
  {
    label: 'HappyWan 视频',
    settings: { autoGenerate: true, videoProfileKey: 'happywan' },
    modelId: 'synthetic-happywan',
    operation: 'video.generate',
  },
  {
    label: '文本分镜',
    settings: { aiStoryboard: true, storyboardProfileKey: 'storyboard-default' },
    modelId: 'vendor-l-storyboard-v1',
    operation: 'script.storyboard',
  },
]) {
  const storyboard = variant.operation === 'script.storyboard'
  const key = variant.settings.videoProfileKey ?? variant.settings.storyboardProfileKey!
  const direct = variant.operation === 'video.generate'
  const ordinary = variant.modelId === ordinaryModel || direct
  const order = {
    ...input,
    settings: variant.settings,
    ...(direct && { scriptsText: '竖屏 8 秒\n旁白：早安' }),
  }
  const units = ordinary ? ['provider_fee_micros', 'total_tokens'] : ['total_tokens']
  function verifyReceipt(
    bill: SummaryView,
    receipt: import('./support/mp-005-simulator-types.mts').SimInvocation | undefined,
  ) {
    assert.ok(receipt?.usage)
    // MP-005 合成文本 4 + 2，媒体 50 + 20。两者按对应的原始用量回执结算。
    assert.equal(receipt.usage.totalTokens, storyboard ? 6 : 70)
    assert.deepEqual(bill.reservations.map((row) => row.unit).sort(), units)
    for (const row of bill.reservations) {
      assert.equal(row.usageId, receipt.usageId)
      assert.equal(row.status, 'settled')
      assert.equal(row.settledAmount, row.unit === 'total_tokens' ? receipt.usage.totalTokens : 100)
    }
    assert.equal(bill.totals.reservedAmount, 0)
    assert.equal(bill.totals.settledAmount, receipt.usage.totalTokens + (ordinary ? 100 : 0))
    assert.deepEqual(
      bill.ledgerEntries
        .filter((row) => row.kind === 'settle')
        .map((row) => row.unit)
        .sort(),
      units,
    )
  }
  test('IC-017 ' + variant.label + '在受理前同模型换版，拒绝旧版、释放预算且不回落', async (t) => {
    const { sim, target, prepare, summary } = await fixture(t, variant.modelId, variant.operation)
    const submit = await prepare(order)
    let published = 0
    const unsubscribe = beforeSubmission(sim.url, () => {
      published = sim.publish(target.group.namespace, key, { displayName: '合成换版' })
    })
    const response = await submit().finally(unsubscribe)
    assert.equal(published, 2)
    assert.equal(sim.operations.length, 0)
    const sent = modelRequests(sim).map(modelSubmitBody)
    assert.equal(sent.length, 1)
    assert.deepEqual(sent[0]?.expectedModel, { modelId: variant.modelId, configVersion: 1 })
    const bill = await summary()
    assert.equal(bill.totals.settledAmount, 0)
    assert.equal(bill.totals.reservedAmount, 0)
    assert.deepEqual(bill.reservations.map((row) => row.unit).sort(), units)
    for (const row of bill.reservations) {
      assert.equal(row.status, 'released')
      assert.equal(row.usageId, null)
    }
    if (ordinary) errorOf(response, 409, 'MODEL_CONFIG_CHANGED')
    else {
      const created = bodyOf<ScriptDetail>(response, 201)
      assert.equal(created.tasks[0]?.status, 'failed')
      assert.equal(created.tasks[0]?.errorCode, 'MODEL_CONFIG_CHANGED')
      assert.equal(created.tasks[0]?.invocationId, null)
    }
  })
  test('IC-017 ' + variant.label + '回执与首次查单均丢失，下架后重启按原键恢复任务及账单', async (t) => {
    const { request, sim, h, target, summary, prepare } = await fixture(t, variant.modelId, variant.operation)
    const events = channel('http.server.request.start')
    const port = Number(new URL(sim.url).port)
    const failLookup = (message: unknown) => {
      // 普通视频确认前会先查旧键。只在受理后的查单注入故障。
      if (!sim.operations.some((op) => op.kind === 'submit')) return
      const { request: req } = message as { request: IncomingMessage }
      if (req.socket.localPort === port && req.method === 'GET' && req.url?.includes('idempotencyKey='))
        sim.failNext(503, 'PLATFORM_UNAVAILABLE')
    }
    const submit = await prepare(order)
    events.subscribe(failLookup)
    sim.loseNextResponseAfterCommit()
    const created = await submit().finally(() => events.unsubscribe(failLookup))
    const copy = bodyOf<ScriptDetail>(created, ordinary ? 200 : 201)
    assert.equal(copy.tasks[0]?.errorCode, 'SCRIPT_VIDEO_RECEIPT_UNKNOWN')
    sim.setProfileEnabled(target.group.namespace, key, false)
    await h.restart()
    const retry = bodyOf<ScriptDetail>(
      await request(
        'POST',
        '/' + copy.copy.copyId + '/tasks/retry',
        storyboard
          ? { kind: 'storyboard', storyboardProfileKey: 'storyboard-alternative' }
          : { kind: 'video', videoProfileKey: 'video-default' },
      ),
      200,
    )
    assert.equal(retry.tasks[0]?.status, 'succeeded', JSON.stringify(retry.tasks))
    assert.equal(retry.tasks[0]?.result.modelId, variant.modelId)
    if (storyboard) assert.ok(retry.tasks[0]?.result.promptText)
    else assert.equal(retry.tasks[0]?.result.mediaType, 'video/mp4')
    assert.equal(retry.tasks[0]?.attempt, 1)
    assert.equal(modelRequests(sim).length, 1)
    assert.equal(modelSubmitBody(modelRequests(sim)[0]!).purpose, variant.operation)
    verifyReceipt(await summary(), sim.invocation(target.group.namespace, retry.tasks[0]!.invocationId!))
  })

  test('IC-017 ' + variant.label + '受理后丢回执，查单前换模型仍恢复原版本且只结算一次', async (t) => {
    const { sim, target, request, summary, h, prepare } = await fixture(t, variant.modelId, variant.operation)
    const publish = (modelId: string) => sim.publish(target.group.namespace, key, { modelId })
    assert.equal(publish(variant.modelId), 2)
    const events = channel('http.server.request.start')
    const port = Number(new URL(sim.url).port)
    const submit = await prepare(order)
    let published = 0
    function replaceBeforeLookup(message: unknown) {
      // 普通视频确认前会先查旧键。只在受理后的查单注入故障。
      if (!sim.operations.some((op) => op.kind === 'submit')) return
      const { request: req } = message as { request: IncomingMessage }
      if (req.socket.localPort !== port || req.method !== 'GET' || !req.url?.includes('idempotencyKey='))
        return
      events.unsubscribe(replaceBeforeLookup)
      published = publish('synthetic-workflow-video-replacement')
    }
    events.subscribe(replaceBeforeLookup)
    sim.loseNextResponseAfterCommit()
    const response = await submit().finally(() => events.unsubscribe(replaceBeforeLookup))
    const created = bodyOf<ScriptDetail>(response, ordinary ? 200 : 201)
    assert.equal(published, 3)
    const task = created.tasks[0]!
    assert.equal(task.status, 'succeeded')
    assert.equal(task.result.modelId, variant.modelId)
    assert.equal(task.result.configVersion, 2)
    if (storyboard) assert.ok(task.result.promptText)
    else assert.equal(task.result.mediaType, 'video/mp4')
    await h.restart()
    const replay = bodyOf<ScriptDetail>(await request('POST', '', order), 200)
    assert.deepEqual(replay.tasks, created.tasks)
    const sent = modelRequests(sim).map(modelSubmitBody)
    assert.equal(sent.length, 1)
    assert.deepEqual(sent[0]?.expectedModel, { modelId: variant.modelId, configVersion: 2 })
    verifyReceipt(await summary(), sim.invocation(target.group.namespace, task.invocationId!))
  })
}
