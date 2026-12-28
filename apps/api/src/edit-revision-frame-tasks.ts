import { setTimeout as delay } from 'node:timers/promises'
import type { EditApprovalHttpScope, EditApprovalRoute } from './edit-approval-http-support.js'
import type { RenderArtifact } from './edit-approval/types.js'
import { EditRevisionError } from './edit-revision/errors.js'
import { resolveOutputVersion } from './frame-output-write.js'
import {
  validateOutputForRequest,
  sha256Hex,
  type ExecutionV2,
  type ProbeResultV3,
} from './mp-003-contract.js'
import { mapPreviewTime } from './mp-003-preview.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'
import { validateFrameTiming } from './reference-proposals/interval.js'
import type { ReferenceFramePlan } from './reference-proposals/types.js'
import { visionSeconds } from './reference-proposals/vision-input.js'
import { isTerminalTaskStatus } from './task-records.js'
import type { TaskStore } from './task-store.js'
import type { TaskService } from './task.service.js'
import { parseTaskRequest, type TaskView } from './task-policy.js'

export type CaptureContext = {
  existingOnly: boolean
  scope: EditApprovalHttpScope
  route: EditApprovalRoute
  store: TaskStore
  tasks: TaskService
  platform: PlatformAssetsClient
  artifact: RenderArtifact
  probe: ProbeResultV3
}

export function unavailable(message: string): never {
  throw new EditRevisionError('EDIT_REVISION_FRAME_JOB_UNAVAILABLE', message)
}

export function framePlans(probe: ProbeResultV3, artifact: RenderArtifact, frame?: number) {
  if (frame !== undefined) checkLayoutTiming(probe, artifact, frame)
  const duration = (probe.durationPts * probe.timeBaseNumerator) / probe.timeBaseDenominator
  if (
    !probe.endConfirmed ||
    probe.width !== artifact.width ||
    probe.height !== artifact.height ||
    Math.abs(duration - artifact.durationSeconds) > 0.001
  )
    unavailable('探测结果与当前渲染不一致')
  return [0.12, 0.5, 0.88].map((fraction, index) => {
    const time =
      frame !== undefined && index === 1
        ? Math.ceil((frame * 1000) / artifact.fps) / 1000
        : Math.min(duration * fraction, Math.max(0, duration - 0.08))
    const mapped = mapPreviewTime(probe, visionSeconds(time, 3))
    if (!mapped.ok) unavailable('不能定位当前视频画面')
    const { requestedSeconds, pointSeconds, selection } = mapped
    return {
      index,
      fraction,
      requestedSeconds,
      pointSeconds,
      selection,
      seconds: Number(visionSeconds(time, 2)),
    }
  })
}

const output = { format: 'jpeg', sizing: { mode: 'box', maxWidth: 640, maxHeight: 960 } } as const
const write = { contentType: 'image/jpeg', maxBytes: 700000 } as const

function taskBody(artifact: RenderArtifact, plan: ReferenceFramePlan, intentKey: string, expires: Date) {
  return {
    intentKey,
    contractVersion: '0.2.0',
    taskKind: 'clip_frame',
    operation: 'media.frame',
    source: {
      versionId: artifact.outputVersionId,
      objectVersion: artifact.outputVersionId,
      sha256: artifact.outputSha256,
      byteSize: artifact.outputBytes,
      width: artifact.width,
      height: artifact.height,
      authorizationExpiresAt: expires.toISOString(),
    },
    selection: plan.selection,
    output,
    write,
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
    requiresApproval: false,
  }
}

