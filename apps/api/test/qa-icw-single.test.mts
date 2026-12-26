import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  activeHarness as harness,
  createRule,
  FEE,
  putBudget,
  summary,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'
import {
  imageWorkflowsPath,
  runOf,
  setup,
  workbenchBase,
  type RunView,
} from './support/ic-006-image-workflow-support.mts'

useBudgetHarness()

const item = { variables: { subject: '海岸' } }
const submissions = () =>
  harness.simulator.requests.filter((r) => r.path === '/v1/models/invocations' && r.method === 'POST')

async function scenario(count = 1, profileKey = 'image-default') {
  const state = await setup(harness, { profileKey, count, aspectRatio: '1:1' }, '海岸')
  const { sc, projectId, bindingId, canvasId } = state
  const model = 'vendor-' + profileKey + '-' + projectId
  harness.simulator.publish(sc.group.namespace, profileKey, {
    modelId: model,
    parameters: { prompt: { type: 'string', required: true } },
  })
  await putBudget(sc, model, FEE, 1000)
  await createRule(sc, 'model_invocation', 'media.generate', model, [{ unit: FEE, estimateAmount: 100 }])
  const path = imageWorkflowsPath(sc, projectId) + '/runs'
  const cookie = sc.group.account.cookie
  const post = (url: string, body: object) => harness.request(url, { cookie, method: 'POST', body })
  const run = (body: object = { item }) => post(path, { bindingId, idempotencyKey: 'qa-icw-single', ...body })
  const action = (run: RunView, verb: string) =>
    post(path + '/' + run.runId + '/items/' + run.items[0]!.itemId + '/' + verb, {})
  const canvas = async () => {
    const response = await harness.request(workbenchBase(sc) + '/canvases/' + canvasId, { cookie })
    assert.equal(response.status, 200)
    const { canvas } = response.body as {
      canvas: {
        version: number
        document: { nodes: { metadata: { imageWorkflowBinding: { bindingId: string } } }[] }
      }
    }
    assert.equal(canvas.version, 2)
    assert.equal(canvas.document.nodes[0]?.metadata.imageWorkflowBinding.bindingId, bindingId)
    return canvas
  }
  return { sc, projectId, run, action, canvas }
}

test('普通单次运行独立归档，重启后同键回读，既有画布绑定不被覆盖', async () => {
  const { sc, run, canvas } = await scenario()
  const before = await canvas()
  const start = submissions().length
  for (const body of [{ items: [] }, { item, items: [item, item] }, { items: [item] }])
    assert.equal((await run(body)).status, 400)
  assert.equal(submissions().length, start)
  const saved = runOf(await run(), 202)
  assert.equal(saved.status, 'succeeded')
  assert.equal(saved.items.length, 1)
  assert.equal(saved.items[0]?.prompt, '水彩风格的海岸')
  assert.equal(saved.items[0]?.result?.registered.length, 1)
  const billed = await summary(sc)
  assert.equal(billed.totals.settledAmount, 80)
  await harness.restart()
  assert.deepEqual(runOf(await run()), saved)
  assert.equal((await run({ item: { variables: { subject: '已修改' } } })).status, 409)
  assert.deepEqual(await canvas(), before)
  assert.equal(submissions().length, start + 1)
  assert.deepEqual((await summary(sc)).ledgerEntries, billed.ledgerEntries)
})

test('单张系列按草稿派发一次，忽略节点份数，重复受理只计一次费', async () => {
  const { sc, run } = await scenario(10)
  const start = submissions().length
  const request = { items: [{ ...item, seriesPrompt: '  独立海景  ' }] }
  const results = await Promise.all([run(request), run(request)])
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [200, 202],
  )
  const saved = runOf(await run(request))
  assert.equal(saved.status, 'succeeded')
  assert.equal(saved.items.length, 1)
  assert.equal(saved.items[0]?.prompt, '独立海景')
  assert.equal(submissions().length, start + 1)
  assert.equal((await summary(sc)).totals.settledAmount, 80)
})

