import { seededOpeningId } from './support/qa-load-pricing.mts'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { startQaLoadEnvironment } from './support/qa-load-environment.mts'
import { startQaLoadGateway } from './support/qa-load-gateway.mts'
import { identity } from './support/qa-cny-runtime.mts'
import { createApiClient } from './support/identity-http-client.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import { adminOf, provider, price } from './qa-jm-cny-runtime.mts'
import { profileKey, modelId, credentialAlias, cny } from './qa-model-cost-runtime.mts'
import { getBudget, budgetOf, seedJmPricingRules } from './support/jm-009-http-fixtures.mts'
import { createReadyLibrary } from './support/jm-http-fixtures.mts'
import {
  assertJmError,
  applyLibrary,
  createTask,
  jmSend,
  jmTaskPath,
  taskOf,
  getTask,
} from './support/jm-http-flow.mts'
import { seedSpeechProfiles } from './support/jm-004-http-support.mts'
import { REVIEW_BODY, setReviewScenarios } from './support/jm-013-segment-review-fixtures.mts'
import { NARRATION_SEGMENTS, attemptOfAttempt } from './support/jm-010-generation-fixtures.mts'
import { previewOf } from './support/jm-011-recovery-fixtures.mts'
import { sha256Hex } from './support/assets-http-flow.mts'
import { FULL_SERVICE_SCOPE } from '../../../tools/dev/integration/identity-token.mts'
import { upload } from './qa-frame-pair-remake.mts'
import { rotatedClip } from './support/qa-runtime-jm-media.mts'

function portraitClip() {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=720x1280:rate=4:duration=5',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=5',
      '-c:v',
      'libx264',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { timeout: 15000, maxBuffer: 8000000 },
  )
}

// 同库复核实例会恢复视频账单。仅合成转写和分析单留在语音模拟器，其他用量转交原中台。
function routeVideoUsage(t: TestContext, env: Awaited<ReturnType<typeof startQaLoadEnvironment>>) {
  const forward = globalThis.fetch
  const prefix = env.provider.url + '/v1/usage/'
  t.mock.method(globalThis, 'fetch', (...args: Parameters<typeof fetch>) => {
    const url = args[0]
    if (
      typeof url === 'string' &&
      url.startsWith(prefix) &&
      !/^usage_sp[ca]_sim_/u.test(url.slice(prefix.length))
    ) {
      return forward(env.urls.platformApi + url.slice(env.provider.url.length), args[1])
    }
    return forward(...args)
  })
}

async function services(t: TestContext) {
  assert.ok(process.env.OPTISENSUS_RUNTIME_ROOT, '须指定已构建的本机中台工作树')
  const admin = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  const env = await startQaLoadEnvironment({
    businessEnv: { OPTISENSUS_SERVICE_JWT_SCOPE: FULL_SERVICE_SCOPE },
    platformEnv: {
      PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
      PLATFORM_MODEL_CREDENTIAL_KEY: randomBytes(32).toString('hex'),
      PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: admin.publicKey,
      PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: 'jm-loop-admin',
    },
  })
  t.after(async () => {
    await env.dispose()
    assert.equal(existsSync(env.workspace), false)
    t.diagnostic(env.runId)
  })
  routeVideoUsage(t, env)
  const group = await identity(env, 'jm')
  const video = portraitClip()
  const vendor = await provider({ defer: (step) => t.after(step) }, video)
  const adminPost = adminOf(env, group, admin.privateKey)
  await price(adminPost, vendor.endpoint, vendor.secret, true)
  // 生成和报价走正式中台。复核由同库的另一业务实例走合成语音服务。
  const gateway = await startQaLoadGateway({
    routes: [],
    fallback: env.urls.platformApi,
    tlsDir: join(env.workspace, 'video-tls'),
  })
  t.after(() => gateway.close())
  const api = await env.startExtraBusinessApi({
    TC_PLATFORM_BASE_URL: gateway.url,
    NODE_EXTRA_CA_CERTS: gateway.caPath,
  })
  const ctx = { ...env.ctx, client: createApiClient(api.base) }
  return { env, ctx, group, video, vendor, adminPost }
}

