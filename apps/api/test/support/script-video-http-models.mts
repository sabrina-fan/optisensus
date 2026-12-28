import { configureTestModelBudget } from './model-budget-test-api.mts'
import { openingIdFor } from './permissions-http-flow.mts'
import { fundVideo, videoPrice } from './ic-video-price.mts'
import assert from 'node:assert/strict'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { modelRequests, modelSubmitBody, taskOf } from './script-video-http-model-helpers.mts'
import { runScriptVideoVideosScenario } from './script-video-http-videos.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  errorOf,
  SCRIPTS_TWO,
  scriptVideoRequest,
  seedScriptVideoModels,
  seedScriptVideoProfile,
  type ScriptDetail,
  type ScriptVideoTarget,
} from './script-video-http-flow.mts'

type CapabilityProfile = { profileKey: string; modelId: string; purpose: string; provider: string }

async function assertProfileListing(ctx: PermissionContext, target: ScriptVideoTarget): Promise<void> {
  const storyboard = bodyOf<{ profiles: CapabilityProfile[] }>(
    await scriptVideoRequest(ctx, target, 'GET', '/model-profiles?purpose=script.storyboard'),
    200,
  )
  const storyboardProfile = storyboard.profiles.find((item) => item.profileKey === 'storyboard-default')
  assert.ok(storyboardProfile, '应返回已授权的分镜模型')
  assert.equal(storyboardProfile.modelId, 'vendor-l-storyboard-v1')
  assert.equal(storyboardProfile.provider, 'http')
  assert.equal(storyboardProfile.purpose, 'script.storyboard')
  const video = bodyOf<{ profiles: CapabilityProfile[] }>(
    await scriptVideoRequest(ctx, target, 'GET', '/model-profiles?purpose=media.generate'),
    200,
  )
  assert.ok(video.profiles.some((item) => item.profileKey === 'video-default'))
  errorOf(
    await scriptVideoRequest(ctx, target, 'GET', '/model-profiles?purpose=bad%20purpose'),
    400,
    'SCRIPT_VIDEO_INVALID_INPUT',
  )
}

async function assertModelRequired(ctx: PermissionContext, target: ScriptVideoTarget): Promise<void> {
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'ai-missing-profile',
      name: '缺少分镜配置',
      scriptsText: SCRIPTS_TWO,
      settings: { aiStoryboard: true },
    }),
    422,
    'SCRIPT_VIDEO_MODEL_REQUIRED',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'video-missing-profile',
      name: '缺少视频配置',
      scriptsText: SCRIPTS_TWO,
      settings: { autoGenerate: true },
    }),
    422,
    'SCRIPT_VIDEO_MODEL_REQUIRED',
  )
}

async function storyboardSuccess(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<void> {
  const before = modelRequests(simulator, 'script.storyboard').length
  const copy = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'ai-storyboard-ok',
      name: 'AI 分镜成功',
      sourceExampleId: 'pet-four-scripts',
      settings: { aiStoryboard: true, autoGenerate: false, storyboardProfileKey: 'storyboard-default' },
    }),
    201,
  )
  assert.equal(copy.tasks.length, 4)
  assert.ok(copy.tasks.every((task) => task.kind === 'storyboard' && task.status === 'succeeded'))
  for (const task of copy.tasks) {
    assert.equal(task.attempt, 1)
    assert.equal(task.profileKey, 'storyboard-default')
    assert.equal(task.result.promptText, 'synthetic:vendor-l-storyboard-v1:v1')
    assert.equal(task.result.modelId, 'vendor-l-storyboard-v1')
    assert.equal(task.result.provider, 'http')
    assert.equal(typeof task.invocationId, 'string')
    assert.match(task.taskId, /^svt_/u)
  }
  assert.equal(modelRequests(simulator, 'script.storyboard').length, before + 4)
  const promptNodes = copy.preview.nodes.filter((node) => node.role === 'prompt')
  assert.equal(promptNodes.length, 4)
  assert.ok(promptNodes.every((node) => node.content === 'synthetic:vendor-l-storyboard-v1:v1'))
  assert.ok(promptNodes.every((node) => node.metadata.storyboardStatus === 'succeeded'))
  assert.equal(copy.preview.nodeCount, 12)
  assert.equal(copy.preview.edgeCount, 8)
  const sent = modelRequests(simulator, 'script.storyboard').at(-1)
  assert.ok(sent)
  const body = modelSubmitBody(sent)
  assert.equal(body.profileKey, 'storyboard-default')
  assert.equal(typeof body.idempotencyKey, 'string')
  assert.match(String(body.idempotencyKey), /^sv-[\da-f]{60}$/u)
  assert.deepEqual(body.parameters, {})
  const messages = (body.input as { messages: { role: string; content: string }[] }).messages
  assert.equal(messages.length, 2)
  assert.equal(messages[0]?.role, 'system')
  assert.ok(messages[1]?.content.includes('场景：收纳清单'))
}

