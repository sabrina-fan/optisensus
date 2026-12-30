import { expectHistory, verifyReplayVisibility } from './generation-receipt.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { after, before, test } from 'node:test'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import * as flow from './support/mp-005-generation-flow.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import { seedLProfiles } from './support/mp-005-l-fixtures.mts'
import { assertApiError } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture
before(async () => {
  fx = await flow.startGenerationFixture()
})
after(async () => fx?.close())

const pin = { modelId: 'vendor-l-image-v1', configVersion: 1 }

function image(key: string) {
  return flow.generationBody(key, { count: 1, expectedModel: pin, aspectRatio: '16:9' })
}

function recover(body: unknown, project = fx.projectA.id, sc = fx.sc, cookie = sc.group.account.cookie) {
  return fx.harness.request(projectModelsPath(sc, project, '/generate/recover'), {
    method: 'POST',
    cookie,
    body,
  })
}

async function noBudget() {
  const result = await fx.harness.request(usagePath(fx.sc, '/summary'), {
    cookie: fx.sc.group.account.cookie,
  })
  assert.equal(result.status, 200)
  const view = result.body as SummaryView
  assert.equal(view.counts.accounts, 0)
  assert.equal(view.counts.reservations, 0)
  assert.equal(view.ledgerEntries.length, 0)
}

test('IC-007 显式无预算时丢回执，重启按原键只查原图，重复查单和提交均不新增用量或资产', async () => {
  const body = {
    ...image('ic-seven-lost'),
    references: [
      flow.generationReference('reference', flow.GEN_IMAGE_EXTERNAL, flow.GEN_IMAGE_EXTERNAL_VERSION),
      flow.generationReference('mask', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
    ],
  }
  const sim = fx.harness.simulator
  const before = sim.operations.length
  const first = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, body), 202)
  assert.equal(first.registered.length, 1)
  const recorded = await expectHistory(fx, 'image', first)
  await noBudget()
  await fx.harness.restart()
  const from = sim.requests.length
  for (let i = 0; i < 2; i++) {
    const found = flow.generationResponseOf(await recover(body), 200)
    assert.equal(found.replayed, true)
    assert.equal(found.invocation.invocationId, first.invocation.invocationId)
    assert.equal(found.invocation.usageId, first.invocation.usageId)
    assert.deepEqual(found.registered, first.registered)
  }
  assert.equal(
    sim.requests.slice(from).filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations').length,
    0,
  )
  const replay = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, body), 200)
  assert.deepEqual(replay.registered, first.registered)
  assert.deepEqual(await expectHistory(fx, 'image', replay), recorded)
  await verifyReplayVisibility(fx, first.invocation.invocationId, () => recover(body))
  assert.equal(replay.invocation.invocationId, first.invocation.invocationId)
  assert.equal(sim.operations.length, before + 1)
  await noBudget()
})

test('IC-007 未绑定、异文、跨项目、同空间他人与另一 IC 空间均不能按键探查', async () => {
  const { harness, sc, projectA, projectB } = fx
  const member = await harness.addMember(sc)
  const viewer = await harness.addViewer(sc)
  const other = await harness.newScenario('ic')
  seedLProfiles(harness.simulator, other.group.namespace)
  const elsewhere = await harness.createProject(other, '隔离项目')
  const body = image('ic-seven-private')
  flow.generationResponseOf(await flow.postGeneration(fx, projectA.id, body), 202)
  const mark = harness.simulator.requests.length
  for (const response of [
    await recover(image('never-submitted')),
    await recover({ ...body, aspectRatio: '1:1' }),
    await recover({ ...body, parameters: { prompt: '合成异文' } }),
    await recover({ ...body, profileKey: 'image-async' }),
    await recover({ ...body, expectedModel: { ...pin, modelId: 'vendor-l-image-async-v1' } }),
    await recover({
      ...body,
      references: [flow.generationReference('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
    }),
    await recover({ ...body, expectedModel: { ...pin, configVersion: 2 } }),
    await recover(body, projectB.id),
    await recover(body, projectA.id, sc, member.cookie),
    await recover(body, elsewhere.id, other),
  ]) {
    assertApiError(response, 404, 'MODEL_INVOCATION_NOT_FOUND', '未找到匹配的原单，未提交生成')
  }
  assert.equal((await recover(body, projectA.id, sc, viewer.cookie)).status, 403)
  assert.equal(harness.simulator.requests.length, mark)
})

test('IC-007 无预算原单在档案撤权后拒绝恢复，不查询订单也不重发', async () => {
  const body = image('ic-seven-revoked')
  const { harness, projectA, ns } = fx
  flow.generationResponseOf(await flow.postGeneration(fx, projectA.id, body), 202)
  const sim = harness.simulator
  sim.setAuthorization(ns, 'image-default', 'revoked', null)
  const mark = sim.requests.length
  try {
    const result = await recover(body)
    assert.equal(
      sim.requests.slice(mark).some((r) => r.path.startsWith('/v1/models/invocations')),
      false,
    )
    assert.equal(result.status, 403)
  } finally {
    sim.setAuthorization(ns, 'image-default', 'active', null)
  }
})

test('IC-007 无预算异步图像尚无产物，重启后按键找回同一待处理单', async () => {
  const body = flow.generationBody('ic-seven-pending', {
    count: 1,
    profileKey: 'image-async',
    expectedModel: { modelId: 'vendor-l-image-async-v1', configVersion: 1 },
  })
  const sim = fx.harness.simulator
  const first = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, body), 202)
  assert.equal(first.invocation.status, 'pending')
  assert.deepEqual(first.registered, [])
  await expectHistory(fx, 'image', first)
  await fx.harness.restart()
  const mark = sim.requests.length
  const found = flow.generationResponseOf(await recover(body), 200)
  assert.equal(found.invocation.invocationId, first.invocation.invocationId)
  assert.equal(found.invocation.status, 'pending')
  assert.deepEqual(found.registered, [])
  await expectHistory(fx, 'image', found)
  assert.equal(
    sim.requests.slice(mark).some((r) => r.method === 'POST'),
    false,
  )
  await noBudget()
})

