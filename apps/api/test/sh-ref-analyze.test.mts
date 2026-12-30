import type { SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { strict as assert } from 'node:assert'
import { test, after } from 'node:test'
import { randomUUID } from 'node:crypto'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  createReferenceScenario,
  referenceContext,
  frameSubmissions,
  probeSubmissions,
  addWorkspaceAccount,
} from './support/reference-http-flow.mts'
import {
  createWorkspace,
  grantEntitlement,
  revokeEntitlement,
  openingIdFor,
} from './support/permissions-http-flow.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'

const env = await startApiHttpTestEnvironment({
  batch: 'refanalysis',
  label: 'SH-REF-ANALYZE',
  media: true,
  models: true,
  readGrantTtlSeconds: 600,
})
after(() => env.stop())
const ctx = referenceContext(env)
const { group, project, asset, frame } = await createReferenceScenario(env, ctx, 'suggestions')
// 视觉取帧的 JPEG 有独立的最小字节限制，通用预览样例只有 96 字节。
env.simulator!.setFrameFixture(asset.version.versionId, {
  bytes: Buffer.concat([frame.bytes, Buffer.alloc(160, 3)]),
  width: 640,
  height: 360,
})
const { account, workspaceId, namespace, workbench } = group
const { cookie } = account
const root = '/v1/workbench/workspaces/' + workspaceId + '/workbenches/cy'
const simulator = env.modelsSimulator!
const profile = { profileKey: 'reference-writer', modelId: 'synthetic-reference-v1' }
seedLProfile(simulator, namespace, {
  ...profile,
  capabilities: ['text.generate', 'vision.analyze'],
  parameters: {},
})
await configureTestModelBudget(env.base, account, {
  workspaceId,
  workbench,
  entitlementId: openingIdFor(namespace),
  model: profile.modelId,
  operation: 'text.generate',
})
function post(suffix: string, body: unknown, as = cookie) {
  return ctx.client.request(root + '/asset-catalog' + suffix, { cookie: as, method: 'POST', body })
}
async function effects() {
  const response = await ctx.client.request(root + '/usage/summary', { cookie })
  assert.equal(response.status, 200, response.text)
  const summary = response.body as SummaryView
  assert.ok(Array.isArray(summary.reservations))
  return {
    frames: frameSubmissions(env),
    probes: probeSubmissions(env),
    tasks: env.simulator!.executions.size,
    models: simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
      .length,
    reservations: summary.reservations,
    ledger: summary.ledgerEntries,
  }
}
function order(version: string) {
  return {
    ...profile,
    configVersion: 1,
    version,
    projectId: project.id,
    goal: 'storyboard',
    content: '给海边小店拍一支春季短片',
    confirmFee: true,
    mode: 'submit',
    requestId: randomUUID(),
  }
}
async function saveVideo() {
  const response = await post('/entries', {
    requestId: randomUUID(),
    projectId: project.id,
    assetId: asset.asset.id,
    version: asset.version.versionId,
    title: '合成片',
    category: '短片',
  })
  assert.equal(response.status, 201, response.text)
  return (response.body as { entry: { id: string } }).entry.id
}
test('SH-REF-ANALYZE 普通个人视频不能冒充已授权的对标资料，拒绝后无取帧、模型或账务变化', async () => {
  const id = await saveVideo()
  const before = await effects()
  const response = await post('/' + id + '/analysis', order('ref_' + randomUUID()))
  assert.equal((response.body as { code: string }).code, 'CATALOG_FORBIDDEN', response.text)
  assert.equal(response.status, 403)
  assert.deepEqual(await effects(), before)
})