async function storyboardFailureRetry(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
): Promise<void> {
  simulator.setProfileEnabled(target.group.namespace, 'storyboard-default', false)
  const created = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'ai-storyboard-fail',
      name: 'AI 分镜失败后重试',
      scriptsText: SCRIPTS_TWO,
      rowSettings: [
        { ratio: '9:16', seconds: 8 },
        { ratio: '16:9', seconds: 12 },
      ],
      settings: { aiStoryboard: true, autoGenerate: false, storyboardProfileKey: 'storyboard-default' },
    }),
    201,
  )
  const copyId = created.copy.copyId
  assert.equal(created.tasks.length, 2)
  assert.ok(created.tasks.every((task) => task.status === 'failed' && task.attempt === 1))
  assert.ok(created.tasks.every((task) => typeof task.errorCode === 'string' && task.errorCode.length > 0))

  const partial = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/tasks/retry`, {
      version: 1,
      kind: 'storyboard',
      itemKey: '01',
      storyboardProfileKey: 'storyboard-backup',
    }),
    200,
  )
  const first = taskOf(partial, 'storyboard', '01')
  assert.equal(first.status, 'succeeded')
  assert.equal(first.attempt, 2)
  assert.equal(first.profileKey, 'storyboard-backup')
  assert.equal(first.result.modelId, 'vendor-l-storyboard-backup-v1')
  const second = taskOf(partial, 'storyboard', '02')
  assert.equal(second.status, 'failed')
  assert.equal(second.attempt, 1)

  simulator.setProfileEnabled(target.group.namespace, 'storyboard-default', true)
  const completed = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/tasks/retry`, {
      version: 1,
      kind: 'storyboard',
    }),
    200,
  )
  const firstAfter = taskOf(completed, 'storyboard', '01')
  assert.equal(firstAfter.status, 'succeeded')
  assert.equal(firstAfter.attempt, 2)
  assert.equal(firstAfter.profileKey, 'storyboard-backup')
  assert.equal(firstAfter.taskId, first.taskId)
  const secondAfter = taskOf(completed, 'storyboard', '02')
  assert.equal(secondAfter.status, 'succeeded')
  assert.equal(secondAfter.attempt, 2)
  assert.equal(secondAfter.profileKey, 'storyboard-default')
  await assertStoryboardRetryErrors(ctx, target, copyId)
}

async function assertStoryboardRetryErrors(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
): Promise<void> {
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/tasks/retry`, { kind: 'storyboard' }),
    409,
    'SCRIPT_VIDEO_TASK_NOT_RETRYABLE',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/tasks/retry`, {
      version: 2,
      kind: 'storyboard',
    }),
    409,
    'SCRIPT_VIDEO_VERSION_CONFLICT',
  )
}

export async function runScriptVideoModelsScenario(
  simulator: Mp005Simulator,
  ctx: PermissionContext,
  label: string,
  base: string,
): Promise<void> {
  const target = await createScriptVideoTarget(ctx, label)
  seedScriptVideoModels(simulator, target)
  videoPrice(simulator, 'video-default')
  videoPrice(simulator, 'video-backup', true)
  for (const model of ['vendor-l-storyboard-v1', 'vendor-l-storyboard-backup-v1']) {
    await configureTestModelBudget(base, target.group.account, {
      workspaceId: target.group.workspaceId,
      entitlementId: openingIdFor(target.group.namespace),
      workbench: 'ic',
      operation: 'script.storyboard',
      model,
    })
  }
  await fundVideo(base, target.group, 'vendor-l-video-v1')
  await fundVideo(base, target.group, 'vendor-l-video-backup-v1')
  seedScriptVideoProfile(simulator, target.group.namespace, {
    profileKey: 'storyboard-backup',
    modelId: 'vendor-l-storyboard-backup-v1',
    purpose: 'script.storyboard',
  })
  seedScriptVideoProfile(simulator, target.group.namespace, {
    profileKey: 'video-backup',
    modelId: 'vendor-l-video-backup-v1',
    purpose: 'media.generate',
  })
  await assertProfileListing(ctx, target)
  await assertModelRequired(ctx, target)
  await storyboardSuccess(simulator, ctx, target)
  await storyboardFailureRetry(simulator, ctx, target)
  await runScriptVideoVideosScenario(simulator, ctx, target)
}
