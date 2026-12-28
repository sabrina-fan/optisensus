import { openingIdFor } from './support/permissions-http-flow.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { readApplied } from './support/ic-010-query-applied.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seedVisualProfile } from './support/ic-010-generation-profiles.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { modelSubmitBody } from './support/script-video-http-model-helpers.mts'
import { apiCall, revokeGrant, canvasBase, canvasDoc } from './support/canvas-assistant-http.mts'
import { startImageProposals } from './support/ic-010-image-proposals.mts'

const { fx, h, sc, ns, sim, profileKey, prompt, image, generated, imageArgs, proposal } =
  await startImageProposals()
type Batch = {
  result: {
    status: string
    count: number
    orders: { taskId: string; usageId: string; status: string }[]
    artifacts: { assetId: string; versionId: string }[]
  }
  change: { id: string }
}
const split = (confirmedCount: number, model = image) => ({
  ...model,
  generationMode: 'split',
  confirmedCount,
})
test('IC-010 15 张草稿只投影一个目标，原单超限和未确认笔数均拒绝', async () => {
  const start = generated().length
  const p = await proposal('generate_image', { ...imageArgs, count: 15 }, 'draft-15')
  assert.equal(p.result.status, 200, p.result.text)
  for (const invalid of [
    { ...image, generationMode: 'execute' },
    split(14),
    { ...image, generationMode: 'split' },
    { ...image, generationMode: 'draft', confirmedCount: 15 },
  ])
    assert.ok((await p.decide(invalid)).status >= 400)
  const res = await p.decide({ ...image, generationMode: 'draft' })
  assert.equal(res.status, 200, res.text)
  const { change, result } = res.body as Batch
  assert.equal(result.status, 'draft')
  assert.equal(result.count, 15)
  assert.equal((await p.apply(change.id)).status, 200)
  const doc = (await p.open()).document
  assert.equal(doc.nodes.length, 3)
  assert.equal(doc.nodes.at(-1)?.metadata.count, 15)
  assert.equal(doc.nodes.at(-1)?.metadata.status, 'idle')
  assert.equal((await p.undo(change.id)).status, 200)
  assert.equal(generated().length, start)
})
test('IC-010 15 张逐笔明确计费，双击及重放不重复，逐图回填、查单并整体撤销', async () => {
  const start = generated().length
  const p = await proposal(
    'generate_image',
    { ...imageArgs, count: 15, sourceNodeIds: ['text-1'] },
    'batch-15',
  )
  const before = await p.open()
  const [res, second] = await Promise.all([p.decide(split(15)), p.decide(split(15))])
  assert.equal(res.status, 200, res.text)
  assert.deepEqual(second.body, res.body)
  const { change, result } = res.body as Batch
  assert.equal(result.status, 'succeeded')
  assert.equal(result.artifacts.length, 15)
  assert.equal(new Set(result.orders.map((o) => o.taskId)).size, 15)
  assert.equal(new Set(result.orders.map((o) => o.usageId)).size, 15)
  assert.deepEqual((await p.decide(split(15))).body, res.body)
  assert.deepEqual(await p.open(), before)
  const posts = generated().slice(start).map(modelSubmitBody)
  assert.equal(posts.length, 15)
  assert.equal(new Set(posts.map((r) => r.idempotencyKey)).size, 15)
  for (const r of posts) {
    assert.equal((r.input as { generation: { count: number } }).generation.count, 1)
    assert.deepEqual(r.parameters, { prompt })
  }
  const applied = await p.apply(change.id)
  assert.equal(applied.status, 200, applied.text)
  const doc = (await p.open()).document
  assert.equal(doc.nodes.length, 17)
  for (const [i, node] of doc.nodes.slice(2).entries()) {
    assert.equal(node.metadata.generationInvocationId, result.orders[i]!.taskId)
    assert.equal(node.metadata.generationOutputIndex, i)
    assert.equal(node.metadata.generationUsageId, result.orders[i]!.usageId)
    assert.equal(doc.edges.find((e) => e.toNodeId === node.id)?.fromNodeId, 'text-1')
  }
  const last = doc.nodes.at(-1)!
  const { assetId, versionId } = result.artifacts.at(-1)!
  await readApplied(fx, p.id, last.id, {
    status: 'succeeded',
    taskId: result.orders.at(-1)!.taskId,
    assetReference: { assetId, versionId },
  })
  assert.equal((await p.undo(change.id)).status, 200)
  assert.deepEqual((await p.open()).document, before.document)
})

