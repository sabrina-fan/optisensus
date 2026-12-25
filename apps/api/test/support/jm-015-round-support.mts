import assert from 'node:assert/strict'
import { databaseAdminUrl } from '@optisensus/database'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { ApiResponse } from './identity-http-client.mts'
import { taskOf } from './jm-http-flow.mts'
import {
  LINE,
  readSegmentState,
  setupSegmentBase,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import { composeFinalOk, taskVersionOf, uploadReviewedClip } from './jm-014-composition-fixtures.mts'
import { syntheticClip } from './jm-014-composition-media.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  draftViewOf,
  editPrompt,
  readTask,
  saveDraft,
  type Jm015Base,
  type RoundHistoryView,
} from './jm-015-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'

export type RoundResponse = {
  status: 'ok'
  unchanged: boolean
  task: JmTaskView
  rounds: RoundHistoryView[]
}

export type HistorySetup = {
  base: Jm015Base
  segmentBase: SegmentBase
  task: JmTaskView
  compositionVersionId: string
  compositionFileName: string
  segmentSha: string[]
}

export function roundBaseOf(
  ctx: PermissionContext,
  env: ApiHttpTestEnvironment,
  segmentBase: SegmentBase,
): Jm015Base {
  return {
    ctx,
    group: segmentBase.group,
    project: segmentBase.project,
    platform: env.platform,
    mediaSimulator: env.simulator!,
    simulator: env.modelsSimulator!,
    adminUrl: databaseAdminUrl(env.container.adminUrl, env.space.database),
  }
}

export async function setupHistoryTask(
  ctx: PermissionContext,
  env: ApiHttpTestEnvironment,
): Promise<HistorySetup> {
  const segmentBase = await setupSegmentBase(ctx, env.platform, env.modelsSimulator!, 'jm-015-round', {
    segments: [{ text: LINE }, { text: LINE }],
    spent: 120,
    taskOverrides: { name: '历史轮次合成任务', budget: 600, speed: 4 },
  })
  const base = roundBaseOf(ctx, env, segmentBase)
  await uploadReviewedClip(segmentBase, 0, syntheticClip({ color: 'red', seconds: 4 }), '第01段.mp4')
  await uploadReviewedClip(segmentBase, 1, syntheticClip({ color: 'blue', seconds: 4 }), '第02段.mp4')
  const composed = await composeFinalOk(segmentBase, {
    expectedVersion: await taskVersionOf(segmentBase),
    licenseAuthorized: true,
    watermarkErase: false,
  })
  let task = await readTask(base, segmentBase.task.id)
  task = taskOf(
    await editPrompt(base, task.id, {
      expectedVersion: task.version,
      edits: [{ index: 2, text: '第二轮手改提示词' }],
    }),
    200,
  )
  const segmentState = await readSegmentState(segmentBase)
  const segmentSha = segmentState.segments.map((segment) => {
    const active = segment.versions.find((version) => version.versionId === segment.activeVersionId)
    assert.ok(active)
    return active.sha256
  })
  return {
    base,
    segmentBase,
    task,
    compositionVersionId: composed.composition.output.versionId,
    compositionFileName: composed.composition.output.fileName,
    segmentSha,
  }
}

export async function saveRoundOneDraft(base: Jm015Base, taskId: string): Promise<void> {
  const saved = draftViewOf(
    await saveDraft(base, taskId, {
      task: taskId,
      version: 1,
      baseline: 'round-one-baseline',
      snapshot: { script: '第一轮未保存草稿' },
      checkpoint: 'round-one-draft',
      edited_at: 2000,
    }),
  )
  assert.equal(saved?.round_key, 'r1')
}

export function restartPayload(
  task: JmTaskView,
  requestKey: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id: task.id,
    confirmed: true,
    mode: 'reuse',
    request_key: requestKey,
    expectedVersion: task.version,
    name: '新一轮历史任务',
    budget: 600,
    segments: [
      { text: LINE, duration: 6 },
      { text: LINE, duration: 5 },
    ],
    ...overrides,
  }
}

export function roundResponseOf(response: ApiResponse, status = 200): RoundResponse {
  assert.equal(response.status, status, `重新制作响应异常: ${response.text}`)
  const body = response.body as RoundResponse
  assert.equal(body.status, 'ok')
  assert.ok(body.task)
  return body
}
