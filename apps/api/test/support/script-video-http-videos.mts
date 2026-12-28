import assert from 'node:assert/strict'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { getAssetDetail, listProjectAssets } from './assets-http-flow.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { modelRequests, modelSubmitBody, taskOf } from './script-video-http-model-helpers.mts'
import {
  bodyOf,
  errorOf,
  SCRIPTS_TWO,
  seedScriptVideoProfile,
  scriptVideoRequest,
  type ScriptDetail,
  type ScriptVideoTarget,
} from './script-video-http-flow.mts'

async function createVideoCopy(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  input: { requestKey: string; name: string; settings: Record<string, unknown> },
): Promise<ScriptDetail> {
  return bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: input.requestKey,
      name: input.name,
      scriptsText: SCRIPTS_TWO,
      rowSettings: [
        { ratio: '9:16', seconds: 4 },
        { ratio: '16:9', seconds: 4 },
      ],
      settings: input.settings,
    }),
    201,
  )
}

function createAutoVideoCopy(ctx: PermissionContext, target: ScriptVideoTarget): Promise<ScriptDetail> {
  return createVideoCopy(ctx, target, {
    requestKey: 'video-auto-ok',
    name: '自动生成成功',
    settings: { aiStoryboard: false, autoGenerate: true, videoProfileKey: 'video-default' },
  })
}

function assertAutoVideoTasks(copy: ScriptDetail): void {
  assert.equal(copy.tasks.length, 2)
  assert.ok(
    copy.tasks.every((task) => task.kind === 'video' && task.status === 'succeeded' && task.attempt === 1),
    JSON.stringify(copy.tasks),
  )
  for (const task of copy.tasks) {
    assert.match(String(task.result.assetId), /^ast_/u)
    assert.match(String(task.result.assetVersionId), /^av_/u)
    assert.match(String(task.result.digest), /^[a-f0-9]{64}$/u)
    assert.equal(task.result.mediaType, 'video/mp4')
    assert.equal(task.result.modelId, 'vendor-l-video-v1')
  }
}

function assertVideoNodes(copy: ScriptDetail): void {
  const videoNodes = copy.preview.nodes.filter((node) => node.role === 'video')
  assert.equal(videoNodes.length, 2)
  for (const node of videoNodes) {
    assert.equal(node.metadata.generationStatus, 'succeeded')
    assert.equal(node.metadata.status, 'success')
    assert.match(String(node.metadata.assetVersionId), /^av_/u)
    assert.equal(node.content, node.metadata.assetVersionId)
  }
  assert.equal(videoNodes[0]?.metadata.size, '720x1280')
  assert.equal(videoNodes[1]?.metadata.size, '1280x720')
}

function assertVideoGenerationBodies(simulator: Mp005Simulator, before: number): void {
  assert.equal(modelRequests(simulator, 'media.generate').length, before + 2)
  const sentBodies = modelRequests(simulator, 'media.generate').slice(-2).map(modelSubmitBody)
  assert.deepEqual(
    sentBodies.map((body) => body.purpose),
    ['media.generate', 'media.generate'],
  )
  for (const [index, body] of sentBodies.entries()) {
    const parameters = body.parameters as Record<string, unknown>
    assert.equal(parameters.durationSec, 4)
    assert.equal(parameters.generateAudio, true)
    assert.ok(String(parameters.prompt).includes(index === 0 ? '你就这么走了？' : '走，我们去散步。'))
  }
  const generations = sentBodies.map(
    (body) => (body.input as { generation: Record<string, unknown> }).generation,
  )
  assert.deepEqual(
    generations.map((generation) => generation.kind),
    ['video', 'video'],
  )
  assert.deepEqual(
    generations.map((generation) => generation.aspectRatio),
    ['9:16', '16:9'],
  )
  assert.ok(
    generations.every(
      (generation) =>
        generation.count === 1 && Array.isArray(generation.references) && generation.references.length === 0,
    ),
  )
}

