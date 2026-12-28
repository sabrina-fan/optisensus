import { fundVideo, videoPrice } from './support/ic-video-price.mts'
import { confirmVideos } from './support/script-video-http-videos.mts'
import assert from 'node:assert/strict'
import { connectScriptVideoStore } from '../src/script-video/store.ts'
import type { Mp005Simulator } from './support/mp-005-simulator.mts'
import { modelRequests, modelSubmitBody, taskOf } from './support/script-video-http-model-helpers.mts'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { runScriptVideoCopiesScenario } from './support/script-video-http-copies.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import {
  scriptVideoContext,
  scriptVideoContextOf,
  bodyOf,
  createScriptVideoTarget,
  errorOf,
  scriptVideoRequest,
  seedScriptVideoModels,
  type ScriptDetail,
  type ScriptVideoTarget,
} from './support/script-video-http-flow.mts'
import { runScriptVideoModelsScenario } from './support/script-video-http-models.mts'
import { runScriptVideoRendersScenario } from './support/script-video-http-renders.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'scriptvideo',
    label: '脚本视频 API',
    readGrantTtlSeconds: 600,
    partSizeBytes: 1024 * 1024,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  ctx = scriptVideoContext(env)
})

after(async () => {
  await env?.stop()
})

test('只读示例、预览、个人副本编辑版本、乐观锁与多人隔离', async () => {
  await runScriptVideoCopiesScenario(ctx, 'copies')
})

test('模型配置列表、AI 分镜、自动生成与失败重试、依赖阻断', async () => {
  const harness = await startModelHarness()
  try {
    const modelContext = scriptVideoContextOf({
      base: harness.base,
      space: harness.space,
      output: () => harness.output(),
    })
    await runScriptVideoModelsScenario(harness.simulator, modelContext, 'models', harness.base)
    await verifyGenerationHistory(
      harness.base,
      harness.simulator,
      modelContext,
      harness.space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!,
    )
  } finally {
    await harness.close()
  }
})

test('隔离渲染、播放授权、归档下载与失败重试', async () => {
  await runScriptVideoRendersScenario(env, ctx, 'renders')
})

async function createConcurrently(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  input: Record<string, unknown>,
): Promise<ScriptDetail> {
  const create = () => scriptVideoRequest(ctx, target, 'POST', '', input)
  const responses = await Promise.all([create(), create()])
  const first = bodyOf<ScriptDetail>(
    responses.find((response) => response.status === 201)!,
    201,
  )
  const concurrent = bodyOf<ScriptDetail & { reused: boolean }>(
    responses.find((response) => response.status === 200)!,
    200,
  )
  assert.equal(concurrent.reused, true)
  assert.equal(concurrent.copy.copyId, first.copy.copyId)
  return first
}

async function historyTarget(base: string, ctx: PermissionContext, simulator: Mp005Simulator) {
  const target = await createScriptVideoTarget(ctx, 'history')
  videoPrice(simulator, 'video-default')
  await fundVideo(base, target.group, 'vendor-l-video-v1')
  seedScriptVideoModels(simulator, target)
  return target
}
async function verifyGenerationHistory(
  base: string,
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  projectUrl: string,
): Promise<void> {
  const target = await historyTarget(base, ctx, simulator)

  const before = modelRequests(simulator, 'media.generate').length
  const shootingRequirements = '近景\n原稿：\n台词含“原稿”'
  const original = '竖屏 8 秒\n甲说：“原稿：”\n拍摄要求：保持安静'
  const other = '竖屏 8 秒\n乙说：“出发。”'
  const input = {
    requestKey: 'video-history',
    name: '同画幅同秒数',
    scriptsText: original + '\n---\n' + other,
    settings: {
      autoGenerate: true,
      videoProfileKey: 'video-default',
      shootingRequirements,
      videoGenerateAudio: false,
    },
  }
  const first = await confirmVideos(ctx, target, await createConcurrently(ctx, target, input))
  const { copyId } = first.copy
  const one = taskOf(first, 'video', '01')
  const two = taskOf(first, 'video', '02')
  assert.equal(one.result.durationMs, 8000)
  assert.equal(two.result.durationMs, 8000)
  assert.notEqual(one.result.assetVersionId, two.result.assetVersionId)
  const replacement = '竖屏 8 秒\n甲说：“改稿。”'
  const updatedCopy = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'PATCH', '/' + copyId, {
      expectedVersion: 1,
      scriptsText: replacement,
    }),
    200,
  )
  const next = await confirmVideos(ctx, target, updatedCopy)
  const updated = taskOf(next, 'video', '01')
  assert.equal(updated.status, 'succeeded')
  assert.notEqual(updated.result.assetVersionId, one.result.assetVersionId)
  assert.ok(next.versions.some((v) => v.version === 1 && v.snapshotDigest === first.version.snapshotDigest))
  await verifyCreateReplay(ctx, target, input, next, replacement)
  const requests = modelRequests(simulator, 'media.generate').slice(before)
  assert.equal(requests.length, 3)
  for (const [index, request] of requests.entries()) {
    const params = modelSubmitBody(request).parameters as Record<string, unknown>
    assert.equal(params.generateAudio, false)
    const prompt = params.prompt
    assert.ok(typeof prompt === 'string')
    // IC-017，原版普通视频把两条上游文本按引用顺序加入正文。保留每份原稿内部的换行和同名字段。
    const instruction =
      '根据以下原稿和拍摄要求制作一条完整视频，按节点指定的画幅和时长拍摄。人物只说台词，不念署名、角色标签和动作说明。准确读出数字。'
    assert.equal(
      prompt,
      [instruction, [original, other, replacement][index], shootingRequirements].join('\n\n'),
    )
  }
  await verifyLateFailure(projectUrl, target, first)
}

async function verifyCreateReplay(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  input: Record<string, unknown>,
  next: ScriptDetail,
  replacement: string,
): Promise<void> {
  const replay = bodyOf<ScriptDetail & { reused: boolean }>(
    await scriptVideoRequest(ctx, target, 'POST', '', input),
    200,
  )
  assert.equal(replay.reused, true)
  assert.equal(replay.copy.copyId, next.copy.copyId)
  assert.equal(replay.version.version, 2)
  assert.equal(taskOf(replay, 'video', '01').invocationId, taskOf(next, 'video', '01').invocationId)
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', '', { ...input, scriptsText: replacement }),
    409,
    'SCRIPT_VIDEO_REQUEST_CONFLICT',
  )
}

async function verifyLateFailure(
  projectUrl: string,
  target: ScriptVideoTarget,
  first: ScriptDetail,
): Promise<void> {
  const one = taskOf(first, 'video', '01')
  const copyId = first.copy.copyId
  const store = await connectScriptVideoStore(projectUrl)
  const scope = {
    workbench: 'ic' as const,
    ownerNamespace: target.group.namespace,
    workspaceId: target.group.workspaceId,
    ownerUserId: target.group.account.userId,
    projectId: target.project.id,
  }
  try {
    const late = await store.updateTask(
      scope,
      one.taskId,
      { status: 'failed', result: {} },
      { status: 'pending', attempt: 1 },
    )
    assert.equal(late, null, '迟到的失败不能覆盖已成功的历史任务')
    const history = await store.findTask(scope, copyId, 1, 'video', '01')
    assert.equal(history?.result.assetVersionId, one.result.assetVersionId)
  } finally {
    await store.disconnect()
  }
}
