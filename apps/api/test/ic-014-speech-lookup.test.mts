import assert from 'node:assert/strict'
import { speechEndpoint } from './support/ic-speech-lookup.mts'
import { test, type TestContext } from 'node:test'
import { startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import { startPlatformGateway } from './support/platform-gateway.mts'
import {
  createPopostProject,
  createPopostTarget,
  popostContext,
  popostRequest,
  sampleSpec,
  seedMixMedia,
  seedSpeechProfile,
  type PopostRenderView,
} from './support/popost-http-flow.mts'

async function dropFirstReceipt(t: TestContext, modelUrl: string) {
  const requests: { path: string; body: { context: { traceId: string }; idempotencyKey: string } }[] = []
  let receipt: string | undefined
  const url = await speechEndpoint(t, async (req, res, raw) => {
    const path = req.url ?? ''
    requests.push({ path, body: JSON.parse(raw) as (typeof requests)[number]['body'] })
    if (path.endsWith('/lookup')) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(receipt)
      return
    }
    const response = await fetch(modelUrl + path, {
      method: 'POST',
      headers: {
        authorization: req.headers.authorization ?? '',
        'content-type': 'application/json',
        'x-trace-id': String(req.headers['x-trace-id']),
      },
      body: raw,
    })
    const text = await response.text()
    if (!receipt && response.status === 202) {
      receipt = text
      req.socket.destroy()
      return
    }
    res.writeHead(response.status, { 'content-type': 'application/json' }).end(text)
  })
  return { url, requests, accepted: () => !!receipt }
}

async function startSynthesis(t: TestContext) {
  const extraEnv: Record<string, string> = {
    HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
    OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
    OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    OPTISENSUS_POPOST_APPROVAL: JSON.stringify({
      'internal-popost': {
        approved: true,
        basis: '内部单组织许可验证批准（合成场景自测）',
        evidenceRef: 'ENG-RIGHTS#popost',
        approvedVersion: '4.6.28-compatible',
        singleOrganization: true,
        internalOnly: true,
      },
    }),
  }
  const env = await startApiHttpTestEnvironment({
    batch: 'pplookup',
    label: '合成失联',
    models: true,
    readGrantTtlSeconds: 600,
    extraEnv,
  })
  t.after(() => env.stop())
  const sim = env.modelsSimulator!
  const order = await dropFirstReceipt(t, sim.url)
  const proxy = await startPlatformGateway({
    routes: [
      { prefix: '/v1/speech/syntheses', target: order.url },
      { prefix: '/v1/models/', target: sim.url },
      { prefix: '/v1/usage/', target: sim.url },
    ],
    fallback: env.platform.url,
  })
  t.after(() => proxy.close())
  extraEnv.TC_PLATFORM_BASE_URL = proxy.url
  await env.restart()
  return { env, sim, order }
}

test('IC-014 旁白受理失联后重启换模，撤权拒绝，复权只查原单', { timeout: 90000 }, async (t) => {
  const { env, sim, order } = await startSynthesis(t)
  const ctx = popostContext(env)
  const target = await createPopostTarget(ctx, 'lost')
  seedSpeechProfile(sim, target)
  seedMixMedia(env, sim, target, 'lost')
  const project = await createPopostProject(ctx, target, {
    requestKey: 'voice-plan',
    name: '丢回执',
    spec: sampleSpec({
      scenes: [
        {
          heading: '合成',
          body: '旁白内容',
          narration: null,
          visualVersionId: null,
          audioVersionId: null,
          seconds: 1,
        },
      ],
    }),
  })
  const base = '/projects/' + project.project.popostId
  const lost = await popostRequest(ctx, target, 'POST', base + '/previews', {
    requestKey: 'lost',
    engine: 'internal-popost',
  })
  assert.ok(order.accepted(), lost.text)
  assert.ok(lost.status >= 500, lost.text)
  const listed = await popostRequest(ctx, target, 'GET', base + '/renders')
  const record = (listed.body as { renders: PopostRenderView[] }).renders[0]!
  assert.equal(record.status, 'failed')
  assert.ok(!listed.text.includes(order.requests[0]!.body.idempotencyKey))
  await env.restart()
  const retry = () =>
    popostRequest(popostContext(env), target, 'POST', base + '/renders/' + record.renderId + '/retry', {})
  const ns = target.group.namespace
  sim.publish(ns, 'synthesis-default', { modelId: 'speech-v2' })
  sim.setAuthorization(ns, 'synthesis-default', 'revoked', null)
  const denied = await retry()
  assert.equal(denied.status, 403, denied.text)
  assert.equal(order.requests.length, 1)
  sim.setAuthorization(ns, 'synthesis-default', 'active', null)
  const result = await retry()
  assert.deepEqual(
    order.requests.map((r) => r.path),
    ['/v1/speech/syntheses', '/v1/speech/syntheses/lookup'],
  )
  assert.equal(result.status, 200, result.text)
  const [sent, read] = order.requests.map((r) => r.body)
  assert.deepEqual(read, { ...sent, context: { ...sent!.context, traceId: read!.context.traceId } })
  assert.ok(!result.text.includes(sent!.idempotencyKey))
})