test('IC-007 已绑定原键禁止换项目、换用户、去掉锁或变更输入重新提交', async () => {
  const { harness, sc, projectA, projectB } = fx
  const member = await harness.addMember(sc)
  const body = image('ic-seven-exclusive')
  flow.generationResponseOf(await flow.postGeneration(fx, projectA.id, body), 202)
  const mark = harness.simulator.requests.length
  for (const response of [
    await flow.postGeneration(fx, projectB.id, body),
    await flow.postGeneration(fx, projectA.id, body, { cookie: member.cookie }),
    await flow.postGeneration(fx, projectA.id, { ...body, expectedModel: undefined }),
    await flow.postGeneration(fx, projectA.id, { ...body, aspectRatio: '1:1' }),
  ])
    assert.equal(response.status, 409)
  assert.equal(
    harness.simulator.requests.slice(mark).some((r) => r.path.startsWith('/v1/models/invocations')),
    false,
  )
})

test('IC-007 无归属历史键不能通过新提交认领，重复恢复也不能取得回执', async () => {
  const body = image('ic-seven-legacy')
  const legacy = { ...body, expectedModel: undefined }
  flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, legacy), 202)
  const before = fx.harness.simulator.operations.length
  for (let i = 0; i < 2; i++) {
    assert.equal((await recover(body)).status, 404)
    assert.equal((await flow.postGeneration(fx, fx.projectB.id, body)).status, 409)
    assert.equal((await recover(body, fx.projectB.id)).status, 404)
  }
  assert.equal(fx.harness.simulator.operations.length, before)
})

test('IC-007 平台受理响应丢失时原键不改写，只送一次，恢复后调用号不变', async () => {
  const key = 'ic-seven-wire'
  const body = image(key)
  const sim = fx.harness.simulator
  const mark = sim.requests.length
  sim.loseNextResponseAfterCommit()
  const first = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, body), 200)
  assert.equal(first.replayed, true)
  const again = flow.generationResponseOf(await recover(body), 200)
  assert.equal(again.invocation.invocationId, first.invocation.invocationId)
  const requests = sim.requests.slice(mark)
  const posts = requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
  assert.equal(posts.length, 1)
  assert.ok(posts[0])
  assert.equal((posts[0].body as { idempotencyKey: string }).idempotencyKey, key)
})

test('IC-007 并发跨项目同键只有一方生成，另一方不能恢复', async () => {
  const body = image('ic-seven-race')
  const projects = [fx.projectA.id, fx.projectB.id]
  const mark = fx.harness.simulator.operations.length
  const results = await Promise.all(projects.map((id) => flow.postGeneration(fx, id, body)))
  assert.deepEqual(
    results.map((r) => r.status).sort((a, b) => a - b),
    [202, 409],
  )
  for (const [i, id] of projects.entries()) {
    assert.equal((await recover(body, id)).status, results[i]?.status === 202 ? 200 : 404)
  }
  assert.equal(fx.harness.simulator.operations.length, mark + 1)
})

test('IC-007 首次送单前查重中断，重启后同一用户同一内容才能继续且只发一次', async () => {
  const { harness, projectA, projectB } = fx
  const sim = harness.simulator
  const body = image('ic-seven-initial-lookup')
  const submit = () => flow.postGeneration(fx, projectA.id, body)
  const before = sim.operations.length
  sim.failNextLookup(503, 'SYNTHETIC_UNAVAILABLE')
  assert.equal((await submit()).status, 503)
  assert.equal(sim.operations.length, before)
  await harness.restart()
  assert.equal((await recover(body)).status, 404)
  assert.equal((await flow.postGeneration(fx, projectB.id, body)).status, 409)
  assert.equal((await flow.postGeneration(fx, projectA.id, { ...body, aspectRatio: '1:1' })).status, 409)
  const result = await Promise.all([submit(), submit()])
  assert.equal(result.filter((r) => r.status === 202).length, 1)
  assert.equal(sim.operations.length, before + 1)
  const accepted = result.find((r) => r.status === 202)
  assert.ok(accepted)
  const original = flow.generationResponseOf(accepted, 202)
  const restored = flow.generationResponseOf(await recover(body), 200)
  assert.equal(restored.invocation.invocationId, original.invocation.invocationId)
  assert.equal(sim.operations.length, before + 1)
  await noBudget()
})

