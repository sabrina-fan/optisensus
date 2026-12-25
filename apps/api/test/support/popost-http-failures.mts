import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  createPopostProject,
  createPopostTarget,
  errorOf,
  fetchPlaybackBytes,
  popostRequest,
  sampleSpec,
  seedMixMedia,
  seedSpeechProfile,
  speechRequestsOf,
  type PopostRenderView,
  type PopostSpecInput,
  type PopostTarget,
  type SeededMedia,
} from './popost-http-flow.mts'
import { makeSyntheticMp4, readZipEntries, seedPlatformVersion, sha256Hex } from './popost-fixtures.mts'

type RenderResult = { status: string; reused: boolean; render: PopostRenderView }
type ListResult = { status: string; renders: PopostRenderView[] }

function singleSceneSpec(input: {
  heading: string
  body: string
  visualVersionId?: string
  audioVersionId?: string
  voiceEnabled?: boolean
  seconds?: number
}): PopostSpecInput {
  return sampleSpec({
    voiceEnabled: input.voiceEnabled ?? false,
    scenes: [
      {
        heading: input.heading,
        body: input.body,
        narration: null,
        seconds: input.seconds ?? 1,
        visualVersionId: input.visualVersionId ?? null,
        audioVersionId: input.audioVersionId ?? null,
      },
    ],
  })
}

function writeGrantCount(env: ApiHttpTestEnvironment): number {
  return env.platform.requests.filter(
    (entry) => entry.method === 'POST' && entry.pathname === '/v1/storage/write-grants',
  ).length
}

async function failedRecord(
  ctx: PermissionContext,
  target: PopostTarget,
  popostId: string,
  requestKey: string,
): Promise<PopostRenderView> {
  const listed = await popostRequest(ctx, target, 'GET', `/projects/${popostId}/renders`)
  const body = listed.body as ListResult
  assert.equal(listed.status, 200, listed.text)
  const found = body.renders.find((item) => item.requestKey === requestKey)
  assert.ok(found, `缺少失败记录 ${requestKey}`)
  assert.equal(found.status, 'failed')
  assert.equal(found.attempt, 1)
  assert.equal(found.outputVersionId, null)
  assert.equal(found.outputSha256, null)
  assert.equal(found.outputBytes, null)
  assert.equal(found.fileName, null)
  assert.equal(found.contentType, null)
  assert.equal(found.playback, undefined)
  assert.ok(found.manifest && Object.keys(found.manifest).length > 0)
  assert.equal(found.manifest.kind, found.kind)
  assert.equal(found.manifest.engine, found.engine)
  return found
}

async function assertFontFailure(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
): Promise<void> {
  const project = await createPopostProject(ctx, target, {
    requestKey: 'font-project',
    name: '缺字体工程',
    spec: {
      ...singleSceneSpec({ heading: '字体探针', body: '缺字体不得发布' }),
      fontFamily: 'Comic Sans MS',
    },
  })
  const popostId = project.project.popostId
  const before = writeGrantCount(env)
  errorOf(
    await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, { requestKey: 'font-fail' }),
    422,
    'POPOST_FONT_UNAVAILABLE',
  )
  const failed = await failedRecord(ctx, target, popostId, 'font-fail')
  assert.equal(failed.errorCode, 'POPOST_FONT_UNAVAILABLE')
  assert.match(String(failed.errorMessage), /字体未获准用于渲染/u)
  assert.equal(writeGrantCount(env), before)
  errorOf(
    await popostRequest(
      ctx,
      target,
      'POST',
      `/projects/${popostId}/renders/${failed.renderId}/download-grants`,
      {},
    ),
    409,
    'POPOST_RENDER_NOT_READY',
  )
}

async function assertBadMediaFailure(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
): Promise<void> {
  const badVisual = 'av_pp_fail_bad_visual'
  seedPlatformVersion(env.platform, target.group.namespace, {
    versionId: badVisual,
    bytes: Buffer.from('not-an-image'),
    contentType: 'image/png',
    fileName: 'bad.png',
  })
  const project = await createPopostProject(ctx, target, {
    requestKey: 'bad-media-project',
    name: '损坏素材工程',
    spec: singleSceneSpec({ heading: '坏图', body: '无法解码', visualVersionId: badVisual }),
  })
  const popostId = project.project.popostId
  const before = writeGrantCount(env)
  errorOf(
    await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, { requestKey: 'bad-media' }),
    422,
    'POPOST_MEDIA_INVALID',
  )
  const failed = await failedRecord(ctx, target, popostId, 'bad-media')
  assert.equal(failed.errorCode, 'POPOST_MEDIA_INVALID')
  assert.equal(writeGrantCount(env), before)
}