// 不同改片轮次可以复用同一人、同项目、同一不可变渲染的同一采样点。
async function frameTask(ctx: CaptureContext, plan: ReferenceFramePlan) {
  const { scope, store, artifact, route, tasks } = ctx
  const key =
    'cyrev-frame-' +
    sha256Hex(
      JSON.stringify([
        scope.ownerNamespace,
        scope.workspaceId,
        scope.projectId,
        scope.userId,
        artifact.renderId,
        artifact.outputVersionId,
        plan.index,
        plan.requestedSeconds,
      ]),
    )
  const existing = await store.findIntent(scope, 'media.frame', key)
  if (existing) {
    const saved = await store.findTask(scope, existing)
    if (
      !saved ||
      saved.createdByUserId !== scope.userId ||
      saved.authorizationState !== 'active' ||
      saved.cancelRequested
    )
      unavailable('取帧任务已失效')
    if (ctx.existingOnly && saved.status !== 'succeeded') unavailable('排版预览尚未完成')
    const expected = taskBody(artifact, plan, key, saved.authorizationExpiresAt)
    if (saved.requestDigest !== parseTaskRequest(expected).digest) unavailable('取帧请求与当前画面不符')
    return existing
  }
  if (ctx.existingOnly) unavailable('未找到已授权的排版图')
  const created = await tasks.createTask(route, taskBody(artifact, plan, key, new Date(Date.now() + 300000)))
  return (created.body as { task: TaskView }).task.id
}

async function completedTask(ctx: CaptureContext, plan: ReferenceFramePlan) {
  const id = await frameTask(ctx, plan)
  const deadline = Date.now() + 10000
  do {
    const result = await ctx.tasks.reconcileTask(ctx.route, id)
    const { task } = result.body as { task: TaskView }
    if (task.cancelRequested || task.source.authorizationState !== 'active') unavailable('取帧授权已失效')
    if (task.status === 'succeeded' && task.output) return task.output
    if (isTerminalTaskStatus(task.status)) unavailable('取帧任务失败，未提交改片')
    await delay(100)
  } while (Date.now() < deadline)
  return unavailable('画面仍在准备中，请重试原请求')
}

function checkedOutput(
  raw: unknown,
  artifact: RenderArtifact,
  probe: ProbeResultV3,
  plan: ReferenceFramePlan,
) {
  const request = {
    assetVersionId: artifact.outputVersionId,
    output,
    transfer: { readGrants: [{ objectVersion: artifact.outputVersionId }], writeGrant: write },
  }
  if (validateOutputForRequest(raw, request, probe).length) unavailable('取帧回执与任务不一致')
  const frame = raw as NonNullable<ExecutionV2['output']>
  if (
    frame.byteSize <= 100 ||
    frame.byteSize >= 700000 ||
    validateFrameTiming(probe, plan, frame.actual, frame.frameInterval)
  )
    unavailable('取帧大小或时间不符')
  return frame
}

export async function capture(ctx: CaptureContext, plan: ReferenceFramePlan) {
  const { artifact, scope, platform, probe } = ctx
  const raw = await completedTask(ctx, plan)
  const frame = checkedOutput(raw, artifact, probe, plan)
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  const resolved = await resolveOutputVersion(
    { platform },
    caller,
    { ...frame },
    frame.objectVersion,
    'revision-' + plan.index + '.jpg',
  )
  if (!resolved.ok) unavailable('无法确认取帧图片版本')
  const v = resolved.version
  if (
    v.status !== 'ready' ||
    v.sha256 !== frame.sha256 ||
    v.byteSize !== frame.byteSize ||
    v.contentType !== write.contentType ||
    v.versionId === artifact.outputVersionId
  )
    unavailable('取帧图片版本不符')
  return {
    type: 'image_asset' as const,
    sample: { assetVersionId: v.versionId, digest: v.sha256, mediaType: v.contentType },
  }
}

function checkLayoutTiming(probe: ProbeResultV3, artifact: RenderArtifact, frame: number) {
  if (
    !Number.isSafeInteger(frame) ||
    frame < 0 ||
    frame >= artifact.frames ||
    probe.frameRateNumerator !== artifact.fps * probe.frameRateDenominator
  )
    unavailable('排版帧或帧率与当前动画不符')
}