async function reference(extra: Record<string, unknown> = {}) {
  const response = await post('/references', {
    requestId: randomUUID(),
    referenceId: randomUUID(),
    title: '海边小店',
    summary: '合成的手写笔记',
    sourceLabel: '春日样片',
    collectedAt: '2026-03-09T12:00:00Z',
    usage: 'analysis',
    sourceUrl: 'https://example.invalid/never-read',
    ...extra,
  })
  assert.equal(response.status, 201, response.text)
  const { id, version } = (response.body as { reference: { id: string; version: string } }).reference
  return { path: '/' + id + '/analysis', order: order(version) }
}
test('链接、用途、版本、切号、跨域、费用和模型撤权均在取帧前拒绝', async () => {
  const link = await reference()
  const restricted = await reference({ text: '只供参考', usage: 'reference' })
  const media = await reference({ mediaEntryId: await saveVideo() })
  const other = await addWorkspaceAccount(ctx, group, 'other-analysis@example.test', 'member')
  const foreign = await createReferenceScenario(env, ctx, 'foreign')
  const before = await effects()
  const { path, order: input } = media
  for (const entry of [link, restricted]) assert.equal((await post(entry.path, entry.order)).status, 403)
  for (const change of [
    { version: 'ref_' + randomUUID() },
    { confirmFee: false },
    { configVersion: 2 },
    { mediaEntryId: 'cat_other' },
    { projectId: foreign.project.id },
  ]) {
    const response = await post(path, { ...input, ...change })
    assert.ok([400, 403, 404, 409].includes(response.status), response.text)
  }
  assert.equal((await post(path, input, other)).status, 403)
  simulator.setAuthorization(namespace, profile.profileKey, 'revoked', null)
  try {
    assert.equal((await post(path, input)).status, 403)
  } finally {
    simulator.setAuthorization(namespace, profile.profileKey, 'active', null)
  }
  assert.deepEqual(await effects(), before)
})
async function submit(path: string, body: unknown) {
  const response = await post(path, body)
  assert.equal(response.status, 200, response.text)
  return (
    response.body as {
      analysis: {
        invocationId: string
        state: string
        suggestion: string
        source: { version: string; sourceLabel: string; pendingVerification: boolean; mediaVersion?: string }
      }
    }
  ).analysis
}
test('正文主动提交，丢响应后查原单，并发和重开不会增加模型或账单', async () => {
  const { path, order: input } = await reference({ text: '海风吹起布帘，转场到橱窗。' })
  const lookup = { ...input, mode: 'lookup' }
  const before = await effects()
  assert.equal((await submit(path, lookup)).state, 'missing')
  assert.deepEqual(await effects(), before)
  simulator.loseNextResponseAfterCommit()
  const [first, second] = await Promise.all([submit(path, input), submit(path, input)])
  assert.equal(first.state, 'succeeded')
  assert.ok(first.suggestion)
  assert.equal(first.source.version, input.version)
  assert.equal(first.source.sourceLabel, '春日样片')
  assert.equal(first.source.pendingVerification, true)
  assert.deepEqual(second, first)
  const done = await effects()
  assert.equal(done.models, before.models + 1)
  assert.equal(done.reservations.length, before.reservations.length + 2)
  assert.deepEqual([...new Set(done.reservations.map((r) => r.usageId))], ['usage_' + first.invocationId])
  assert.equal(new Set(done.reservations.map((r) => r.taskId)).size, 1)
  assert.ok(done.reservations.every((r) => r.status === 'settled'))
  const reviews = done.ledger.filter((r) => r.kind === 'review')
  assert.equal(reviews.length, 2)
  assert.ok(reviews.every((r) => r.reservedDelta === 0 && r.settledDelta === 0))
  for (const kind of ['reserve', 'settle']) {
    assert.deepEqual(
      done.ledger
        .filter((r) => r.kind === kind)
        .map((r) => r.unit)
        .sort(),
      ['compute_ms', 'provider_fee_micros'],
      JSON.stringify(done.ledger),
    )
  }
  assert.deepEqual(await submit(path, lookup), first)
  assert.deepEqual(await submit(path, input), first)
  assert.equal((await submit(path, { ...lookup, content: '不同的稿件' })).state, 'missing')
  assert.deepEqual(await effects(), done)
  const message = lastInput()
  assert.match(message, /海风吹起布帘/)
  assert.ok(message.includes(input.content))
  assert.doesNotMatch(message, /never-read|合成的手写笔记/)
})
function lastInput() {
  return JSON.stringify(
    simulator.requests.findLast((r) => r.method === 'POST' && r.path === '/v1/models/invocations')?.body,
  )
}
test('合成参考片只采样一次，移除原件后提交和查单均拒绝', async () => {
  const mediaEntryId = await saveVideo()
  const { path, order: input } = await reference({ mediaEntryId })
  const before = await effects()
  const result = await submit(path, input)
  assert.equal(result.source.mediaVersion, asset.version.versionId)
  assert.equal(result.state, 'succeeded')
  assert.equal(lastInput().match(/image_asset/g)?.length, 4)
  assert.deepEqual(await submit(path, input), result)
  const after = await effects()
  assert.equal(after.models, before.models + 1)
  assert.equal(after.frames, before.frames + 4)
  const removal = await post('/' + mediaEntryId + '/remove', { requestId: randomUUID() })
  assert.equal(removal.status, 200, removal.text)
  const removed = await effects()
  for (const mode of ['lookup', 'submit']) assert.equal((await post(path, { ...input, mode })).status, 403)
  assert.deepEqual(await effects(), removed)
})