test('IC-007 送单响应不明且网关查无，重启后只查不补发', async () => {
  const sim = fx.harness.simulator
  const body = image('ic-seven-unknown')
  sim.failNextSubmit(503, 'SYNTHETIC_UNAVAILABLE')
  const mark = sim.requests.length
  const before = sim.operations.length
  const submit = () => flow.postGeneration(fx, fx.projectA.id, body)
  assert.equal((await submit()).status, 503)
  assert.equal(sim.operations.length, before + 1)
  assert.equal(sim.operations[before]?.outcome, 'failed')
  assert.equal(sim.operations[before]?.providerRequestId, null)
  const afterFailure = sim.operations.length
  await fx.harness.restart()
  assert.equal((await recover(body)).status, 404)
  assert.equal((await submit()).status, 404)
  const posts = sim.requests
    .slice(mark)
    .filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
  assert.equal(posts.length, 1)
  assert.equal(sim.operations.length, afterFailure)
})

async function configureBudget({ harness, sc }: flow.GenerationFixture) {
  await configureTestModelBudget(harness.base, sc.group.account, {
    entitlementId: openingIdFor(sc.group.namespace),
    workspaceId: sc.group.workspaceId,
    workbench: 'ic',
    model: pin.modelId,
    operation: 'media.generate',
    terms: [{ unit: 'total_tokens', estimateAmount: 100 }],
  })
}

test('IC-007 计量与既有预留按原键恢复并结算一次，新增预算不会给旧免计量单补扣', async () => {
  const { harness, sc, projectA } = fx
  const free = image('ic-seven-before-budget')
  flow.generationResponseOf(await flow.postGeneration(fx, projectA.id, free), 202)
  await configureBudget(fx)
  const mark = harness.simulator.operations.length
  flow.generationResponseOf(await recover(free), 200)
  flow.generationResponseOf(await flow.postGeneration(fx, projectA.id, free), 200)
  for (const legacy of [true, false]) {
    const body = image('ic-seven-funded-' + String(legacy))
    const first = flow.generationResponseOf(
      await flow.postGeneration(fx, projectA.id, legacy ? { ...body, expectedModel: undefined } : body),
      202,
    )
    const original = flow.generationResponseOf(await recover(body), 200)
    assert.equal(original.invocation.invocationId, first.invocation.invocationId)
    const replay = flow.generationResponseOf(await flow.postGeneration(fx, projectA.id, body), 200)
    assert.equal(replay.invocation.usageId, first.invocation.usageId)
    assert.equal((await recover(body, fx.projectB.id)).status, 404)
  }
  const result = await harness.request(usagePath(sc, '/summary'), { cookie: sc.group.account.cookie })
  assert.equal(result.status, 200)
  const view = result.body as SummaryView
  assert.equal(view.counts.reservations, 2)
  assert.deepEqual(
    view.reservations.map((r) => r.status),
    ['settled', 'settled'],
  )
  assert.equal(view.totals.settledAmount, 140)
  assert.equal(harness.simulator.operations.length, mark + 2)
})

test('IC-007 已计量时，提交前查重失败后仍能用同一份预留完成一次生图', async (t) => {
  const current = await flow.startGenerationFixture()
  t.after(() => current.close())
  await configureBudget(current)
  const { harness, sc, projectA } = current
  const sim = harness.simulator
  const body = image('ic-seven-funded-preflight')
  const submit = () => flow.postGeneration(current, projectA.id, body)
  const before = sim.operations.length
  sim.failNextLookup(503, 'SYNTHETIC_UNAVAILABLE')
  assert.equal((await submit()).status, 503)
  assert.equal(sim.operations.length, before)
  await harness.restart()
  const first = flow.generationResponseOf(await submit(), 202)
  const replay = flow.generationResponseOf(await submit(), 200)
  assert.equal(replay.invocation.invocationId, first.invocation.invocationId)
  assert.equal(sim.operations.length, before + 1)
  const result = await harness.request(usagePath(sc, '/summary'), { cookie: sc.group.account.cookie })
  assert.equal(result.status, 200)
  const view = result.body as SummaryView
  assert.equal(view.counts.reservations, 1)
  assert.equal(view.totals.settledAmount, 70)
  assert.equal(view.totals.reservedAmount, 0)
})