test('单次普通任务按节点最多生成 10 张，每张单独归档', async () => {
  const { run, sc } = await scenario(10)
  const saved = runOf(await run(), 202)
  assert.equal(saved.status, 'succeeded')
  assert.equal(saved.items.length, 10)
  // 模拟器按模型、参数与图序号确定性生成相同版本；每份应有独立调用和归档回执。
  assert.ok(saved.items.every((i) => i.result?.registered.length === 1))
  assert.equal(new Set(saved.items.map((i) => i.invocation?.invocationId)).size, 10)
  assert.equal(new Set(saved.items.map((i) => i.result?.registered[0]?.version.versionId)).size, 1)
  assert.equal((await summary(sc)).totals.settledAmount, 800)
})

test('单张明确失败后只追加一次重试，保留原结果与用量', async () => {
  const { sc, run, action } = await scenario()
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  const failed = runOf(await run(), 202)
  assert.equal(failed.status, 'failed')
  const start = submissions().length
  const retried = runOf(await action(failed, 'retry'))
  assert.equal(retried.items.length, 2)
  assert.deepEqual(retried.items[0], failed.items[0])
  assert.equal(retried.items[1]?.status, 'succeeded')
  await harness.restart()
  assert.deepEqual(runOf(await action(failed, 'retry')).items, retried.items)
  assert.deepEqual(runOf(await run()).items, retried.items)
  assert.equal(submissions().length, start + 1)
  assert.equal((await summary(sc)).totals.settledAmount, 80)
})

test('单张异步取消后重启再取消与重放均不新发、不多扣', async () => {
  const { sc, run, action } = await scenario(1, 'image-async')
  const start = submissions().length
  const running = runOf(await run(), 202)
  assert.equal(running.status, 'running')
  const usageId = (await summary(sc)).reservations[0]!.usageId
  assert.ok(usageId)
  harness.simulator.setUsageOverride(usageId, { state: 'released' })
  const cancelled = runOf(await action(running, 'cancel'))
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.items[0]?.result, null)
  const view = await summary(sc)
  assert.equal(view.totals.reservedAmount, 0)
  await harness.restart()
  assert.deepEqual(runOf(await action(running, 'cancel')).items, cancelled.items)
  assert.deepEqual(runOf(await run()).items, cancelled.items)
  assert.deepEqual((await summary(sc)).ledgerEntries, view.ledgerEntries)
  assert.equal(submissions().length, start + 1)
})

test('单张取消但未确认费用时保留原预留，补到未收费回执后只释放一次', async () => {
  const { sc, projectId, run, action } = await scenario(1, 'image-async')
  const running = runOf(await run(), 202)
  const id = running.items[0]!.invocation!.invocationId
  const before = submissions().length
  const cancelled = runOf(await action(running, 'cancel'))
  assert.equal(cancelled.status, 'cancelled')
  const unknown = await summary(sc)
  assert.equal(unknown.totals.reservedAmount, 100)
  assert.equal(unknown.totals.settledAmount, 0)
  assert.equal(unknown.ledgerEntries.filter((e) => e.kind === 'review').length, 1)
  const usageId = unknown.reservations[0]!.usageId
  assert.ok(usageId)
  harness.simulator.setUsageOverride(usageId, { state: 'released' })
  await harness.restart()
  // 工作台级查询无权变动项目预留，只有原项目查单可核销。
  assert.equal((await harness.api(sc, `/invocations/${id}`)).status, 200)
  assert.equal((await summary(sc)).totals.reservedAmount, 100)
  for (let i = 0; i < 2; i += 1) {
    const receipt = await harness.request(
      `${workbenchBase(sc)}/projects/${projectId}/models/generate/${id}`,
      {
        method: 'GET',
        cookie: sc.group.account.cookie,
      },
    )
    assert.equal(receipt.status, 200)
    const checked = await summary(sc)
    assert.equal(checked.totals.reservedAmount, 0)
    assert.equal(checked.totals.settledAmount, 0)
    assert.equal(checked.ledgerEntries.filter((e) => e.kind === 'release').length, 1)
    assert.equal(checked.reservations[0]!.usageId, usageId)
  }
  assert.equal(submissions().length, before)
})