async function assertRegisteredAssets(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copy: ScriptDetail,
): Promise<void> {
  const listed = await listProjectAssets(ctx, target.group, target.project)
  assert.equal(listed.status, 200, listed.text)
  const assets = (listed.body as { assets: { id: string; currentVersion: Record<string, unknown> | null }[] })
    .assets
  const firstAsset = assets.find((asset) => asset.id === copy.tasks[0]!.result.assetId)
  assert.ok(firstAsset, '生成视频应登记为项目素材')
  assert.equal(firstAsset.currentVersion?.versionId, copy.tasks[0]!.result.assetVersionId)
  assert.equal(firstAsset.currentVersion?.sha256, copy.tasks[0]!.result.digest)
  assert.equal(firstAsset.currentVersion?.contentType, 'video/mp4')
  const detail = await getAssetDetail(
    ctx,
    target.group,
    target.project,
    String(copy.tasks[0]!.result.assetId),
  )
  assert.equal(detail.status, 200, detail.text)
}

export async function confirmVideos(ctx: PermissionContext, target: ScriptVideoTarget, detail: ScriptDetail) {
  let current = detail
  for (const task of detail.tasks.filter((t) => t.kind === 'video' && t.status === 'pending')) {
    const post = (confirmation?: string) =>
      scriptVideoRequest(ctx, target, 'POST', '/' + detail.copy.copyId + '/tasks/retry', {
        taskId: task.taskId,
        version: task.version,
        videoAction: confirmation ? 'confirm' : 'quote',
        confirmation,
      })
    const { quote } = bodyOf<{
      quote: { confirmation: string; estimate: number | null; overrunRisk: boolean }
    }>(await post(), 200)
    assert.equal(quote.overrunRisk, quote.estimate === null)
    errorOf(await post('0'.repeat(64)), 409, 'PRICE_CHANGED')
    current = bodyOf<ScriptDetail>(await post(quote.confirmation), 200)
  }
  return current
}

