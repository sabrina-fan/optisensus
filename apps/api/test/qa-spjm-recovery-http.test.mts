import assert from 'node:assert/strict'
import { once } from 'node:events'
import { analysis, transcription, calls, intercept, recoveryProxy } from './support/qa-spjm-proxy.mts'
import { after, before, test, type TestContext } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import * as permissions from './support/permissions-http-flow.mts'
import { publishPaceLanguage } from './support/jm-005-http-pace-scenarios.mts'
import { taskOf } from './support/jm-http-flow.mts'
import {
  segmentationBase,
  applyReadyLibrary,
  createSegTask,
  legacyLongBody,
  calibrateTask,
  calibrateOf,
} from './support/jm-005-http-flow.mts'
import type { SummaryView } from './support/budgeted-call-http-fixtures.mts'
import {
  type SegmentBase,
  LINE,
  REVIEW_BODY,
  setupSegmentBase,
  uploadSegment,
  reviewSegment,
  setReviewScenarios,
  wavBytes,
  resetReviewScenarios,
} from './support/jm-013-segment-review-fixtures.mts'
import { reviewedOf } from './support/jm-013-segment-review-core.mts'

let env: ApiHttpTestEnvironment
const proxy = recoveryProxy(() => env)
const extraEnv: Record<string, string> = { OPTISENSUS_JM_PACE_WAIT_MS: '100' }
before(async () => {
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const address = proxy.address()
  assert.ok(address && typeof address === 'object')
  extraEnv.TC_PLATFORM_BASE_URL = 'http://127.0.0.1:' + address.port
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: 'JM 语音原单', models: true, extraEnv })
})
after(async () => {
  proxy.closeAllConnections()
  await proxy[Symbol.asyncDispose]()
  await env?.stop()
})
function context(): permissions.PermissionContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

type Base = Pick<SegmentBase, 'group' | 'ctx'>
function usage(base: Base, suffix: string, method = 'GET', body?: unknown) {
  return base.ctx.client.request(
    '/v1/workbench/workspaces/' + base.group.workspaceId + '/workbenches/jm/usage/' + suffix,
    { cookie: base.group.account.cookie, method, body },
  )
}
function budgetTarget({ group }: Base) {
  return { entitlementId: permissions.openingIdFor(group.namespace), userId: group.account.userId }
}
async function budget(base: Base, operation = 'speech.analyze') {
  const model = operation === 'speech.analyze' ? 'synthetic-speech-analysis-v1' : 'synthetic-speech-v1'
  const unit = 'provider_fee_micros'
  const target = budgetTarget(base)
  const put = await usage(base, 'budgets', 'PUT', { ...target, model, unit, limitAmount: 10000 })
  assert.equal(put.status, 200, put.text)
  const rule = await usage(base, 'pricing-rules', 'POST', {
    entitlementId: target.entitlementId,
    taskKind: 'speech',
    operation,
    model,
    terms: [{ unit, estimateAmount: 600, multiplierNumerator: 1, multiplierDenominator: 1 }],
  })
  assert.equal(rule.status, 201, rule.text)
}
async function summary(base: Base) {
  const result = await usage(base, 'summary')
  assert.equal(result.status, 200, result.text)
  return result.body as SummaryView
}

async function paceFixture(slug: string, seed: number) {
  const sim = env.modelsSimulator!
  const base = await segmentationBase(context(), sim, slug)
  await budget(base)
  const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
  const { version } = await applyReadyLibrary(base, id, seed)
  return { base, sim, measure: () => calibrateTask(base, id, { expectedVersion: version }) }
}

async function reviewFixture(t: TestContext, label: string) {
  const sim = env.modelsSimulator!
  const base = await setupSegmentBase(context(), env.platform, sim, label, { segments: [{ text: LINE }] })
  await budget(base, 'speech.transcribe')
  await budget(base)
  await uploadSegment(base, 0, wavBytes(180, 2.4))
  setReviewScenarios(sim, LINE)
  t.after(() => resetReviewScenarios(sim))
  return { base, sim }
}

function assertSinglePair(start: number) {
  assert.deepEqual(
    calls.slice(start).filter((c) => c === 'POST ' + analysis || c === 'POST ' + transcription),
    ['POST ' + transcription, 'POST ' + analysis],
  )
}

