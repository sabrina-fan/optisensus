import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { installSampleWorker } from './hypit-sample-http.mts'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { previewContext } from './support/preview-http-flow.mts'
import { createSyntheticGroup, createNamedProject } from './support/projects-http-flow.mts'
import { uploadNewAsset, assetsPath } from './support/assets-http-flow.mts'
import { createCanvas, openCanvas } from './support/canvas-http-client.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { fixturePath } from './support/hypit-fixtures.mts'

type Env = Awaited<ReturnType<typeof startApiHttpTestEnvironment>>
type Group = Awaited<ReturnType<typeof createSyntheticGroup>>
type Source = { assetId: string; versionId: string }

function assertCanvasDocument(current: Awaited<ReturnType<typeof openCanvas>>, source: Source): void {
  assert.deepEqual(
    current.document.nodes.map((node) => node.title),
    ['合成', '原片拆解', '复刻提示词'],
  )
  assert.equal(current.document.edges.length, 2)
  assert.deepEqual(current.document.nodes[0]?.metadata.assetReference, source)
  assert.deepEqual(
    current.document.nodes.slice(1).map((node) => ({
      title: node.title,
      x: node.position.x,
      y: node.position.y,
      width: node.width,
      height: node.height,
    })),
    [
      { title: '原片拆解', x: 406, y: 48, width: 390, height: 444 },
      { title: '复刻提示词', x: 858, y: 48, width: 390, height: 444 },
    ],
  )
  assert.equal(current.document.nodes[0]?.metadata.naturalWidth, 480)
  assert.equal(current.document.nodes[0]?.metadata.naturalHeight, 270)
}

test('IC-013 项目权限、画布乐观锁与原片引用', async (t) => {
  const extraEnv = {}
  const env = await startApiHttpTestEnvironment({
    extraEnv,
    models: true,
    media: true,
    batch: 'hypit',
    label: 'Hypit API',
  })
  t.after(() => env.stop())
  const jobs = await installSampleWorker(t, env, extraEnv)
  let ctx = previewContext(env)
  const group = await createSyntheticGroup(ctx, 'hypit', 'ic')
  const project = await createNamedProject(ctx, group, '复刻')
  const other = await createNamedProject(ctx, group, '其他')
  const source = await uploadReference(env, ctx, group, project)
  await checkAnalysis(env, group, project.id, source)
  ctx = previewContext(env)
  // 画布只取探测元数据。任何整片 GET 都会触发模拟存储故障。
  env.platform.failNext('read')
  const canvas = await createCanvas(ctx, group, { name: '复刻' })
  assert.ok(env.simulator)
  const body = {
    source,
    canvasId: canvas.id,
    expectedVersion: canvas.version,
    timeline: '切镜',
    transcript: '你好',
    prompt: '推镜',
  }
  function save(id: string) {
    return ctx.client.request(assetsPath(group, id).replace(/assets$/u, 'hypit/canvas'), {
      method: 'POST',
      cookie: group.account.cookie,
      body,
    })
  }
  assert.equal((await save(other.id)).status, 403)
  const saved = await save(project.id)
  assert.equal(saved.status, 200, saved.text)
  assert.equal((await save(project.id)).status, 409)
  const current = await openCanvas(ctx, group, canvas.id)
  assert.ok(env.simulator.requests.some((request) => request.path === '/v3/media/probe'))
  assertCanvasDocument(current, source)
  await checkResultAppend(ctx, group, project, current, source)
  assert.equal(jobs.size, 3, '三个分析运行各采样一次，查单和画布写回不重复采样')
})

async function uploadReference(
  env: Env,
  ctx: PreviewContext,
  group: Group,
  project: Awaited<ReturnType<typeof createNamedProject>>,
) {
  const uploaded = await uploadNewAsset(ctx, group, project, {
    fileName: 'cuts.mp4',
    contentType: 'video/mp4',
    bytes: await readFile(fixturePath('cuts.mp4')),
    name: '合成',
    category: 'video',
    purpose: 'source',
  })
  assert.ok(env.simulator)
  env.simulator.setProbe(uploaded.version.versionId, {
    width: 480,
    height: 270,
    codedWidth: 480,
    codedHeight: 270,
    durationPts: 3000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  })
  return {
    assetId: uploaded.asset.id,
    versionId: uploaded.version.versionId,
  }
}