test('IC-010 逐张编辑每笔都按原顺序引用，来源节点不变', async () => {
  const source = await proposal('generate_image', imageArgs, 'two-originals')
  assert.ok((await source.decide(split(2))).status >= 400)
  const receipt = await source.decide({ ...image, generationMode: 'execute' })
  const { result, change } = receipt.body as Batch
  assert.equal((await source.apply(change.id)).status, 200)
  const { document, version } = await source.open()
  const allowed = document.nodes
    .slice(-2)
    .map((n) => n.id)
    .reverse()
  const start = generated().length
  const edit = await proposal('edit_image', { prompt, count: 3, sourceNodeIds: allowed }, 'three-edits', {
    id: source.id,
    version,
    allowed,
  })
  assert.ok((await edit.decide({ ...image, generationMode: 'execute' })).status >= 400)
  const res = await edit.decide(split(3))
  assert.equal(res.status, 200, res.text)
  const posts = generated().slice(start)
  assert.equal(posts.length, 3)
  for (const post of posts) {
    const refs = (
      modelSubmitBody(post).input as { generation: { references: { sample: { assetVersionId: string } }[] } }
    ).generation.references
    assert.deepEqual(
      refs.map((r) => r.sample.assetVersionId),
      result.artifacts.map((a) => a.versionId).reverse(),
    )
  }
  const id = (res.body as Batch).change.id
  assert.equal((await edit.apply(id)).status, 200)
  const updated = (await edit.open()).document
  assert.deepEqual(updated.nodes.slice(0, document.nodes.length), document.nodes)
  for (const node of updated.nodes.slice(-3))
    assert.deepEqual(
      updated.edges.filter((e) => e.toNodeId === node.id).map((e) => e.fromNodeId),
      allowed,
    )
  assert.equal((await edit.undo(id)).status, 200)
  assert.deepEqual((await edit.open()).document, document)
})

const asyncImage = seedVisualProfile(sim, ns, 'image', { suffix: '-async' })
test('IC-010 首笔丢响应，查原单成功才提交第二笔，取消后保留第一张，停止剩余', async () => {
  const start = generated().length
  const p = await proposal('generate_image', { ...imageArgs, count: 4 }, 'lost-order')
  const before = await p.open()
  const options = split(4, asyncImage)
  sim.loseNextResponseAfterCommit()
  const first = await p.decide(options)
  assert.equal(first.status, 202, first.text)
  assert.equal(generated().length, start + 1)
  assert.ok((await p.decide(split(4))).status >= 400)
  const second = await p.decide(options)
  assert.equal(second.status, 202, second.text)
  const { orders } = (second.body as Batch).result
  assert.deepEqual(
    orders.map((o) => o.status),
    ['succeeded', 'pending'],
  )
  assert.equal(orders[0]!.taskId, (first.body as Batch).result.orders[0]!.taskId)
  assert.equal(generated().length, start + 2)
  assert.deepEqual(await p.open(), before)
  const cancelled = await h.api(sc, '/invocations/' + orders[1]!.taskId + '/cancel', {
    method: 'POST',
    body: {},
  })
  assert.equal(cancelled.status, 202, cancelled.text)
  const final = await p.decide(options)
  assert.equal(final.status, 200, final.text)
  const { change, result } = final.body as Batch
  assert.equal(result.status, 'partial')
  assert.deepEqual(
    result.orders.map((o) => o.status),
    ['succeeded', 'cancelled'],
  )
  assert.equal(result.artifacts.length, 1)
  assert.deepEqual((await p.decide(options)).body, final.body)
  assert.equal(generated().length, start + 2)
  assert.equal((await p.apply(change.id)).status, 200)
  const node = (await p.open()).document.nodes.at(-1)!
  await readApplied(fx, p.id, node.id, {
    status: 'succeeded',
    taskId: orders[0]!.taskId,
    assetReference: node.metadata.assetReference,
  })
  assert.equal((await p.undo(change.id)).status, 200)
  assert.deepEqual((await p.open()).document, before.document)
})

