import { seededOpeningId } from './support/qa-load-pricing.mts'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { type TestContext } from 'node:test'
import { startQaLoadEnvironment } from './support/qa-load-environment.mts'
import { identity } from './support/qa-cny-runtime.mts'
import { createApiClient } from './support/identity-http-client.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import { adminOf, usageReader, price } from './qa-jm-cny-runtime.mts'
import { profileKey, modelId, cny } from './qa-model-cost-runtime.mts'
import { budgetOf } from './support/jm-009-http-fixtures.mts'
import { createReadyLibrary } from './support/jm-http-fixtures.mts'
import { applyLibrary, createTask, jmSend, jmTaskPath, taskOf, getTask } from './support/jm-http-flow.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { vendor, publishSpeech, speechModels } from './qa-jm-mixed-provider.mts'
import { singlePortrait } from './support/jm-008-synthetic-portrait.mts'
import { tourTaskBody, tourRows } from './support/jm-007-tour-http-flow.mts'
import { REVIEW_BODY } from './support/jm-013-segment-review-fixtures.mts'
import { NARRATION_SEGMENTS } from './support/jm-010-generation-fixtures.mts'
import { FULL_SERVICE_SCOPE } from '../../../tools/dev/integration/identity-token.mts'

function portraitClip(size = '720x1280', duration = 5, frequency = 440) {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=${size}:rate=4:duration=${duration}`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${frequency}:duration=${duration}`,
      '-c:v',
      'libx264',
      '-bf',
      '0',
      '-c:a',
      'alac',
      '-ar',
      '16000',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { timeout: 15000, maxBuffer: 8000000 },
  )
}

async function startRuntime(t: TestContext) {
  assert.ok(process.env.OPTISENSUS_RUNTIME_ROOT, '须指定已构建的本机中台工作树')
  const admin = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  const credentialKey = randomBytes(32).toString('hex')
  const env = await startQaLoadEnvironment({
    runtimeModels: true,
    businessEnv: { OPTISENSUS_SERVICE_JWT_SCOPE: FULL_SERVICE_SCOPE },
    platformEnv: (context) => ({
      NODE_EXTRA_CA_CERTS: join(context.workspace, 'tls', 'ca.crt'),
      PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
      PLATFORM_MODEL_CREDENTIAL_KEY: credentialKey,
      PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: admin.publicKey,
      PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: 'jm-loop-admin',
    }),
  })
  t.after(async () => {
    const simulated = env.simulator.requests.length
    await env.dispose()
    assert.equal(simulated, 0, '中台调用不可进入内存模拟器')
    assert.equal(existsSync(env.workspace), false)
    t.diagnostic(env.runId)
  })

  return { env, admin }
}
export async function services(t: TestContext, reverse: boolean, tour = false) {
  const { env, admin } = await startRuntime(t)
  const group = await identity(env, 'jm')

  const video = tour ? portraitClip('480x854') : portraitClip()
  const local = await vendor(t, [video, portraitClip('480x854', 6, 550), portraitClip('480x854', 6, 660)])
  const post = adminOf(env, group, admin.privateKey)
  const rotate = await price(post, local.endpoint, local.secret, false, {
    unpriced: reverse,
    cancelPath: '/api/v3/contents/generations/tasks/{taskId}',
  })
  await publishSpeech(post, local)
  const start = () => env.startExtraBusinessApi({})
  const api = { base: env.urls.businessApi, name: 'businessApi' }
  const ctx = { ...env.ctx, client: createApiClient(api.base) }
  const project = await createNamedProject(ctx, group, '双仓混价')
  const entitlementId = seededOpeningId(env.context, group)
  const usage = usageReader(env, group)
  const base = { ctx, group, project, video, post, rotate, env, local, api, usage, reverse, tour }
  await fundVideoAndSpeech(base, entitlementId)
  return {
    ...base,
    async restart() {
      await env.stopService(api.name)
      await env.restartPlatformApi()
      ctx.client = createApiClient((await start()).base)
    },
  }
}
export type Mixed = Awaited<ReturnType<typeof services>>
export async function create(base: Mixed, name: string) {
  const { ctx, group, project, video } = base
  const segments = NARRATION_SEGMENTS.slice(0, 2)
  const task = taskOf(
    await createTask(ctx, group, project, {
      name,
      kind: base.tour ? 'tour' : 'narration',
      ...(base.tour ? { tour_settings: tourTaskBody().tour_settings } : {}),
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
  const library = await createReadyLibrary(ctx, group, {
    person: base.tour ? singlePortrait() : video,
    voice,
    purpose: base.tour ? 'tour' : 'narration',
  })
  const applied = taskOf(await applyLibrary(ctx, group, project, task.id, { libraryId: library.id }), 200)

  const path = jmTaskPath(group, project.id) + '/' + task.id
  if (base.tour) {
    const plan = tourRows()
      .slice(0, 2)
      .map((r) => ({ ...r, outfit_mode: 'base' }))
    const saved = await jmSend(ctx, group, 'PUT', path + '/tour', { expectedVersion: applied.version, plan })
    assert.equal(saved.status, 200, saved.text)
  }
  const get = (suffix: string) => jmSend(ctx, group, 'GET', path + suffix)
  const post = (suffix: string, body: unknown) => jmSend(ctx, group, 'POST', path + suffix, body)
  const version = async () => taskOf(await getTask(ctx, group, project, task.id), 200).version
  const budget = async () => budgetOf(await get('/budget'))
  const generate = (action: string, body: unknown) => post('/generation/' + action, body)
  async function confirm(versionId: string | null) {
    const review = await post('/segments/0/review', REVIEW_BODY)
    assert.equal(review.status, 200, review.text)
    const info = (review.body as { review: { status: string; check: { reasons: unknown } } }).review
    assert.equal(info.status, 'passed', JSON.stringify(info.check?.reasons))
    assert.deepEqual(base.local.speech, ['asr', 'analysis'])
    const confirmed = await post('/segments/0/confirm', { confirmed: true, versionId })
    assert.equal(confirmed.status, 200, confirmed.text)
    const tail = base.tour
      ? await post('/wardrobe/extract', {
          expectedVersion: await version(),
          crop: { x: 48, y: 220, width: 400, height: 400 },
        })
      : await post('/tail-frame', { expectedVersion: await version() })
    assert.equal(tail.status, 200, tail.text)
  }
  return { id: task.id, get, generate, version, budget, confirm, applied }
}
export type Task = Awaited<ReturnType<typeof create>>

async function fundVideoAndSpeech(
  { ctx, group, api, reverse }: Pick<Mixed, 'ctx' | 'group' | 'api' | 'reverse'>,
  entitlementId: string,
) {
  for (const [, operation, , model] of speechModels)
    await configureTestModelBudget(api.base, group.account, {
      entitlementId,
      workspaceId: group.workspaceId,
      workbench: 'jm',
      model,
      operation,
      taskKind: 'speech',
    })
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

  const priced = reverse ? '480p' : '720p'
  const rule = await ctx.client.request(
    '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/jm/usage/pricing-rules',
    {
      method: 'POST',
      cookie: group.account.cookie,
      body: {
        entitlementId,
        taskKind: 'jm_video_' + priced,
        operation: 'video.generate',
        model: modelId,
        terms: [
          {
            unit: 'provider_fee_micros',
            estimateAmount: 1000025,
            estimateAmountCny: cny('1.000025'),
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
        ],
      },
    },
  )
  assert.equal(rule.status, 201, rule.text)
}