async function setup(t: TestContext) {
  const { env, ctx, group, video, vendor, adminPost } = await services(t)
  const project = await createNamedProject(ctx, group, '生成首段重做')
  const entitlementId = seededOpeningId(env.context, group)
  const base = { ctx, project, group, simulator: env.simulator, entitlementId }
  const fund = await ctx.client.request(
    '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/jm/usage/budgets',
    {
      method: 'PUT',
      cookie: group.account.cookie,
      body: {
        entitlementId,
        userId: group.account.userId,
        model: modelId,
        unit: 'provider_fee_micros',
        limitAmountCny: cny('100'),
      },
    },
  )
  assert.equal(fund.status, 200)
  await seedJmPricingRules(base, { model: modelId, cny: true, rate720: 1000025, rate480: 1000025 })
  const segments = NARRATION_SEGMENTS.slice(0, 2)
  const task = taskOf(
    await createTask(ctx, group, project, {
      name: '同版本尾帧',
      kind: 'narration',
      script: segments.map((s) => s.text).join('\n'),
      scene: '客厅',
      speed: 4,
      budget_cny: cny('100'),
      segments,
      modelProfileKey: profileKey,
      modelParameters: { prompt: '合成口播', durationSec: 5 },
    }),
  )
  const voice = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-f', 'mp3', 'pipe:1'],
    { timeout: 10000 },
  )
  const library = await createReadyLibrary(env.ctx, group, { person: video, voice })
  const applied = taskOf(await applyLibrary(ctx, group, project, task.id, { libraryId: library.id }), 200)
  const readBudget = async () => budgetOf(await getBudget(base, task.id))
  const budget = await readBudget()
  assert.equal(budget.account?.available_amount, 100000000)
  const path = jmTaskPath(group, project.id) + '/' + task.id
  const recover = () => jmSend(env.ctx, group, 'GET', path + '/generation')
  const post = (suffix: string, body: unknown) => jmSend(env.ctx, group, 'POST', path + suffix, body)
  const generate = (action: string, body: unknown) =>
    jmSend(ctx, group, 'POST', path + '/generation/' + action, body)
  const preview = async () =>
    previewOf(await jmSend(ctx, group, 'GET', path + '/generation/remake-preview?segmentIndex=2'))
  const version = async () => taskOf(await getTask(ctx, group, project, task.id), 200).version
  seedSpeechProfiles(env.simulator, group.namespace)
  setReviewScenarios(env.simulator, segments[0]!.text, { durationMs: 5000 })
  return { group, post, generate, preview, version, applied, vendor, video, readBudget, adminPost, recover }
}