test('IC-010 待核对期间撤权不再提交', async () => {
  const p = await proposal('generate_image', { ...imageArgs, count: 11 }, 'revoke-eleven')
  const start = generated().length
  assert.equal((await p.decide(split(11, asyncImage))).status, 202)
  const revoked = await revokeGrant(h, sc, p.id, p.grant.id, { body: { expectedRevision: p.grant.revision } })
  assert.equal(revoked.status, 200)
  assert.ok((await p.decide(split(11, asyncImage))).status >= 400)
  assert.equal(generated().length, start + 1)
})

test('IC-010 第二笔余额不足不继续，凭据只结算第一笔，重放不重复', async () => {
  const metered = await h.newScenario('ic')
  const { workspaceId, account, namespace } = metered.group
  const project = await h.createProject(metered, '逐张预算')
  seedLProfile(sim, namespace, { profileKey, modelId: 'assistant-chat-v1' })
  const limited = seedVisualProfile(sim, namespace, 'image', { suffix: '-budget' })
  const p = await proposal('generate_image', { ...imageArgs, count: 3 }, 'budget-three', undefined, {
    sc: metered,
    projectId: project.id,
  })
  const model = limited.expectedModel.modelId
  const unit = 'provider_fee_micros'
  await configureTestModelBudget(h.base, account, {
    entitlementId: openingIdFor(namespace),
    workspaceId,
    workbench: 'ic',
    model,
    operation: 'media.generate',
    terms: [{ unit, estimateAmount: 100 }],
  })
  const path = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/usage/'
  const budget = await h.request(path + 'budgets', {
    method: 'PUT',
    cookie: account.cookie,
    body: { entitlementId: openingIdFor(namespace), userId: account.userId, model, unit, limitAmount: 100 },
  })
  assert.equal(budget.status, 200, budget.text)
  const start = generated().length
  const res = await p.decide(split(3, limited))
  assert.equal(res.status, 200, res.text)
  const { result, change } = res.body as Batch
  assert.equal(result.status, 'partial', res.text)
  assert.deepEqual(
    result.orders.map((o) => o.status),
    ['succeeded', 'failed'],
  )
  assert.match(res.text, /BUDGET_EXCEEDED/u)
  assert.deepEqual((await p.decide(split(3, limited))).body, res.body)
  assert.equal(generated().length, start + 1)
  const summary = await h.request(path + 'summary', { cookie: account.cookie })
  const { reservations, ledgerEntries } = summary.body as {
    reservations: { usageId: string; taskId: string; status: string }[]
    ledgerEntries: { taskId: string; kind: string }[]
  }
  const invoices = reservations.filter((r) => r.usageId === result.orders[0]?.usageId)
  assert.equal(invoices.length, 1)
  assert.equal(invoices[0]?.status, 'settled')
  assert.equal(ledgerEntries.filter((r) => r.taskId === invoices[0]?.taskId && r.kind === 'settle').length, 1)
  assert.equal((await p.apply(change.id)).status, 200)
  assert.equal((await p.undo(change.id)).status, 200)
})

test('IC-010 受理不明且原单不可查，只按原键查询，禁止重新提交和改决定', async () => {
  const p = await proposal('generate_image', { ...imageArgs, count: 5 }, 'unknown-order')
  const start = generated().length
  sim.failNextSubmit(503, 'MODELS_NOT_CONFIGURED')
  for (let i = 0; i < 3; i++) {
    const response = await p.decide(split(5))
    assert.equal(response.status, 202, response.text)
    assert.equal((response.body as Batch).result.status, 'pending')
    assert.equal((response.body as Batch).change, undefined)
    assert.equal(generated().length, start + 1)
  }
  assert.ok((await p.decide({ ...image, generationMode: 'draft' })).status >= 400)
  assert.equal(generated().length, start + 1)
})
test('IC-010 待查首笔时画布改版不提交后续任务', async () => {
  const p = await proposal('generate_image', { ...imageArgs, count: 3 }, 'stale-three')
  const start = generated().length
  const options = split(3, asyncImage)
  assert.equal((await p.decide(options)).status, 202)
  const saved = await apiCall(h, sc, canvasBase(sc.group, p.id) + '/document', {
    method: 'PUT',
    body: { expectedVersion: 1, document: canvasDoc() },
  })
  assert.equal(saved.status, 200, saved.text)
  assert.equal((await p.decide(options)).status, 409)
  assert.equal(generated().length, start + 1)
})
