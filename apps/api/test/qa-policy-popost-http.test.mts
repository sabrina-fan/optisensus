import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import {
  bodyOf,
  createPopostProject,
  createPopostTarget,
  errorOf,
  manifestOf,
  popostContext,
  popostRequest,
  sampleSpec,
  seedMixMedia,
  seedSpeechProfile,
  speechRequestsOf,
  type PopostRenderView,
  type PopostTarget,
} from './support/popost-http-flow.mts'
import type { ApiHttpTestEnvironment as Env } from './support/api-http-test-env.mts'

const approval = JSON.stringify({
  'internal-popost': {
    approved: true,
    basis: '内部单组织许可验证批准（合成场景自测）',
    evidenceRef: 'ENG-RIGHTS#popost',
    approvedVersion: '4.6.28-compatible',
    singleOrganization: true,
    internalOnly: true,
  },
})

type RenderResult = { status: string; reused: boolean; render: PopostRenderView }

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'qapopost',
    label: 'QA 缓存策略场景创作 API',
    models: true,
    readGrantTtlSeconds: 600,
    partSizeBytes: 1024 * 1024,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
      OPTISENSUS_POPOST_APPROVAL: approval,
    },
  })
  ctx = popostContext(env)
})

after(async () => {
  await env?.stop()
})

type PolicyTarget = {
  target: PopostTarget
  popostId: string
  media: ReturnType<typeof seedMixMedia>
  spec: ReturnType<typeof sampleSpec>
}

async function preparePopost(label: string): Promise<PolicyTarget> {
  const simulator = env.modelsSimulator
  assert.ok(simulator)
  const target = await createPopostTarget(ctx, label)
  seedSpeechProfile(simulator, target)
  const media = seedMixMedia(env, simulator, target, label)
  const spec = sampleSpec({
    visualVersionId: media.visualVersionId,
    uploadedAudioVersionId: media.uploadedAudioVersionId,
  })
  const created = await createPopostProject(ctx, target, {
    requestKey: `${label}-project`,
    name: 'QA 缓存策略工程',
    spec,
  })
  return { target, popostId: created.project.popostId, media, spec }
}

async function previewOf(
  current: PolicyTarget,
  requestKey: string,
): Promise<{ render: PopostRenderView; responseText: string }> {
  const response = await popostRequest(
    ctx,
    current.target,
    'POST',
    `/projects/${current.popostId}/previews`,
    { requestKey, engine: 'internal-popost' },
  )
  assert.equal(response.status, 201, response.text)
  for (const secret of ['credentialAlias', 'synthetic-secret', 'privateKey']) {
    assert.ok(!response.text.includes(secret), `预览响应不得泄露 ${secret}`)
  }
  return { render: (response.body as RenderResult).render, responseText: response.text }
}

function speechRequests(envNow: Env): Record<string, unknown>[] {
  return speechRequestsOf(envNow.modelsSimulator!)
}

function synthesisIdOf(render: PopostRenderView): string {
  const scenes = manifestOf(render).scenes as unknown as { audio?: { synthesisId?: string } }[]
  const id = scenes[1]?.audio?.synthesisId
  assert.equal(typeof id, 'string')
  return id as string
}

test('模型配置版本/模型变化后语音结果缓存不命中并提交新请求，不泄露凭据', async () => {
  const base = speechRequests(env).length
  const current = await preparePopost('modelchange')
  const first = await previewOf(current, 'model-1')
  const before = speechRequests(env).slice(base)
  assert.equal(before.length, 1)
  const firstKey = before[0]?.idempotencyKey
  assert.equal(typeof firstKey, 'string')
  const firstSynthesis = synthesisIdOf(first.render)
  env.modelsSimulator!.publish(current.target.group.namespace, 'synthesis-default', {
    modelId: 'vendor-l-speech-v2',
  })
  const second = await previewOf(current, 'model-2')
  const after = speechRequests(env).slice(base)
  assert.equal(after.length, 2)
  assert.notEqual(after[1]?.idempotencyKey, firstKey, '模型配置变化后幂等键必须变化')
  assert.notEqual(synthesisIdOf(second.render), firstSynthesis)
  for (const body of after) {
    assert.ok(!JSON.stringify(body).includes('synthetic-secret'))
    assert.ok(!JSON.stringify(body).includes('credentialAlias'))
  }
})

async function failedRenderOf(current: PolicyTarget, requestKey: string): Promise<PopostRenderView> {
  const listed = await popostRequest(ctx, current.target, 'GET', `/projects/${current.popostId}/renders`)
  const body = listed.body as { renders: PopostRenderView[] }
  const found = body.renders.find((render) => render.requestKey === requestKey)
  assert.ok(found, `缺少渲染记录 ${requestKey}`)
  return found
}

test('授权撤销后不命中旧合成缓存，直接拒绝且不自动转自托管', async () => {
  const base = speechRequests(env).length
  const current = await preparePopost('revoke')
  const first = await previewOf(current, 'revoke-1')
  assert.equal(speechRequests(env).length, base + 1)
  env.modelsSimulator!.setAuthorization(current.target.group.namespace, 'synthesis-default', 'revoked', null)
  const denied = await popostRequest(ctx, current.target, 'POST', `/projects/${current.popostId}/previews`, {
    requestKey: 'revoke-2',
    engine: 'internal-popost',
  })
  errorOf(denied, 403, 'POPOST_VOICE_UNAVAILABLE')
  assert.equal(speechRequests(env).length, base + 1, '授权撤销不得复用缓存或继续提交付费合成')
  const failed = await failedRenderOf(current, 'revoke-2')
  assert.equal(failed.status, 'failed')
  assert.equal(failed.errorCode, 'POPOST_VOICE_UNAVAILABLE')
  assert.equal(failed.outputVersionId, null)
  assert.equal(failed.outputSha256, null)
  assert.ok(!JSON.stringify(failed).includes('synthetic-secret'))
  const firstScenes = manifestOf(first.render).scenes as unknown as { voiceSource?: string }[]
  assert.equal(firstScenes[1]?.voiceSource, 'synthesized')
  assert.ok(!denied.text.includes('synthesized'))
})

test('音色或参数变化后使用新幂等键与授权音色重新合成', async () => {
  const base = speechRequests(env).length
  const current = await preparePopost('voicechange')
  const first = await previewOf(current, 'voice-1')
  const firstKey = speechRequests(env).slice(base)[0]?.idempotencyKey
  const changedSpec = {
    ...current.spec,
    voice: {
      enabled: true,
      voice: 'authorized-voice-b',
      profileKey: 'synthesis-default',
      parameters: { style: 'bright' },
    },
  }
  const patched = await popostRequest(ctx, current.target, 'PATCH', `/projects/${current.popostId}`, {
    expectedVersion: 1,
    spec: changedSpec,
  })
  bodyOf(patched, 200)
  const second = await previewOf(current, 'voice-2')
  const requests = speechRequests(env).slice(base)
  assert.equal(requests.length, 2)
  assert.notEqual(requests[1]?.idempotencyKey, firstKey)
  assert.deepEqual(requests[1]?.synthesis, {
    text: '收束。第二镜自动旁白',
    voice: 'authorized-voice-b',
  })
  assert.notEqual(synthesisIdOf(second.render), synthesisIdOf(first.render))
  const scenes = manifestOf(second.render).scenes as unknown as { audio?: { voice?: string } }[]
  assert.equal(scenes[1]?.audio?.voice, 'authorized-voice-b')
})
