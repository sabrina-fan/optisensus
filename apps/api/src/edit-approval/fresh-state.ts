import { initialCandidates, sampleRangeOf } from './candidates.ts'
import { EditApprovalError } from './errors.ts'
import type {
  ApprovalRecord,
  CreateFlowInput,
  EditApprovalEventDraft,
  EditApprovalState,
  EditBinding,
  EditEventStage,
  EditFlowAction,
  EditFlowOutcome,
  EditScreenshotMode,
  LayoutSeed,
  ReferenceFrameRef,
} from './types.ts'

function invalid(message: string): EditApprovalError {
  return new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', message)
}

function cloneSeed(seed: LayoutSeed | null): LayoutSeed | null {
  if (!seed) return null
  return {
    layoutKey: seed.layoutKey,
    title: seed.title,
    palette: [...seed.palette],
    typography: seed.typography,
    motionNotes: [...seed.motionNotes],
  }
}

function cloneFrame(frame: ReferenceFrameRef): ReferenceFrameRef {
  return { ...frame }
}

function cloneBinding(binding: EditBinding): EditBinding {
  return {
    ...binding,
    referenceInterval: binding.referenceInterval
      ? {
          startSeconds: binding.referenceInterval.startSeconds,
          endSeconds: binding.referenceInterval.endSeconds,
        }
      : null,
    referenceSource: binding.referenceSource ? { ...binding.referenceSource } : null,
  }
}

function timelineValid(input: CreateFlowInput): boolean {
  const timeline = input.timeline
  return (
    Number.isInteger(timeline.width) &&
    timeline.width > 0 &&
    Number.isInteger(timeline.height) &&
    timeline.height > 0 &&
    Number.isInteger(timeline.fps) &&
    timeline.fps > 0 &&
    Number.isInteger(timeline.frames) &&
    timeline.frames > 0 &&
    Number.isFinite(timeline.durationSeconds) &&
    timeline.durationSeconds > 0
  )
}

function referenceInputValid(input: CreateFlowInput): boolean {
  const interval = input.binding.referenceInterval
  if (!interval || !(interval.startSeconds >= 0) || !(interval.endSeconds > interval.startSeconds)) {
    return false
  }
  if (input.referenceFrames.length < 3) return false
  const indices = new Set(input.referenceFrames.map((entry) => entry.index))
  return indices.size === input.referenceFrames.length
}

function validateInput(input: CreateFlowInput): void {
  if (!timelineValid(input)) throw invalid('动画时间线不合法')
  if (input.binding.proposalKind === 'layouts') {
    if (!input.layoutSeed) throw invalid('缺少排版种子')
    return
  }
  if (!referenceInputValid(input)) throw invalid('参考片关键帧或分析区间不合法')
}

function modeOf(binding: EditBinding): EditScreenshotMode {
  return binding.proposalKind === 'layouts' ? 'layouts' : 'reference'
}

export function freshStateFromInput(input: CreateFlowInput, approvals: ApprovalRecord[]): EditApprovalState {
  validateInput(input)
  const binding = cloneBinding(input.binding)
  const layoutSeed = cloneSeed(input.layoutSeed)
  const referenceFrames = input.referenceFrames.map(cloneFrame)
  const mode = modeOf(binding)
  const candidates = initialCandidates(
    mode,
    layoutSeed,
    referenceFrames,
    binding.referenceInterval
      ? {
          startSeconds: binding.referenceInterval.startSeconds,
          endSeconds: binding.referenceInterval.endSeconds,
        }
      : null,
  )
  return {
    formatVersion: 1,
    title: input.title,
    screenshotMode: mode,
    binding,
    timeline: { ...input.timeline },
    sampleRange: binding.original?.sampleRange ?? sampleRangeOf(input.timeline),
    layoutSeed,
    referenceFrames,
    candidates: candidates.candidates,
    seen: candidates.seen,
    layoutRound: candidates.layoutRound,
    screenshotSnapshot: null,
    approvals,
    sample: null,
    final: null,
  }
}

export type EventDraftInput = {
  flowVersion: number
  stage: EditEventStage
  action: EditFlowAction
  outcome: EditFlowOutcome
  actorUserId: string
  now: string
  reason?: string | null
  snapshotDigest?: string | null
  sampleRenderId?: string | null
  finalRenderId?: string | null
  detail?: Record<string, unknown>
}

export function eventDraft(input: EventDraftInput): EditApprovalEventDraft {
  return {
    flowVersion: input.flowVersion,
    stage: input.stage,
    action: input.action,
    outcome: input.outcome,
    actorUserId: input.actorUserId,
    reason: input.reason ?? null,
    snapshotDigest: input.snapshotDigest ?? null,
    sampleRenderId: input.sampleRenderId ?? null,
    finalRenderId: input.finalRenderId ?? null,
    detail: input.detail ?? {},
    createdAt: input.now,
  }
}

export function requireCreateTitle(title: string): string {
  const trimmed = title.trim()
  if (trimmed.length === 0 || trimmed.length > 160) throw invalid('审批标题不合法')
  return trimmed
}
