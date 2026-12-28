import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { test } from 'node:test'
import { holdReceipt } from './support/qa-icsv-receipt.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  scriptVideoContextOf,
  scriptVideoRequest,
  seedScriptVideoModels,
  seedScriptVideoProfile,
  type ScriptDetail,
} from './support/script-video-http-flow.mts'

async function stopFixture(t: import('node:test').TestContext) {
  const h = await startModelHarness()
  t.after(() => h.close())
  const ctx = scriptVideoContextOf(h)
  const target = await createScriptVideoTarget(ctx, 'stop-order')
  const sim = h.simulator
  seedScriptVideoModels(sim, target)
  await configureTestModelBudget(h.base, target.group.account, {
    entitlementId: openingIdFor(target.group.namespace),
    workspaceId: target.group.workspaceId,
    workbench: 'ic',
    model: 'vendor-l-storyboard-v1',
    operation: 'script.storyboard',
    terms: [{ unit: 'total_tokens', estimateAmount: 10 }],
  })
  const summary = async () =>
    bodyOf<SummaryView>(
      await h.request(usagePath(target, '/summary'), { cookie: target.group.account.cookie }),
      200,
    )
  const member = await h.addMember(target)
  const seed = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      name: '合成停止',
      requestKey: 'initial',
      scriptsText: '甲\n---\n乙',
    }),
    201,
  )
  const path = '/' + seed.copy.copyId
  return { ctx, h, sim, target, member, summary, path }
}

async function stopDuringSave({ ctx, sim, target, member, path }: Awaited<ReturnType<typeof stopFixture>>) {
  const hold = holdReceipt(sim.url)
  const save = scriptVideoRequest(ctx, target, 'PATCH', path, {
    expectedVersion: 1,
    requestKey: 'save-stop',
    settings: {
      aiStoryboard: true,
      autoGenerate: true,
      storyboardProfileKey: 'storyboard-default',
      videoProfileKey: 'video-default',
    },
  })
  const stop = (version: number, requestKey: string) =>
    scriptVideoRequest(ctx, target, 'POST', path + '/tasks/stop', { version, requestKey })
  try {
    await hold.ready
    assert.equal(sim.operations.length, 1)
    const denied = await scriptVideoRequest(
      ctx,
      target,
      'POST',
      path + '/tasks/stop',
      { version: 2, requestKey: 'save-stop' },
      member.cookie,
    )
    assert.equal(denied.status, 404)
    assert.equal((await stop(1, 'save-stop')).status, 409)
    assert.equal((await stop(2, 'wrong')).status, 409)
    for (let i = 0; i < 2; i++) {
      const response = await stop(2, 'save-stop')
      assert.equal(response.status, 202, response.text)
      const pending = bodyOf<ScriptDetail>(response, 202)
      assert.equal(pending.tasks[0]?.status, 'stop_requested')
    }
  } finally {
    hold.close()
    await save
  }
  return bodyOf<ScriptDetail>(await save, 200)
}

test('IC-017 主动停止保留已受理分镜，未送单项停止，重开不续跑', async (t) => {
  const fixture = await stopFixture(t)
  const { h, sim, target, summary, path } = fixture
  const done = await stopDuringSave(fixture)
  assert.deepEqual(
    done.tasks.map((task) => task.status),
    ['succeeded', 'stopped', 'stopped', 'stopped'],
  )
  assert.equal(done.tasks[0]?.invocationId, sim.operations[0]?.invocationId)
  assert.ok(done.tasks[0]?.result.promptText)
  assert.ok(done.tasks.every((task) => task.errorCode === null))
  const bill = await summary()
  assert.equal(bill.totals.settledAmount, 6)
  assert.equal(bill.reservations.length, 1)
  assert.equal(bill.reservations[0]?.usageId, 'usage_' + done.tasks[0]?.invocationId)
  await h.restart()
  const reopened = scriptVideoContextOf(h)
  assert.deepEqual(
    bodyOf<ScriptDetail>(await scriptVideoRequest(reopened, target, 'GET', path), 200).tasks,
    done.tasks,
  )
  assert.equal(
    (await scriptVideoRequest(reopened, target, 'POST', path + '/tasks/retry', { version: 2 })).status,
    409,
  )
  assert.equal(sim.operations.length, 1)
  assert.deepEqual((await summary()).ledgerEntries, bill.ledgerEntries)
})

for (const supported of [true, false]) {
  test('IC-017 异步分镜停止，' + (supported ? '确认后显示已取消' : '不支持取消则取回成功回执'), async (t) => {
    const h = await startModelHarness()
    t.after(() => h.close())
    const ctx = scriptVideoContextOf(h)
    const target = await createScriptVideoTarget(ctx, 'async-stop')
    const sim = h.simulator
    seedScriptVideoProfile(sim, target.group.namespace, {
      profileKey: 'board-async',
      modelId: supported ? 'vendor-async' : 'vendor-async-no-cancel',
      purpose: 'script.storyboard',
    })
    const seed = bodyOf<ScriptDetail>(
      await scriptVideoRequest(ctx, target, 'POST', '', {
        name: '异步停止',
        requestKey: 'initial',
        scriptsText: '甲\n---\n乙',
      }),
      201,
    )
    const path = '/' + seed.copy.copyId
    const hold = holdReceipt(sim.url)
    const save = scriptVideoRequest(ctx, target, 'PATCH', path, {
      expectedVersion: 1,
      requestKey: 'async-stop',
      settings: { aiStoryboard: true, storyboardProfileKey: 'board-async' },
    })
    try {
      await hold.ready
      const requested = bodyOf<ScriptDetail>(
        await scriptVideoRequest(ctx, target, 'POST', path + '/tasks/stop', {
          version: 2,
          requestKey: 'async-stop',
        }),
        202,
      )
      assert.equal(requested.tasks[0]?.status, 'stop_requested')
    } finally {
      hold.close()
      await save
    }
    const done = bodyOf<ScriptDetail>(await save, 200)
    assert.deepEqual(
      done.tasks.map((task) => task.status),
      [supported ? 'cancelled' : 'succeeded', 'stopped'],
    )
    assert.equal(done.tasks[0]?.invocationId, sim.operations[0]?.invocationId)
    assert.ok(done.tasks.every((task) => task.errorCode === null))
    assert.deepEqual(
      sim.operations.map((op) => op.kind),
      ['submit', supported ? 'cancel' : 'lookup'],
    )
    assert.equal(sim.requests.filter((r) => r.path.endsWith('/cancel')).length, 1)
  })
}