async function rejectRevokedVideo(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  pending: ScriptDetail,
) {
  const post = (confirmation?: string) =>
    scriptVideoRequest(ctx, target, 'POST', '/' + pending.copy.copyId + '/tasks/retry', {
      version: pending.version.version,
      taskId: pending.tasks[0]!.taskId,
      videoAction: confirmation ? 'confirm' : 'quote',
      confirmation,
    })
  const { quote } = bodyOf<{ quote: { confirmation: string } }>(await post(), 200)
  simulator.setAuthorization(target.group.namespace, 'video-default', 'revoked', null)
  try {
    errorOf(await post(quote.confirmation), 403, 'MODEL_AUTHORIZATION_REVOKED')
  } finally {
    simulator.setAuthorization(target.group.namespace, 'video-default', 'active', null)
  }
}
async function videoGenerationSuccess(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<void> {
  const before = modelRequests(simulator, 'media.generate').length
  const pending = await createAutoVideoCopy(ctx, target)
  assert.deepEqual(
    pending.tasks.map((t) => t.status),
    ['pending', 'pending'],
    JSON.stringify(pending.tasks),
  )
  assert.equal(modelRequests(simulator, 'media.generate').length, before)
  await rejectRevokedVideo(simulator, ctx, target, pending)
  assert.equal(modelRequests(simulator, 'media.generate').length, before)
  const copy = await confirmVideos(ctx, target, pending)
  assertAutoVideoTasks(copy)
  assertVideoNodes(copy)
  assertVideoGenerationBodies(simulator, before)
  await assertRegisteredAssets(ctx, target, copy)
}

async function autoGenerateDependencyAndRetry(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<void> {
  simulator.setProfileEnabled(target.group.namespace, 'storyboard-default', false)
  const videoBefore = modelRequests(simulator, 'media.generate').length
  const created = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'storyboard-video-fail',
      name: '分镜失败阻断视频',
      scriptsText: SCRIPTS_TWO,
      rowSettings: [
        { ratio: '9:16', seconds: 4 },
        { ratio: '16:9', seconds: 4 },
      ],
      settings: {
        aiStoryboard: true,
        autoGenerate: true,
        storyboardProfileKey: 'storyboard-default',
        videoProfileKey: 'video-default',
      },
    }),
    201,
  )
  assert.equal(created.tasks.length, 4)
  assert.ok(created.tasks.every((task) => task.status === 'failed' && task.attempt === 1))
  for (const task of created.tasks.filter((item) => item.kind === 'video')) {
    assert.equal(task.errorCode, 'SCRIPT_VIDEO_STORYBOARD_FAILED')
  }
  assert.equal(modelRequests(simulator, 'media.generate').length, videoBefore)
  simulator.setProfileEnabled(target.group.namespace, 'storyboard-default', true)
  const videoRequestsBeforeRetry = modelRequests(simulator, 'media.generate').length
  const pendingRetry = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', `/${created.copy.copyId}/tasks/retry`, {
      kind: 'storyboard',
    }),
    200,
  )
  const retried = await confirmVideos(ctx, target, pendingRetry)
  assert.equal(retried.tasks.length, 4)
  assert.ok(retried.tasks.every((task) => task.status === 'succeeded'))
  assert.ok(retried.tasks.every((task) => task.attempt === 2))
  assert.equal(modelRequests(simulator, 'media.generate').length, videoRequestsBeforeRetry + 2)
  for (const request of modelRequests(simulator, 'media.generate').slice(videoRequestsBeforeRetry)) {
    const parameters = modelSubmitBody(request).parameters as Record<string, unknown>
    assert.ok(String(parameters.prompt).includes('synthetic:vendor-l-storyboard-v1:v1'))
  }
  const videoTasks = retried.tasks.filter((task) => task.kind === 'video')
  assert.ok(videoTasks.every((task) => typeof task.result.assetVersionId === 'string'))
  const videoNodes = retried.preview.nodes.filter((node) => node.role === 'video')
  assert.ok(videoNodes.every((node) => node.metadata.generationStatus === 'succeeded'))
  const promptNodes = retried.preview.nodes.filter((node) => node.role === 'prompt')
  assert.ok(promptNodes.every((node) => node.content === 'synthetic:vendor-l-storyboard-v1:v1'))
}

function createFailedVideoCopy(ctx: PermissionContext, target: ScriptVideoTarget): Promise<ScriptDetail> {
  return createVideoCopy(ctx, target, {
    requestKey: 'video-auto-fail',
    name: '自动生成失败后重试',
    settings: { aiStoryboard: false, autoGenerate: true, videoProfileKey: 'video-default' },
  })
}