async function checkResultAppend(
  ctx: PreviewContext,
  group: Group,
  project: Awaited<ReturnType<typeof createNamedProject>>,
  current: Awaited<ReturnType<typeof openCanvas>>,
  source: Source,
) {
  const output = await uploadNewAsset(ctx, group, project, {
    fileName: 'cfr25.mp4',
    contentType: 'video/mp4',
    bytes: await readFile(fixturePath('cfr25.mp4')),
    name: '合成成片',
    category: 'video',
    purpose: 'source',
  })
  const result = { assetId: output.asset.id, versionId: output.version.versionId }
  const appended = await ctx.client.request(
    assetsPath(group, project.id).replace(/assets$/u, 'hypit/canvas'),
    {
      method: 'POST',
      cookie: group.account.cookie,
      body: {
        source,
        canvasId: current.id,
        expectedVersion: current.version,
        timeline: '切镜',
        transcript: '你好',
        prompt: '编辑后的推镜',
        result,
      },
    },
  )
  assert.equal(appended.status, 200, appended.text)
  const { document } = await openCanvas(ctx, group, current.id)
  assert.deepEqual(document.nodes.slice(0, 3), current.document.nodes)
  const added = document.nodes.slice(3)
  assert.deepEqual(
    added.map((node) => node.title),
    ['合成', '原片拆解', '复刻提示词', '复刻成片'],
  )
  assert.equal(added[2]?.metadata.content, '编辑后的推镜')
  assert.deepEqual(added[3]?.metadata.assetReference, result)
  assert.deepEqual(
    document.edges.slice(2).map((edge) => [edge.fromNodeId, edge.toNodeId]),
    added.slice(1).map((node, index) => [added[index]?.id, node.id]),
  )
}
async function configureAnalysis(
  env: Awaited<ReturnType<typeof startApiHttpTestEnvironment>>,
  group: Awaited<ReturnType<typeof createSyntheticGroup>>,
) {
  const simulator = env.modelsSimulator
  assert.ok(simulator)
  const model = 'synthetic-vision'
  const profileKey = 'hypit-vision'
  seedLProfile(simulator, group.namespace, {
    profileKey,
    modelId: model,
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  await configureTestModelBudget(env.base, group.account, {
    entitlementId: openingIdFor(group.namespace),
    workspaceId: group.workspaceId,
    workbench: 'ic',
    model,
    operation: 'text.generate',
  })
  seedLProfile(simulator, group.namespace, {
    profileKey: 'hypit-asr',
    modelId: 'synthetic-asr',
    purpose: 'speech.transcribe',
    parameters: { language: { type: 'string', default: 'zh' } },
  })
  await configureTestModelBudget(env.base, group.account, {
    entitlementId: openingIdFor(group.namespace),
    workspaceId: group.workspaceId,
    workbench: 'ic',
    model: 'synthetic-asr',
    operation: 'speech.transcribe',
    taskKind: 'speech',
  })
  return { profileKey, simulator }
}

type PreviewContext = ReturnType<typeof previewContext>
type Simulator = NonNullable<Env['modelsSimulator']>

function analysisRequest(ctx: PreviewContext, group: Group, id: string, body: Record<string, unknown>) {
  return ctx.client.request(assetsPath(group, id).replace(/assets$/u, 'hypit/analyze'), {
    method: 'POST',
    cookie: group.account.cookie,
    body,
  })
}

async function settledAnalysis(analyze: () => ReturnType<typeof analysisRequest>) {
  const started = await analyze()
  return started.status === 202 ? analyze() : started
}

async function initialAnalysis(env: Env, group: Group, id: string, source: Source) {
  const { profileKey, simulator } = await configureAnalysis(env, group)
  let ctx = previewContext(env)
  const analyze = () =>
    analysisRequest(ctx, group, id, {
      source,
      vision: profileKey,
      director: profileKey,
      speech: 'hypit-asr',
      targetSeconds: 9,
      seconds: 4,
      run: 'hypit-first',
    })
  simulator.setSpeechScenario({ submitStatus: 'normalizing', steps: ['succeeded'] })
  const pending = await analyze()
  assert.equal(pending.status, 202, pending.text)
  assert.match(pending.text, /采样受理待确认/u)
  assert.equal(simulator.requests.filter((item) => item.path === '/v1/speech/transcriptions').length, 0)
  await env.restart()
  ctx = previewContext(env)
  const started = await analyze()
  assert.equal(started.status, 202, started.text)
  assert.match(started.text, /语音转写/u)
  simulator.setAuthorization(group.namespace, 'hypit-asr', 'revoked', null)
  const revoked = await analyze()
  assert.equal(revoked.status, 422, revoked.text)
  assert.match(revoked.text, /HYPIT_MODEL_UNAVAILABLE/u)
  simulator.setAuthorization(group.namespace, 'hypit-asr', 'active', null)
  const first = await analyze()
  simulator.setSpeechScenario(undefined)
  assert.equal(first.status, 200, first.text)
  const { plan } = first.body as { plan: { prompt: string; cuts: number[]; transcript: string } }
  assert.ok(plan.prompt)
  assert.deepEqual(plan.cuts, [1, 2])
  assert.equal(plan.transcript, '0:00 今天天氣很好，\n0:06 今天天氣很好，')
  return { ctx, analyze, first, profileKey, simulator }
}

async function checkReplay(
  analyze: () => ReturnType<typeof analysisRequest>,
  simulator: Simulator,
  first: Awaited<ReturnType<typeof settledAnalysis>>,
) {
  const second = await analyze()
  assert.deepEqual(second.body, first.body)
  const orders = simulator.requests.filter(
    (item) => item.method === 'POST' && item.path === '/v1/speech/transcriptions',
  )
  assert.equal(orders.length, 1)
  const advanced = simulator.requests.filter(
    (item) =>
      item.method === 'GET' &&
      item.path.startsWith('/v1/speech/transcriptions/') &&
      item.claims?.scope.includes('speech.execute'),
  )
  assert.equal(advanced.length, 1)
  assert.deepEqual((orders[0]!.body as { model: unknown }).model, {
    purpose: 'speech.transcribe',
    profileKey: 'hypit-asr',
    parameters: { language: 'zh' },
  })
  const invocations = simulator.requests.filter(
    (item) => item.method === 'POST' && item.path === '/v1/models/invocations',
  )
  assert.equal(invocations.length, 2)
  assert.equal(sentTarget(invocations), 9)
}

async function checkModelVersionUpdate(
  analyze: () => ReturnType<typeof analysisRequest>,
  simulator: Simulator,
  group: Group,
  profileKey: string,
) {
  const beforePublish = simulator.requests.filter(
    (item) => item.method === 'POST' && item.path === '/v1/models/invocations',
  ).length
  assert.equal(simulator.publish(group.namespace, profileKey, { parameters: {} }), 2)
  const published = await analyze()
  assert.equal(published.status, 200, published.text)
  const submitted = simulator.requests
    .filter((item) => item.method === 'POST' && item.path === '/v1/models/invocations')
    .slice(beforePublish)
  assert.equal(submitted.length, 2)
  assert.ok(
    submitted.every(
      (item) =>
        (item.body as { expectedModel?: { modelId: string; configVersion: number } }).expectedModel
          ?.modelId === 'synthetic-vision' &&
        (item.body as { expectedModel?: { configVersion: number } }).expectedModel?.configVersion === 2,
    ),
  )
}

async function checkLegacySeconds(
  ctx: PreviewContext,
  group: Group,
  id: string,
  source: Source,
  simulator: Simulator,
) {
  const before = simulator.requests.length
  const legacy = await settledAnalysis(() =>
    analysisRequest(ctx, group, id, {
      source,
      vision: 'hypit-vision',
      director: 'hypit-vision',
      speech: 'hypit-asr',
      seconds: 3,
      run: 'hypit-legacy-seconds',
    }),
  )
  assert.equal(legacy.status, 200, legacy.text)
  assert.equal(
    sentTarget(
      simulator.requests
        .slice(before)
        .filter((item) => item.method === 'POST' && item.path === '/v1/models/invocations'),
    ),
    3,
  )
}

async function checkVisionRejected(env: Env, ctx: PreviewContext, group: Group, id: string, source: Source) {
  const simulator = env.modelsSimulator
  assert.ok(simulator)
  seedLProfile(simulator, group.namespace, {
    profileKey: 'hypit-director-only',
    modelId: 'synthetic-director',
    capabilities: ['text.generate'],
    parameters: {},
  })
  await configureTestModelBudget(env.base, group.account, {
    entitlementId: openingIdFor(group.namespace),
    workspaceId: group.workspaceId,
    workbench: 'ic',
    model: 'synthetic-director',
    operation: 'text.generate',
  })
  const withoutVision = await analysisRequest(ctx, group, id, {
    source,
    vision: 'hypit-director-only',
    director: 'hypit-director-only',
    language: '',
    speech: '',
    run: 'hypit-no-vision',
  })
  assert.equal(withoutVision.status, 422, withoutVision.text)
  assert.match(withoutVision.text, /HYPIT_VISION_UNAVAILABLE/u)
}

async function checkAnalysis(env: Env, group: Group, id: string, source: Source) {
  const { ctx, analyze, first, profileKey, simulator } = await initialAnalysis(env, group, id, source)
  await checkReplay(analyze, simulator, first)
  await checkModelVersionUpdate(analyze, simulator, group, profileKey)
  await checkLegacySeconds(ctx, group, id, source, simulator)
  await checkVisionRejected(env, ctx, group, id, source)
  const before = simulator.requests.length
  assert.equal(
    simulator.publish(group.namespace, 'hypit-asr', { parameters: { language: { type: 'string' } } }),
    2,
  )
  const changed = await analyze()
  assert.equal(changed.status, 409, changed.text)
  assert.match(changed.text, /HYPIT_SPEECH_CHANGED/u)
  assert.ok(
    !simulator.requests
      .slice(before)
      .some((item) => item.path.startsWith('/v1/speech/') && item.claims?.scope.includes('speech.execute')),
  )
}

function sentTarget(requests: Array<{ body?: unknown }>): unknown {
  for (const item of requests.toReversed()) {
    const messages = (item.body as { input?: { messages?: Array<{ role: string; content: unknown }> } }).input
      ?.messages
    const content = messages?.find((message) => message.role === 'user')?.content
    const text =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.find(
              (part): part is { type: string; text: string } =>
                typeof part === 'object' &&
                part !== null &&
                (part as { type?: unknown }).type === 'text' &&
                typeof (part as { text?: unknown }).text === 'string',
            )?.text
          : undefined
    if (!text) continue
    const parsed = JSON.parse(text) as Record<string, unknown>
    if (Object.hasOwn(parsed, '目标秒数')) return parsed['目标秒数']
  }
  return undefined
}