test('JM-005 丢分析回执后撤权重启，按原键找回一次并结算', async () => {
  const { base, sim, measure } = await paceFixture('lost', 92)
  const start = calls.length
  intercept.drop = analysis
  assert.equal((await measure()).status, 502)
  assert.equal(intercept.drop, '')
  const pending = (await summary(base)).reservations[0]
  assert.equal(pending?.status, 'reserved')
  sim.setAuthorization(base.group.namespace, 'analysis-default', 'revoked', null)
  await env.restart()
  base.ctx = context()
  const recovered = calibrateOf(await measure())
  assert.equal(recovered.task.speed, 4.55)
  assert.equal(calls.slice(start).filter((c) => c === 'POST ' + analysis).length, 1)
  assert.ok(calls.includes('POST ' + analysis + '/lookup'))
  const result = await summary(base)
  assert.deepEqual(
    result.reservations.map((r) => r.id),
    [pending.id],
  )
  assert.equal(result.reservations[0]?.usageId, 'usage_' + recovered.measurement.analysisId)
  assert.equal(result.totals.settledAmount, 500)
})

test('JM-005 旧模型已预留且受理丢号，发布新版后仍只查回原单', async () => {
  const { base, sim, measure } = await paceFixture('republished', 96)
  const start = calls.length
  intercept.drop = analysis
  assert.equal((await measure()).status, 502)
  const original = (await summary(base)).reservations[0]
  assert.equal(original?.status, 'reserved')
  sim.publish(base.group.namespace, 'analysis-default', { modelId: 'synthetic-speech-analysis-v1' })
  const result = await measure()
  assert.equal(result.status, 200)
  const recovered = calibrateOf(result)
  const after = await summary(base)
  assert.equal(calls.slice(start).filter((c) => c === 'POST ' + analysis).length, 1)
  assert.equal(calls.slice(start).filter((c) => c.endsWith('read-grants')).length, 1)
  assert.deepEqual(
    after.reservations.map((r) => r.id),
    [original.id],
  )
  assert.equal(after.reservations[0]?.usageId, 'usage_' + recovered.measurement.analysisId)
  assert.equal(after.totals.settledAmount, 500)
})