async function retryPartialVideo(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
): Promise<string> {
  const pendingFirst = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/tasks/retry`, {
      version: 1,
      kind: 'video',
      itemKey: '01',
      videoProfileKey: 'video-backup',
    }),
    200,
  )
  const partOne = await confirmVideos(ctx, target, pendingFirst)
  const first = taskOf(partOne, 'video', '01')
  assert.equal(first.status, 'succeeded')
  assert.equal(first.attempt, 2)
  assert.equal(first.profileKey, 'video-backup')
  assert.equal(first.result.modelId, 'vendor-l-video-backup-v1')
  const second = taskOf(partOne, 'video', '02')
  assert.equal(second.status, 'failed')
  assert.equal(second.attempt, 1)
  assert.ok(modelRequests(simulator, 'media.generate').length > 0)
  return String(first.result.invocationId)
}

async function retryCompleteVideo(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  firstInvocation: string,
): Promise<void> {
  const requestsBeforeAll = modelRequests(simulator, 'media.generate').length
  const pendingRemaining = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/tasks/retry`, { kind: 'video' }),
    200,
  )
  const completed = await confirmVideos(ctx, target, pendingRemaining)
  const firstAfter = taskOf(completed, 'video', '01')
  assert.equal(firstAfter.status, 'succeeded')
  assert.equal(firstAfter.attempt, 2)
  assert.equal(firstAfter.result.invocationId, firstInvocation)
  const secondAfter = taskOf(completed, 'video', '02')
  assert.equal(secondAfter.status, 'succeeded')
  assert.equal(secondAfter.attempt, 2)
  assert.equal(modelRequests(simulator, 'media.generate').length, requestsBeforeAll + 1)
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/tasks/retry`, { kind: 'video' }),
    409,
    'SCRIPT_VIDEO_TASK_NOT_RETRYABLE',
  )
}

async function videoFailureRetry(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<void> {
  simulator.setProfileEnabled(target.group.namespace, 'video-default', false)
  const created = await createFailedVideoCopy(ctx, target)
  const copyId = created.copy.copyId
  assert.ok(created.tasks.every((task) => task.status === 'failed' && task.attempt === 1))
  assert.ok(
    created.tasks.every(
      (task) => task.errorCode !== 'SCRIPT_VIDEO_STORYBOARD_FAILED' && typeof task.errorCode === 'string',
    ),
  )
  assert.ok(
    created.preview.nodes
      .filter((node) => node.role === 'video')
      .every((node) => node.metadata.generationStatus === 'failed'),
  )
  simulator.setProfileEnabled(target.group.namespace, 'video-default', true)
  simulator.setProfileEnabled(target.group.namespace, 'video-backup', true)
  const firstInvocation = await retryPartialVideo(simulator, ctx, target, copyId)
  await retryCompleteVideo(simulator, ctx, target, copyId, firstInvocation)
}

export async function runScriptVideoVideosScenario(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<void> {
  await rejectMissingPrompt(simulator, ctx, target)
  await videoGenerationSuccess(simulator, ctx, target)
  await autoGenerateDependencyAndRetry(simulator, ctx, target)
  await videoFailureRetry(simulator, ctx, target)
}

async function rejectMissingPrompt(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<void> {
  for (const key of ['bare', 'timed']) {
    seedScriptVideoProfile(simulator, target.group.namespace, {
      profileKey: key,
      modelId: 'vendor-l-video-v1',
      purpose: 'media.generate',
      parameters:
        key === 'bare' ? {} : { durationSec: { type: 'integer' }, generateAudio: { type: 'boolean' } },
    })
    const before = modelRequests(simulator, 'media.generate').length
    const copy = bodyOf<ScriptDetail>(
      await scriptVideoRequest(ctx, target, 'POST', '', {
        requestKey: 'video-' + key,
        name: '没有原稿参数',
        scriptsText: '竖屏 8 秒\n甲稿\n---\n竖屏 8 秒\n乙稿',
        settings: { autoGenerate: true, videoProfileKey: key },
      }),
      201,
    )
    assert.equal(modelRequests(simulator, 'media.generate').length, before)
    assert.equal(copy.tasks.length, 2)
    for (const task of copy.tasks) {
      assert.equal(task.status, 'failed')
      assert.equal(task.errorCode, 'SCRIPT_VIDEO_PROMPT_UNSUPPORTED')
      assert.equal(task.invocationId, null)
    }
    if (key === 'timed') {
      const results = await Promise.all(
        ['video-default', 'video-backup'].map((videoProfileKey) =>
          scriptVideoRequest(ctx, target, 'POST', '/' + copy.copy.copyId + '/tasks/retry', {
            kind: 'video',
            itemKey: '01',
            videoProfileKey,
          }),
        ),
      )
      const success = results.find((r) => r.status === 200)!
      await confirmVideos(ctx, target, bodyOf<ScriptDetail>(success, 200))
      assert.equal(modelRequests(simulator, 'media.generate').length, before + 1)
      assert.deepEqual(
        results.map((result) => result.status).sort((a, b) => a - b),
        [200, 409],
      )
    }
  }
}