async function assertShortVideoFailure(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
): Promise<void> {
  const shortVideo = 'av_pp_fail_short_video'
  seedPlatformVersion(env.platform, target.group.namespace, {
    versionId: shortVideo,
    bytes: makeSyntheticMp4({ width: 180, height: 320, seconds: 0.5, color: 'green' }),
    contentType: 'video/mp4',
    fileName: 'short.mp4',
  })
  const project = await createPopostProject(ctx, target, {
    requestKey: 'short-video-project',
    name: '短视频工程',
    spec: singleSceneSpec({
      heading: '短视频',
      body: '视频不够长',
      visualVersionId: shortVideo,
      seconds: 2,
    }),
  })
  const popostId = project.project.popostId
  const response = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
    requestKey: 'short-fail',
  })
  errorOf(response, 422, 'POPOST_MEDIA_TOO_SHORT')
  const failed = await failedRecord(ctx, target, popostId, 'short-fail')
  assert.equal(failed.errorMessage, '第 1 段视频短于所需的 2.0 秒，请缩短分镜或更换素材')
}

async function assertVoiceFailureAndRetry(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
  media: SeededMedia,
): Promise<void> {
  const project = await createPopostProject(ctx, target, {
    requestKey: 'voice-fail-project',
    name: '音色不可用工程',
    spec: singleSceneSpec({
      heading: '收束',
      body: '第二镜自动旁白',
      voiceEnabled: true,
      seconds: 1,
    }),
  })
  const popostId = project.project.popostId
  const beforeSpeech = speechRequestsOf(env.modelsSimulator!).length
  const beforeWrites = writeGrantCount(env)
  env.modelsSimulator!.failNextSpeech(403, 'SPEECH_VOICE_UNAVAILABLE')
  errorOf(
    await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, { requestKey: 'voice-fail' }),
    403,
    'POPOST_VOICE_UNAVAILABLE',
  )
  const failed = await failedRecord(ctx, target, popostId, 'voice-fail')
  assert.equal(failed.errorCode, 'POPOST_VOICE_UNAVAILABLE')
  assert.equal(writeGrantCount(env), beforeWrites)
  assert.equal(speechRequestsOf(env.modelsSimulator!).slice(beforeSpeech).length, 1)
  const retry = await popostRequest(
    ctx,
    target,
    'POST',
    `/projects/${popostId}/renders/${failed.renderId}/retry`,
    {},
  )
  assert.equal(retry.status, 200, retry.text)
  const render = (retry.body as RenderResult).render
  assert.equal(render.renderId, failed.renderId)
  assert.equal(render.status, 'succeeded')
  assert.equal(render.attempt, 2)
  assert.equal(render.errorCode, null)
  assert.equal(render.snapshotDigest, failed.snapshotDigest)
  assert.equal(render.planDigest, failed.planDigest)
  assert.equal(render.requestKey, 'voice-fail')
  assert.match(String(render.outputVersionId), /^av_/u)
  const bytes = await fetchPlaybackBytes(render, 'application/zip')
  const retrySpeech = speechRequestsOf(env.modelsSimulator!).slice(beforeSpeech)
  assert.equal(retrySpeech.length, 2)
  assert.deepEqual(retrySpeech[1]?.synthesis, {
    text: '收束。第二镜自动旁白',
    voice: 'authorized-voice-a',
  })
  assert.equal(sha256Hex(bytes), render.outputSha256)
  assert.ok(env.platform.activeHolds(String(render.outputVersionId)).includes(`popost:${render.renderId}`))
  assertSynthesizedManifest(bytes, media)
}

function assertSynthesizedManifest(bytes: Buffer, media: SeededMedia): void {
  const manifest = JSON.parse(readZipEntries(bytes).get('manifest.json')!.toString('utf8')) as {
    scenes: { voiceSource: string; audio: { sourceVersionId: string } }[]
  }
  assert.equal(manifest.scenes[0]?.voiceSource, 'synthesized')
  assert.equal(manifest.scenes[0]?.audio.sourceVersionId, media.synthVersionId)
}