test('JM-006 / JM-012 生成首段取帧后仅重做第二段', async (t) => {
  const base = await setup(t)
  const { post, generate, preview, version, applied, vendor, video } = base
  const first = attemptOfAttempt(
    await generate('submit', {
      expectedVersion: applied.version,
      segmentIndex: 1,
      idempotencyKey: 'jm-bind-first',
    }),
  )
  assert.equal(first.status, 'succeeded', first.errorCode ?? '')
  assert.equal(first.artifact?.digest, sha256Hex(video))
  const review = await post('/segments/0/review', REVIEW_BODY)
  assert.equal(review.status, 200, review.text)
  const confirmed = await post('/segments/0/confirm', { confirmed: true, versionId: first.versionId })
  assert.equal(confirmed.status, 200, confirmed.text)
  const tail = await post('/tail-frame', { expectedVersion: await version() })
  assert.equal(tail.status, 200, tail.text)
  const originalFrame = await frameVersion(base)
  const second = rotatedClip(90)
  const uploadId = await upload(post, '/segments/1', second)
  const completed = await post('/segments/1/uploads/' + uploadId + '/complete', { sha256: sha256Hex(second) })
  assert.equal(completed.status, 201, completed.text)
  const plan = await preview()
  assert.equal(plan.eligible, true, JSON.stringify(plan.blockers))
  assert.equal(plan.currentVersion?.sha256, sha256Hex(second))
  await assertRecoveryPreservesPreview(base, plan.taskVersion)
  const request = {
    segmentIndex: 2,
    expectedVersion: plan.taskVersion,
    previewSignature: plan.previewSignature,
    idempotencyKey: 'jm-bind-second',
  }
  const result = attemptOfAttempt(await generate('remake', request))
  assert.equal(result.status, 'succeeded', result.errorCode ?? '')
  assert.equal(result.mode, 'replace')
  assert.equal(result.segmentIndex, 2)
  const replay = attemptOfAttempt(await generate('remake', request))
  assert.equal(replay.attemptId, result.attemptId)
  assert.equal(replay.versionId, result.versionId)
  assert.equal(vendor.count(), 2)
  const after = await preview()
  assert.equal(after.currentVersion?.versionId, result.versionId)
  assert.notEqual(result.versionId, plan.currentVersion?.versionId)
  assert.deepEqual(after.otherSegments, plan.otherSegments)
  assert.equal(after.otherSegments[0]?.activeVersionId, first.versionId)
  const cache = (tail.body as { tail_frame: { cache: { image_sha256: string } } }).tail_frame.cache
  assert.equal(result.references.find((r) => r.label === 'tail_frame')?.digest, cache.image_sha256)
  assert.equal(result.references.find((r) => r.label === 'tail_frame')?.platformVersionId, originalFrame)
  await reconcileSecond(base, result.attemptId, after)
  await t.test('手动换同内容首段后必须重新绑定当前版本', () => manual(base, originalFrame))
})

type Scenario = Awaited<ReturnType<typeof setup>>

// 在预览和重做之间主动从复核实例查首段待核回执，覆盖后台恢复与提交交错的时序。
async function assertRecoveryPreservesPreview(base: Scenario, version: number) {
  const before = await base.readBudget()
  assert.equal(before.requests[0]?.status, 'review_required')
  assert.ok(before.requests[0]?.usage_id)
  const recovery = await base.recover()
  assert.equal(recovery.status, 200, recovery.text)
  const after = await base.readBudget()
  assert.equal(await base.version(), version)
  assert.deepEqual(after.requests, before.requests)
  assert.deepEqual(after.ledger_entries, before.ledger_entries)
  assert.equal(base.vendor.count(), 1)
}

async function reconcileSecond(base: Scenario, attemptId: string, plan: ReturnType<typeof previewOf>) {
  const { readBudget, group, generate, adminPost, vendor } = base
  const pending = await readBudget()
  const receipt = pending.requests.find((r) => r.segment_index === 2)
  assert.ok(receipt?.usage_id && receipt.provider_request_id)
  assert.equal(receipt.status, 'review_required')
  assert.equal(plan.eligible, false)
  assert.deepEqual(
    plan.blockers.map((b) => b.code),
    ['JM_SEGMENT_BUDGET_ACTIVE'],
  )
  const denied = await generate('remake', {
    segmentIndex: 2,
    expectedVersion: plan.taskVersion,
    previewSignature: plan.previewSignature,
    idempotencyKey: 'jm-bind-pending',
  })
  assertJmError(denied, group, 409, 'JM_SEGMENT_BUDGET_ACTIVE')
  assert.deepEqual((await readBudget()).requests, pending.requests)
  assert.equal(vendor.count(), 2)
  await adminPost('cost/bills', {
    usageId: receipt.usage_id,
    providerRequestId: receipt.provider_request_id,
    credentialAlias,
    billId: 'jm-bind-synthetic',
    chargedCny: cny('3.10'),
  })
  const refreshed = await generate('refresh', { attemptId })
  assert.equal(refreshed.status, 200)
  assert.equal((await readBudget()).requests.find((r) => r.segment_index === 2)?.status, 'settled')
  assert.equal((await base.preview()).eligible, true)
}

