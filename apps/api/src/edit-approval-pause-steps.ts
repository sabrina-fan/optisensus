import type { EditApprovalRenderService } from './edit-approval-render.service.js'
import type { EditApprovalHttpScope } from './edit-approval-http-support.js'
import { EditApprovalError } from './edit-approval/errors.js'
import {
  completeSampleApproval,
  completeScreenshotsApproval,
  lockScreenshotSnapshot,
  prepareSampleApproval,
} from './edit-approval/index.js'
import type {
  EditActionResult,
  EditApprovalCheckpointRecord,
  EditApprovalEventDraft,
  EditApprovalStage,
  EditFlowSnapshot,
  LockedScreenshotSnapshot,
  RenderArtifact,
} from './edit-approval/types.js'

export type ResumePlanRun = {
  currentFlow: EditFlowSnapshot
  events: EditApprovalEventDraft[]
  finalArtifact: RenderArtifact | null
  renderedCount: number
}

function invalidSelection(flow: EditFlowSnapshot): EditApprovalError {
  if (flow.state.screenshotMode === 'layouts') {
    return new EditApprovalError('EDIT_APPROVAL_SLOT_INVALID', '请选择 A、B、C 中的一套排版方案。')
  }
  return new EditApprovalError(
    'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID',
    '参考模式必须确认当前分析中的 3 个不同关键帧。',
  )
}

function screenshotFromCheckpoint(
  flow: EditFlowSnapshot,
  checkpoint: EditApprovalCheckpointRecord,
  actorUserId: string,
  now: string,
): LockedScreenshotSnapshot {
  const selection = checkpoint.selection
  if (!selection) throw invalidSelection(flow)
  if (flow.state.screenshotMode === 'layouts') {
    if (!selection.slot) throw invalidSelection(flow)
    return lockScreenshotSnapshot(flow, { version: flow.version, slot: selection.slot }, actorUserId, now)
  }
  if (!selection.frameIndices) throw invalidSelection(flow)
  return lockScreenshotSnapshot(
    flow,
    { version: flow.version, frameIndices: [...selection.frameIndices] },
    actorUserId,
    now,
  )
}

async function screenshotStep(
  render: EditApprovalRenderService,
  scope: EditApprovalHttpScope,
  flow: EditFlowSnapshot,
  checkpoint: EditApprovalCheckpointRecord,
  now: string,
): Promise<EditActionResult> {
  const snapshot = screenshotFromCheckpoint(flow, checkpoint, scope.userId, now)
  const artifact = await render.renderArtifact(scope, flow, snapshot, 'sample', {
    userId: scope.userId,
  })
  return completeScreenshotsApproval(flow, snapshot, artifact, scope.userId, now)
}

async function sampleStep(
  render: EditApprovalRenderService,
  scope: EditApprovalHttpScope,
  flow: EditFlowSnapshot,
  now: string,
): Promise<{ result: EditActionResult; artifact: RenderArtifact }> {
  const approval = prepareSampleApproval(flow, { version: flow.version }, scope.userId, now)
  const snapshot = flow.state.screenshotSnapshot
  if (!snapshot) throw invalidSelection(flow)
  const artifact = await render.renderArtifact(scope, flow, snapshot, 'final', {
    userId: scope.userId,
    approval: { approvalId: approval.id, approvedByUserId: scope.userId },
  })
  const result = completeSampleApproval(flow, approval, artifact, scope.userId, now)
  return { result, artifact }
}

export async function runResumePlan(input: {
  render: EditApprovalRenderService
  scope: EditApprovalHttpScope
  flow: EditFlowSnapshot
  checkpoint: EditApprovalCheckpointRecord
  plan: readonly EditApprovalStage[]
  now: string
}): Promise<ResumePlanRun> {
  let currentFlow = input.flow
  const events: EditApprovalEventDraft[] = []
  let finalArtifact: RenderArtifact | null = null
  let renderedCount = 0
  for (const step of input.plan) {
    if (step === 'screenshots') {
      const result = await screenshotStep(input.render, input.scope, currentFlow, input.checkpoint, input.now)
      events.push(result.event)
      currentFlow = result.flow
      renderedCount += 1
    }
    if (step === 'sample') {
      const stepResult = await sampleStep(input.render, input.scope, currentFlow, input.now)
      events.push(stepResult.result.event)
      currentFlow = stepResult.result.flow
      finalArtifact = stepResult.artifact
      renderedCount += 1
    }
  }
  return { currentFlow, events, finalArtifact, renderedCount }
}