async function retryPlatformFailure(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
  popostId: string,
): Promise<PopostRenderView> {
  const before = writeGrantCount(env)
  env.platform.failNext('writeComplete', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  errorOf(
    await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
      requestKey: 'platform-fail',
    }),
    502,
    'POPOST_PLATFORM_FAILED',
  )
  const failed = await failedRecord(ctx, target, popostId, 'platform-fail')
  assert.equal(failed.errorCode, 'POPOST_PLATFORM_FAILED')
  assert.equal(writeGrantCount(env), before + 1)
  const retry = await popostRequest(
    ctx,
    target,
    'POST',
    `/projects/${popostId}/renders/${failed.renderId}/retry`,
    {},
  )
  assert.equal(retry.status, 200, retry.text)
  const render = (retry.body as RenderResult).render
  assert.equal(render.renderId, failed.renderId)
  assert.equal(render.status, 'succeeded')
  assert.equal(render.attempt, 2)
  assert.equal(render.errorCode, null)
  const version = env.platform.version(String(render.outputVersionId))
  assert.ok(version)
  assert.equal(version.sha256, render.outputSha256)
  assert.equal(version.byteSize, render.outputBytes)
  assert.equal(version.contentType, 'application/zip')
  assert.equal(version.fileName, render.fileName)
  return render
}

async function assertReplayAndMissing(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: PopostTarget,
  popostId: string,
  render: PopostRenderView,
): Promise<void> {
  const beforeWrites = writeGrantCount(env)
  const beforeSpeech = speechRequestsOf(env.modelsSimulator!).length
  const replayResponse = await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
    requestKey: 'platform-fail',
  })
  assert.equal(replayResponse.status, 200, replayResponse.text)
  const replay = replayResponse.body as RenderResult
  assert.equal(replay.reused, true)
  assert.equal(replay.render.renderId, render.renderId)
  assert.equal(writeGrantCount(env), beforeWrites)
  assert.equal(speechRequestsOf(env.modelsSimulator!).length, beforeSpeech)
  errorOf(
    await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {
      requestKey: 'platform-fail',
      engine: 'internal-popost',
    }),
    409,
    'POPOST_RENDER_REQUEST_CONFLICT',
  )
  errorOf(
    await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders`, {}),
    400,
    'POPOST_INVALID_INPUT',
  )
  errorOf(
    await popostRequest(ctx, target, 'POST', `/projects/${popostId}/renders/missing-render/retry`, {}),
    404,
    'POPOST_RENDER_NOT_FOUND',
  )
  errorOf(
    await popostRequest(
      ctx,
      target,
      'POST',
      `/projects/${popostId}/renders/missing-render/download-grants`,
      {},
    ),
    404,
    'POPOST_RENDER_NOT_FOUND',
  )
  errorOf(
    await popostRequest(ctx, target, 'GET', `/projects/${popostId}/renders/missing-render`),
    404,
    'POPOST_RENDER_NOT_FOUND',
  )
}

export async function runPopostFailuresScenario(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  label: string,
): Promise<void> {
  const fontTarget = await createPopostTarget(ctx, `${label}-font`)
  await assertFontFailure(env, ctx, fontTarget)
  await assertBadMediaFailure(env, ctx, fontTarget)
  await assertShortVideoFailure(env, ctx, fontTarget)
  const voiceTarget = await createPopostTarget(ctx, `${label}-voice`)
  seedSpeechProfile(env.modelsSimulator!, voiceTarget)
  const media = seedMixMedia(env, env.modelsSimulator!, voiceTarget, `${label}-voice`)
  await assertVoiceFailureAndRetry(env, ctx, voiceTarget, media)
  const platformTarget = await createPopostTarget(ctx, `${label}-platform`)
  const created = await createPopostProject(ctx, platformTarget, {
    requestKey: 'platform-project',
    name: '平台失败工程',
    spec: singleSceneSpec({ heading: '平台故障', body: '无素材渲染' }),
  })
  const render = await retryPlatformFailure(env, ctx, platformTarget, created.project.popostId)
  await assertReplayAndMissing(env, ctx, platformTarget, created.project.popostId, render)
}