import { createNamedProject } from './support/projects-http-flow.mts'
test('公开摘要、收藏及本人其他命名空间不能继承原件分析权', async () => {
  const { path, order: input } = await reference({ text: '仅限本人分析', scope: 'summary' })
  const published = await post(path.replace('/analysis', '/publish'), {
    requestId: randomUUID(),
    title: '摘要',
    description: '仅限参考',
    version: input.version,
    download: false,
    declareRights: true,
  })
  assert.equal(published.status, 201, published.text)
  const publicId = (published.body as { entry: { id: string } }).entry.id
  const viewer = await createReferenceScenario(env, ctx, 'collector')
  const viewerBase = '/v1/workbench/workspaces/' + viewer.group.workspaceId + '/workbenches/cy'
  const asViewer = (path: string, body: unknown) =>
    ctx.client.request(viewerBase + '/asset-catalog/' + path, {
      cookie: viewer.group.account.cookie,
      method: 'POST',
      body,
    })
  const collected = await asViewer(publicId + '/collect', { requestId: randomUUID() })
  assert.equal(collected.status, 201, collected.text)
  const favorite = (collected.body as { entry: { id: string } }).entry.id
  const other = await createWorkspace(ctx, '第二个项目空间', account.email)
  const opening = await grantEntitlement(ctx, cookie, other, 'ic')
  const target = await createNamedProject(
    ctx,
    { account, workspaceId: other, namespace: opening, workbench: 'ic' },
    '跨台目标',
  )
  const before = await effects()
  for (const id of [publicId, favorite]) {
    const denied = await asViewer(id + '/analysis', { ...input, projectId: viewer.project.id })
    assert.equal(denied.status, 403, denied.text)
  }
  const cross = await ctx.client.request(
    '/v1/workbench/workspaces/' + other + '/workbenches/ic/asset-catalog' + path,
    { cookie, method: 'POST', body: { ...input, projectId: target.id } },
  )
  assert.equal(cross.status, 403, cross.text)
  assert.deepEqual(await effects(), before)
})
test('工作台撤权后不能凭已有单号查结果或补交', async () => {
  const { path, order: input } = await reference({ text: '合成的原始文案' })
  const result = await submit(path, input)
  assert.equal(result.state, 'succeeded')
  const before = await effects()
  await revokeEntitlement(ctx, cookie, workspaceId, 'cy')
  for (const mode of ['lookup', 'submit']) {
    const response = await post(path, { ...input, mode })
    assert.equal(response.status, 403, response.text)
    assert.doesNotMatch(response.text, /synthetic-reference/)
  }
  assert.equal(
    simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations').length,
    before.models,
  )
  assert.equal(frameSubmissions(env), before.frames)
})