async function frameVersion({ post }: Scenario) {
  const read = await post('/tail-frame/read-grant', { purpose: 'preview' })
  assert.equal(read.status, 200)
  const { grant } = read.body as { grant: { versionId: string } }
  assert.ok(grant.versionId)
  return grant.versionId
}

async function manual(base: Scenario, originalFrame: string) {
  const { post, preview, version, vendor, video, generate, group } = base
  const id = await upload(post, '/segments/0', video)
  const sha256 = sha256Hex(video)
  const saved = await post('/segments/0/uploads/' + id + '/complete', { sha256 })
  assert.equal(saved.status, 201, saved.text)
  const review = await post('/segments/0/review', REVIEW_BODY)
  assert.equal(review.status, 200, review.text)
  const { versionId } = (review.body as { review: { versionId: string } }).review
  const confirmed = await post('/segments/0/confirm', { confirmed: true, versionId })
  assert.equal(confirmed.status, 200, confirmed.text)
  const old = await post('/tail-frame', { expectedVersion: await version() })
  assert.equal((old.body as { cache_hit: boolean }).cache_hit, true)
  assert.equal(await frameVersion(base), originalFrame)
  const mismatch = await preview()
  assert.deepEqual(
    mismatch.blockers.map((b) => b.code),
    ['JM_GENERATION_REFERENCE_INVALID'],
  )
  const stale = {
    segmentIndex: 2,
    expectedVersion: mismatch.taskVersion,
    previewSignature: mismatch.previewSignature,
    idempotencyKey: 'jm-bind-mismatch',
  }
  const rejected = await generate('remake', stale)
  assertJmError(rejected, group, 409, 'JM_GENERATION_REFERENCE_INVALID')
  assert.equal((rejected.body as { message: string }).message, mismatch.blockers[0]?.message)
  const bound = await post('/first-segment/complete', {
    expectedVersion: mismatch.taskVersion,
    uploadId: id,
    sha256,
  })
  assert.equal(bound.status, 200, bound.text)
  assertJmError(await generate('remake', stale), group, 409, 'JM_TASK_CONFLICT')
  const fresh = await post('/tail-frame', { expectedVersion: await version() })
  assert.equal(fresh.status, 200, fresh.text)
  assert.equal((fresh.body as { cache_hit: boolean }).cache_hit, false)
  const replay = await post('/tail-frame', { expectedVersion: await version() })
  assert.equal((replay.body as { cache_hit: boolean }).cache_hit, true)
  const restored = await preview()
  assert.equal(restored.eligible, true, JSON.stringify(restored.blockers))
  assert.equal(restored.otherSegments[0]?.activeVersionId, versionId)
  assert.equal(vendor.count(), 2)
  assert.match(mismatch.blockers[0]!.message, /绑定当前首段.*原上传编号/)
  await verifyRecovery(base, restored, originalFrame)
}

async function verifyRecovery(base: Scenario, restored: ReturnType<typeof previewOf>, originalFrame: string) {
  const current = await frameVersion(base)
  assert.notEqual(current, originalFrame)
  const request = {
    segmentIndex: 2,
    expectedVersion: restored.taskVersion,
    previewSignature: restored.previewSignature,
    idempotencyKey: 'jm-current-tail',
  }
  const result = attemptOfAttempt(await base.generate('remake', request))
  assert.equal(result.status, 'succeeded', result.errorCode ?? '')
  assert.equal(result.references.find((r) => r.label === 'tail_frame')?.platformVersionId, current)
  assert.notEqual(result.versionId, restored.currentVersion?.versionId)
  const after = await base.preview()
  assert.equal(after.currentVersion?.versionId, result.versionId)
  assert.deepEqual(after.otherSegments, restored.otherSegments)
  const replay = attemptOfAttempt(await base.generate('remake', request))
  assert.equal(replay.attemptId, result.attemptId)
  assert.equal(base.vendor.count(), 3)
}
