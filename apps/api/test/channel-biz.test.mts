import { checkImageReceipt } from './support/image-meter-receipt.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import { VIDEO_GENERATION } from './ic-008-video-fixture.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  startGenerationFixture,
  generationBody,
  postGeneration,
  generationReference,
  GEN_IMAGE_OWNER,
  GEN_IMAGE_OWNER_VERSION,
  GEN_IMAGE_SECOND,
  GEN_IMAGE_SECOND_VERSION,
  GEN_VIDEO,
  GEN_VIDEO_VERSION,
  GEN_AUDIO,
  GEN_AUDIO_VERSION,
} from './support/mp-005-generation-flow.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import { videoPrice } from './support/ic-video-price.mts'
import { usagePath } from './support/budgeted-call-http-fixtures.mts'

type Fixture = Awaited<ReturnType<typeof setup>>
async function setup(f: Awaited<ReturnType<typeof startGenerationFixture>>) {
  const { harness, sc, projectA } = f
  harness.setEnv({ OPTISENSUS_MODEL_METER_ONLY: 'true', OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' })
  await harness.restart()
  const cookie = sc.group.account.cookie
  const body = generationBody('channel-video-1', {
    expectedModel: { modelId: 'vendor-l-video-v1', configVersion: 1 },
    profileKey: 'video-default',
    kind: 'video',
    aspectRatio: '16:9',
    references: [
      generationReference('first_frame', GEN_IMAGE_OWNER, GEN_IMAGE_OWNER_VERSION),
      generationReference('last_frame', GEN_IMAGE_SECOND, GEN_IMAGE_SECOND_VERSION),
      generationReference('video_reference', GEN_VIDEO, GEN_VIDEO_VERSION),
      generationReference('audio_reference', GEN_AUDIO, GEN_AUDIO_VERSION),
    ],
    count: 2,
  })
  const quote = () =>
    harness.request(projectModelsPath(sc, projectA.id, '/generate/video/quote'), {
      method: 'POST',
      cookie,
      body,
    })
  const summary = async () => {
    const res = await harness.request(usagePath(sc, '/summary'), { cookie })
    assert.equal(res.status, 200, res.text)
    return res.body as { accounts: unknown[]; reservations: unknown[]; ledgerEntries: unknown[] }
  }
  videoPrice(harness.simulator, 'video-default')
  seedLProfile(f.harness.simulator, f.ns, {
    profileKey: 'video-default',
    purpose: 'media.generate',
    modelId: 'vendor-l-video-v1',
    generation: VIDEO_GENERATION,
    capabilities: [
      'generation.video',
      'generation.max_count.' + VIDEO_GENERATION.maxCount,
      'generation.max_references.' + VIDEO_GENERATION.maxReferences,
      ...VIDEO_GENERATION.referenceRoles.map((role) => 'generation.role.' + role),
    ],
    parameters: { aspectRatio: { type: 'enum', enum: VIDEO_GENERATION.aspectRatios } },
  })
  return { f, harness, sc, projectA, cookie, body, quote, summary }
}
test('QA-CHANNEL 未配置账户和价格时仍确认视频并只派发一次', async (t) => {
  const f = await startGenerationFixture()
  t.after(() => f.close())
  const ctx = await setup(f)
  await t.test('视频核价和原单查回', () => video(ctx))
  await t.test('图片无报价保留用量和待核', () => image(ctx))
  await t.test('视频已有一微元限额，签发后按一百微元真实回执登记，额度不变', () => overdraft(ctx))
  await t.test('图片旧低限不阻断，实扣与真零可区分，同键异参不重投', () => charge(ctx))
  await t.test('工作流已有受理后重放只查询原键，不再次发送模型提交', () => workflow(ctx))
})
async function video(ctx: Fixture) {
  const { harness, body, quote, summary, projectA, f } = ctx
  const res = await quote()
  assert.equal(res.status, 200, res.text)
  assert.partialDeepStrictEqual(res.body, {
    quote: { available: null, source: 'unknown', estimate: null, priceVersion: 'unknown-1' },
  })
  assert.equal((await summary()).accounts.length, 0)
  const { confirmation } = (res.body as { quote: { confirmation: string } }).quote
  const submit = () => postGeneration(f, projectA.id, { ...body, confirmation })
  assert.equal((await postGeneration(f, projectA.id, body)).status, 409)
  videoPrice(harness.simulator, 'video-default', true)
  assert.equal((await submit()).status, 409)
  assert.equal((await summary()).ledgerEntries.length, 0)
  videoPrice(harness.simulator, 'video-default')
  const first = await submit()
  assert.equal(first.status, 202, first.text)
  const again = await submit()
  assert.equal(again.status, 200, again.text)
  assert.partialDeepStrictEqual(again.body, {
    replayed: true,
    fee: { net: null, review: 'cost_pending', priceVersion: 'unknown-1' },
  })
  assert.equal(
    harness.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
      .length,
    1,
  )
  assert.equal((await summary()).ledgerEntries.length, 1)
}
async function image(ctx: Fixture) {
  const { harness, f, projectA, summary } = ctx
  videoPrice(harness.simulator, 'image-default')
  const image = generationBody('channel-image-1', {
    count: 1,
    aspectRatio: '16:9',
    expectedModel: { modelId: 'vendor-l-image-v1', configVersion: 1 },
  })
  const res = await postGeneration(f, projectA.id, image)
  assert.equal(res.status, 202, res.text)
  const { invocation } = res.body as { invocation: { usageId: string } }
  assert.ok(invocation.usageId)
  assert.partialDeepStrictEqual((await summary()).reservations, [
    {
      usageId: invocation.usageId,
      modelPriceVersion: 'unknown-1',
      modelReceipt: { usage: { totalTokens: 70 }, provider: 'http' },
      cost: { state: 'pending', netCny: null },
      reviewReason: 'model_cost_unconfirmed',
      meterOnly: true,
      estimatedAmountCny: null,
    },
  ])
}
async function overdraft(ctx: Fixture) {
  const { harness, body, quote, summary, projectA, f } = ctx
  await lowLimit(ctx, 'vendor-l-video-v1')
  videoPrice(harness.simulator, 'video-default', true)
  body.idempotencyKey = 'channel-video-low'
  const res = await quote()
  assert.partialDeepStrictEqual(res.body, { quote: { available: 1, estimate: 100 } })
  const { confirmation } = (res.body as { quote: { confirmation: string } }).quote
  const result = await postGeneration(f, projectA.id, { ...body, confirmation })
  assert.equal(result.status, 202, result.text)
  assert.partialDeepStrictEqual(result.body, { fee: { net: 100, overBudget: true } })
  body.idempotencyKey = 'channel-video-over'
  assert.partialDeepStrictEqual((await quote()).body, { quote: { available: -99 } })
  assert.partialDeepStrictEqual((await summary()).accounts, [
    { model: 'vendor-l-video-v1', reservedAmount: 0, limitAmount: 1, settledAmount: 100 },
  ])
}
async function charge(ctx: Fixture) {
  const { harness, f, projectA, summary } = ctx
  await lowLimit(ctx, 'vendor-l-image-v1')
  for (const amount of ['0.000100', '0.000000']) {
    const cny = { currency: 'CNY' as const, amount }
    harness.simulator.setModelCost({
      profileKey: 'image-default',
      priceVersion: 'image-' + amount,
      estimatedCny: cny,
      calculatedCny: cny,
      chargedCny: cny,
    })
    const image = generationBody('channel-image-' + amount, {
      count: 1,
      aspectRatio: '16:9',
      expectedModel: { modelId: 'vendor-l-image-v1', configVersion: 1 },
    })
    const send = (request: unknown) => postGeneration(f, projectA.id, request)
    const before = harness.simulator.operations.length
    const res = await send(image)
    assert.equal(res.status, 202, res.text)
    const { invocation } = res.body as { invocation: { usageId: string } }
    assert.equal((await send(image)).status, 200)
    assert.equal((await send({ ...image, aspectRatio: '9:16' })).status, 409)
    assert.equal(harness.simulator.operations.length, before + 1)
    const view = await summary()
    assert.partialDeepStrictEqual(view.accounts, [
      { model: 'vendor-l-image-v1', limitAmount: 1, reservedAmount: 0, settledAmount: 0 },
    ])
    assert.partialDeepStrictEqual(view.reservations, [
      {
        usageId: invocation.usageId,
        status: 'settled',
        meterOnly: true,
        settledAmount: 0,
        settledAmountCny: { currency: 'CNY', amount: '0.000000' },
        cost: { chargedCny: cny, netCny: cny, state: 'confirmed' },
      },
    ])
  }
}
async function workflow(ctx: Fixture) {
  const { harness, f, projectA } = ctx
  videoPrice(harness.simulator, 'workflow-default')
  const request = generationBody('channel-workflow', {
    profileKey: 'workflow-default',
    kind: 'workflow',
    references: [generationReference('reference', GEN_IMAGE_OWNER, GEN_IMAGE_OWNER_VERSION)],
    aspectRatio: '16:9',
    workflow: { key: 'upscale', version: 'v2' },
  })
  const posts = () =>
    harness.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
      .length
  const before = posts()
  const result = await postGeneration(f, projectA.id, request)
  assert.equal(result.status, 202, result.text)
  const found = await postGeneration(f, projectA.id, request)
  assert.equal(found.status, 200, found.text)
  assert.partialDeepStrictEqual(found.body, {
    replayed: true,
    invocation: {
      invocationId: (result.body as { invocation: { invocationId: string } }).invocation.invocationId,
    },
  })
  assert.equal(posts() - before, 1)
}
async function lowLimit({ harness, sc, cookie, f }: Fixture, model: string) {
  const r = await harness.request(usagePath(sc, '/budgets'), {
    method: 'PUT',
    cookie,
    body: {
      model,
      userId: sc.group.account.userId,
      entitlementId: openingIdFor(f.ns),
      unit: 'provider_fee_micros',
      limitAmountCny: { currency: 'CNY', amount: '0.000001' },
    },
  })
  assert.equal(r.status, 200, r.text)
}

for (const state of ['settled', 'unknown'] as const)
  test('QA-CHANNEL 图片原单计量补算、退款及冲突 ' + state, async (t) => {
    const f = await startGenerationFixture()
    t.after(() => f.close())
    const ctx = await setup(f)
    await lowLimit(ctx, 'vendor-l-image-v1')
    await checkImageReceipt(t, f, ctx.summary, state)
  })