test('JM-013 转写已收费，分析丢回执后撤权重启，两单分别结算且不重发', async (t) => {
  const start = calls.length
  const { base, sim } = await reviewFixture(t, 'jm-spjm')
  const initial = await summary(base)
  assert.equal(initial.counts.reservations, 0)
  assert.equal(initial.totals.settledAmount, 0)
  const submissions = calls.slice(start).filter((call) => /^POST \/v1\/(speech|models)\//u.test(call))
  assert.deepEqual(submissions, [])
  intercept.drop = analysis
  const first = reviewedOf(await reviewSegment(base, 0)).review
  assert.ok(first.transcriptionId)
  assert.equal(first.analysisId, null)
  assert.equal(intercept.drop, '')
  const before = await summary(base)
  assert.equal(before.totals.settledAmount, 120)
  for (const profile of ['speech-primary', 'speech-analysis-primary'])
    sim.setAuthorization(base.group.namespace, profile, 'revoked', null)
  await env.restart()
  base.ctx = context()
  const recovered = reviewedOf(await reviewSegment(base, 0), 'passed').review
  assert.equal(recovered.transcriptionId, first.transcriptionId)
  assert.ok(recovered.analysisId)
  assertSinglePair(start)
  const afterRetry = await summary(base)
  assert.deepEqual(
    afterRetry.reservations.map((r) => r.id).sort(),
    before.reservations.map((r) => r.id).sort(),
  )
  assert.equal(afterRetry.totals.settledAmount, 620)
  assert.equal(afterRetry.ledgerEntries.filter((e) => e.kind === 'settle').length, 2)
})

test('JM-005 等待超时后保留在途单，人工重试按号结算，不取消或续签', async (t) => {
  const { base, sim, measure } = await paceFixture('timeout', 93)
  sim.setAnalysisScenario({ steps: ['analyzing', 'succeeded'] })
  t.after(() => sim.setAnalysisScenario(undefined))
  const start = calls.length
  const timeout = await measure()
  assert.equal(timeout.status, 502, timeout.text)
  assert.match(timeout.text, /超时/u)
  const pending = (await summary(base)).reservations[0]
  assert.equal(pending?.status, 'reserved')
  const retry = calibrateOf(await measure())
  const effects = calls
    .slice(start)
    .filter((c) => c.startsWith('POST ') && (c.endsWith('read-grants') || c.includes('/speech/')))
  assert.equal(effects.length, 2, effects.join(','))
  assert.equal(pending.usageId, 'usage_' + retry.measurement.analysisId)
  assert.equal((await summary(base)).totals.settledAmount, 500)
})

async function interruptOrder(send: () => Promise<unknown>, route = analysis) {
  intercept.drop = route
  intercept.crash = true
  const stopped = once(env.running.child, 'exit', { signal: AbortSignal.timeout(15000) })
  await Promise.all([stopped, send().catch(() => undefined)])
  assert.equal(intercept.crash, false)
  await env.restart()
}

test('JM-013 分析受理时进程退出，原复核记录可恢复', async (t) => {
  const { base, sim } = await reviewFixture(t, 'jm-crash')
  const start = calls.length
  await interruptOrder(() => reviewSegment(base, 0))
  base.ctx = context()
  sim.setAuthorization(base.group.namespace, 'speech-analysis-primary', 'revoked', null)
  const recovered = reviewedOf(await reviewSegment(base, 0), 'passed').review
  assert.ok(recovered.analysisId)
  assertSinglePair(start)
  assert.equal((await summary(base)).totals.settledAmount, 620)
})

test('JM-005 分析受理时进程退出，撤权后查回已有预留', async () => {
  const { base, sim, measure } = await paceFixture('crash', 94)
  await interruptOrder(measure)
  base.ctx = context()
  sim.setAuthorization(base.group.namespace, 'analysis-default', 'revoked', null)
  const start = calls.length
  assert.equal(calibrateOf(await measure()).task.speed, 4.55)
  assert.equal(
    calls.slice(start).filter((c) => c === 'POST ' + analysis || c.endsWith('read-grants')).length,
    0,
  )
  assert.equal((await summary(base)).totals.settledAmount, 500)
})

test('JM-005 已受理时进程崩溃且发布新模型，旧预留不丢、无新提交', async () => {
  const { base, sim, measure } = await paceFixture('crash-publish', 97)
  await interruptOrder(measure)
  base.ctx = context()
  const original = (await summary(base)).reservations[0]
  assert.equal(original?.status, 'reserved')
  sim.publish(base.group.namespace, 'analysis-default', { modelId: 'synthetic-speech-analysis-v2' })
  const start = calls.length
  const response = await measure()
  assert.equal(response.status, 200)
  assert.equal(calibrateOf(response).task.speed, 4.55)
  assert.deepEqual(
    calls.slice(start).filter((c) => c === 'POST ' + analysis || c.endsWith('read-grants')),
    [],
  )
  const result = await summary(base)
  assert.deepEqual(
    result.reservations.map((r) => r.id),
    [original.id],
  )
  assert.equal(result.totals.settledAmount, 500)
})

test('JM-013 转写受理后进程退出，尚未签发的分析只补一次', async (t) => {
  const { base } = await reviewFixture(t, 'jm-tx-crash')
  const start = calls.length
  await interruptOrder(() => reviewSegment(base, 0), transcription)
  base.ctx = context()
  reviewedOf(await reviewSegment(base, 0), 'passed')
  assertSinglePair(start)
  assert.equal((await summary(base)).totals.settledAmount, 620)
})

test('JM-013 同项目成员不能接管原单，撤权找回转写后等分析授权恢复', async (t) => {
  const { base, sim } = await reviewFixture(t, 'jm-tx-owner')
  const email = 'jm-spjm-member@example.test'
  const account = await permissions.createActiveAccount(base.ctx, email, '复核协作者')
  const invite = await permissions.inviteMember(
    base.ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    email,
    'member',
  )
  await permissions.acceptInvitation(base.ctx, account.cookie, invite)
  const member = { ...base, group: { ...base.group, account } }
  const start = calls.length
  intercept.drop = transcription
  assert.equal(reviewedOf(await reviewSegment(base, 0)).review.transcriptionId, null)
  for (const profile of ['speech-primary', 'speech-analysis-primary'])
    sim.setAuthorization(base.group.namespace, profile, 'revoked', null)
  const before = calls.length
  const denied = await reviewSegment(member, 0)
  assert.equal(denied.status, 403, denied.text)
  assert.equal(
    calls.slice(before).filter((c) => c.includes('/speech/') || c.endsWith('read-grants')).length,
    0,
  )
  const waiting = reviewedOf(await reviewSegment(base, 0)).review
  assert.ok(waiting.transcriptionId)
  assert.equal(waiting.analysisId, null)
  assert.equal((await summary(base)).totals.settledAmount, 120)
  sim.setAuthorization(base.group.namespace, 'speech-analysis-primary', 'active', null)
  const done = reviewedOf(await reviewSegment(base, 0), 'passed').review
  assert.equal(done.transcriptionId, waiting.transcriptionId)
  assertSinglePair(start)
  assert.equal((await summary(base)).totals.settledAmount, 620)
})

test('JM-013 两单已收费后片段读取失败，人工重试只补本地复核', async (t) => {
  const { base } = await reviewFixture(t, 'jm-postcharge')
  const start = calls.length
  env.platform.failNext('read')
  const failed = reviewedOf(await reviewSegment(base, 0)).review
  assert.ok(failed.transcriptionId && failed.analysisId)
  assert.equal((await summary(base)).totals.settledAmount, 620)
  const done = reviewedOf(await reviewSegment(base, 0), 'passed').review
  assert.equal(done.transcriptionId, failed.transcriptionId)
  assert.equal(done.analysisId, failed.analysisId)
  assertSinglePair(start)
  assert.equal((await summary(base)).totals.settledAmount, 620)
})

async function analysisLimit(base: Base, limitAmount: number) {
  const response = await usage(base, 'budgets', 'PUT', {
    ...budgetTarget(base),
    model: 'synthetic-speech-analysis-v1',
    unit: 'provider_fee_micros',
    limitAmount,
  })
  assert.equal(response.status, 200, response.text)
}

test('JM-005 预算拒绝未签发，补齐预算后能首次提交', async () => {
  const { base, measure } = await paceFixture('limit', 95)
  await analysisLimit(base, 1)
  const start = calls.length
  assert.equal((await measure()).status, 502)
  assert.equal(calls.slice(start).filter((c) => c.includes('/speech/')).length, 0)
  await analysisLimit(base, 10000)
  assert.equal(calibrateOf(await measure()).task.speed, 4.55)
  assert.equal((await summary(base)).totals.settledAmount, 500)
})

test('JM-013 分析预留失败，补足预算后沿用已收费转写', async (t) => {
  const { base } = await reviewFixture(t, 'jm-limit')
  await analysisLimit(base, 1)
  const start = calls.length
  const first = reviewedOf(await reviewSegment(base, 0)).review
  assert.ok(first.transcriptionId)
  assert.equal(first.analysisId, null)
  assert.equal((await summary(base)).totals.settledAmount, 120)
  await analysisLimit(base, 10000)
  const retry = reviewedOf(await reviewSegment(base, 0), 'passed').review
  assert.equal(retry.transcriptionId, first.transcriptionId)
  assertSinglePair(start)
  assert.equal((await summary(base)).totals.settledAmount, 620)
})

test('JM-013 分析明确失败后人工重试，仅新开分析单', async (t) => {
  const { base, sim } = await reviewFixture(t, 'jm-terminal')
  const start = calls.length
  sim.setAnalysisScenario({ steps: ['failed'] })
  const first = reviewedOf(await reviewSegment(base, 0)).review
  assert.ok(first.transcriptionId && first.analysisId)
  assert.equal((await summary(base)).totals.settledAmount, 120)
  setReviewScenarios(sim, LINE)
  const retry = reviewedOf(await reviewSegment(base, 0), 'passed').review
  assert.equal(retry.transcriptionId, first.transcriptionId)
  assert.notEqual(retry.analysisId, first.analysisId)
  assert.equal(calls.slice(start).filter((c) => c === 'POST ' + transcription).length, 1)
  assert.equal((await summary(base)).totals.settledAmount, 620)
})

test('JM-013 旧页面只找回原单的请求不能触发已失败分析的新扣量', async (t) => {
  const { base, sim } = await reviewFixture(t, 'jm-stale')
  const start = calls.length
  sim.setAnalysisScenario({ steps: ['failed'] })
  const first = reviewedOf(await reviewSegment(base, 0)).review
  setReviewScenarios(sim, LINE)
  const stale = await reviewSegment(base, 0, { ...REVIEW_BODY, resumeReviewId: first.reviewId })
  assert.equal(stale.status, 409)
  assertSinglePair(start)
  assert.equal((await summary(base)).totals.settledAmount, 120)
})

test('JM-005 标量语言校速已受理但丢号，改档后按原参数只查一次', async () => {
  const { base, measure } = await paceFixture('language-lost', 98)
  publishPaceLanguage(base, 'language_hints')
  const start = calls.length
  intercept.drop = analysis
  assert.equal((await measure()).status, 502)
  assert.equal(intercept.drop, '')
  const original = (await summary(base)).reservations[0]
  assert.ok(original)
  publishPaceLanguage(base, 'language')
  assert.equal(calibrateOf(await measure()).task.speed, 4.55)
  assert.deepEqual(
    calls.slice(start).filter((path) => path.startsWith('POST ' + analysis)),
    ['POST ' + analysis, 'POST ' + analysis + '/lookup'],
  )
  const after = await summary(base)
  assert.deepEqual(
    after.reservations.map((row) => row.id),
    [original.id],
  )
  assert.equal(after.totals.settledAmount, 500)
})
