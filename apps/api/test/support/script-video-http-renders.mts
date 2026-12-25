import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  addScriptVideoMember,
  bodyOf,
  createScriptVideoTarget,
  errorOf,
  scriptVideoRequest,
  type ScriptRenderView,
  type ScriptVideoTarget,
} from './script-video-http-flow.mts'
import { assertArchiveFlow, partialArchiveFlow } from './script-video-http-archives.mts'
import {
  assertSuccessfulRender,
  createRenderCopy,
  fetchPlayback,
  sha256Hex,
} from './script-video-http-render-helpers.mts'

async function replayAndConflict(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  render: ScriptRenderView,
): Promise<void> {
  const writesBefore = env.platform.requests.filter(
    (entry) => entry.method === 'POST' && entry.pathname === '/v1/storage/write-grants',
  ).length
  const replay = bodyOf<{ reused: boolean; render: ScriptRenderView }>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders`, { requestKey: 'render-1' }),
    200,
  )
  assert.equal(replay.reused, true)
  assert.equal(replay.render.renderId, render.renderId)
  const writesAfter = env.platform.requests.filter(
    (entry) => entry.method === 'POST' && entry.pathname === '/v1/storage/write-grants',
  ).length
  assert.equal(writesAfter, writesBefore)
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders`, {
      requestKey: 'render-1',
      extra: true,
    }),
    400,
    'SCRIPT_VIDEO_INVALID_INPUT',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders`, { requestKey: 'bad key' }),
    400,
    'SCRIPT_VIDEO_INVALID_INPUT',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders/${render.renderId}/retry`, {}),
    409,
    'SCRIPT_VIDEO_RENDER_NOT_RETRYABLE',
  )
  const updated = bodyOf<{ copy: { latestVersion: number } }>(
    await scriptVideoRequest(ctx, target, 'PATCH', `/${copyId}`, {
      expectedVersion: 1,
      name: '渲染测试副本二',
    }),
    200,
  )
  assert.equal(updated.copy.latestVersion, 2)
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders`, { requestKey: 'render-1' }),
    409,
    'SCRIPT_VIDEO_RENDER_REQUEST_CONFLICT',
  )
}

async function assertArchiveNotReady(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  renderId: string,
): Promise<void> {
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders/${renderId}/archive`, {}),
    409,
    'SCRIPT_VIDEO_ARCHIVE_NOT_READY',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}/renders/${renderId}/archive`),
    409,
    'SCRIPT_VIDEO_ARCHIVE_NOT_READY',
  )
  errorOf(
    await scriptVideoRequest(
      ctx,
      target,
      'POST',
      `/${copyId}/renders/${renderId}/archive/download-grants`,
      {},
    ),
    409,
    'SCRIPT_VIDEO_ARCHIVE_NOT_READY',
  )
}

async function failureAndRetryFlow(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
): Promise<ScriptRenderView> {
  env.platform.failNext('writeComplete', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders`, { requestKey: 'render-fail' }),
    502,
    'SCRIPT_VIDEO_RENDER_FAILED',
  )
  const list = bodyOf<{ renders: ScriptRenderView[] }>(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}/renders`),
    200,
  )
  const failed = list.renders.find((item) => item.requestKey === 'render-fail')
  assert.ok(failed)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.attempt, 1)
  assert.equal(failed.errorCode, 'SCRIPT_VIDEO_RENDER_FAILED')
  // 上传完成失败发生在渲染与上传之间：隔离渲染已成功但平台版本未登记。
  assert.equal(failed.outputVersionId, null)
  assert.equal(failed.archiveId, null)
  assert.ok(failed.manifest && Object.keys(failed.manifest).length > 0)
  await assertArchiveNotReady(ctx, target, copyId, failed.renderId)
  const retried = bodyOf<{ status: string; render: ScriptRenderView }>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders/${failed.renderId}/retry`, {}),
    200,
  )
  assert.equal(retried.status, 'ok')
  assert.equal(retried.render.renderId, failed.renderId)
  assert.equal(retried.render.status, 'succeeded')
  assert.equal(retried.render.attempt, 2)
  assert.equal(retried.render.errorCode, null)
  assert.ok(retried.render.playback?.url)
  assert.match(String(retried.render.outputVersionId), /^av_/u)
  assert.equal(retried.render.recipeDigest, failed.recipeDigest)
  const bytes = await fetchPlayback(retried.render)
  assert.equal(sha256Hex(bytes), retried.render.outputSha256)
  return retried.render
}

async function assertRenderIsolation(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  renderId: string,
): Promise<void> {
  const memberCookie = await addScriptVideoMember(ctx, target, 'renders-member', 'member')
  errorOf(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}/renders/${renderId}`, undefined, memberCookie),
    404,
    'SCRIPT_VIDEO_RENDER_NOT_FOUND',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}/renders`, undefined, memberCookie),
    404,
    'SCRIPT_VIDEO_COPY_NOT_FOUND',
  )
  errorOf(
    await scriptVideoRequest(
      ctx,
      target,
      'POST',
      `/${copyId}/renders/${renderId}/archive/download-grants`,
      {},
      memberCookie,
    ),
    404,
    'SCRIPT_VIDEO_RENDER_NOT_FOUND',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}/renders/missing-render`),
    404,
    'SCRIPT_VIDEO_RENDER_NOT_FOUND',
  )
  errorOf(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders/missing-render/retry`, {}),
    404,
    'SCRIPT_VIDEO_RENDER_NOT_FOUND',
  )
}

export async function runScriptVideoRendersScenario(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  label: string,
): Promise<void> {
  const target = await createScriptVideoTarget(ctx, label)
  const copy = await createRenderCopy(ctx, target, {
    requestKey: 'render-copy',
    name: '渲染测试副本',
  })
  const copyId = copy.copy.copyId
  const created = bodyOf<{ reused: boolean; render: ScriptRenderView }>(
    await scriptVideoRequest(ctx, target, 'POST', `/${copyId}/renders`, { requestKey: 'render-1' }),
    201,
  )
  assert.equal(created.reused, false)
  const bytes = await assertSuccessfulRender(env, ctx, target, copyId, created.render)
  await replayAndConflict(env, ctx, target, copyId, created.render)
  await assertArchiveFlow(ctx, target, copyId, created.render, bytes)
  await failureAndRetryFlow(env, ctx, target, copyId)
  await partialArchiveFlow(env, ctx, target)
  await assertRenderIsolation(ctx, target, copyId, created.render.renderId)
}
