import { digestOf } from './digest.ts'
import { frameCandidateOf } from './candidates.ts'
import { assertFlowVersion } from './approvals.ts'
import { EditApprovalError } from './errors.ts'
import type {
  EditFlowSnapshot,
  EditScreenshotMode,
  FrameCandidate,
  LockedScreenshotDraft,
  LockedScreenshotSnapshot,
  ReferenceFrameRef,
  ScreenshotSelectionInput,
} from './types.ts'

const SLOTS: readonly ('A' | 'B' | 'C')[] = ['A', 'B', 'C']
const MIME_REFERENCE = '参考模式必须恰好确认 3 个不同关键帧'

function validSlot(slot: string | undefined): slot is 'A' | 'B' | 'C' {
  return slot !== undefined && SLOTS.includes(slot as 'A' | 'B' | 'C')
}

export function validateReferenceSelection(
  candidates: FrameCandidate[],
  expectedRange: { startSeconds: number; endSeconds: number },
): void {
  if (candidates.length !== 3) {
    throw new EditApprovalError('EDIT_APPROVAL_REFERENCE_FRAMES_INVALID', MIME_REFERENCE)
  }
  const unique = (values: (string | number)[]): boolean => new Set(values).size === 3
  const distinct =
    unique(candidates.map((entry) => entry.index)) &&
    unique(candidates.map((entry) => entry.id)) &&
    unique(candidates.map((entry) => entry.versionId))
  if (!distinct) {
    throw new EditApprovalError('EDIT_APPROVAL_REFERENCE_FRAMES_INVALID', MIME_REFERENCE)
  }
  const sameRange = candidates.every(
    (entry) =>
      entry.range.startSeconds === expectedRange.startSeconds &&
      entry.range.endSeconds === expectedRange.endSeconds,
  )
  if (!sameRange) {
    throw new EditApprovalError(
      'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID',
      '参考模式关键帧必须来自同一分析区间。',
    )
  }
}

function lockedDraft(
  flow: EditFlowSnapshot,
  actorUserId: string,
  now: string,
  layout: LockedScreenshotDraft['layout'],
  frames: FrameCandidate[],
): LockedScreenshotDraft {
  const state = flow.state
  return {
    formatVersion: 1,
    ...(state.manualFrames ? { manualFrames: state.manualFrames } : {}),
    mode: state.screenshotMode,
    approvedVersion: flow.version,
    lockedAt: now,
    actorUserId,
    binding: state.binding,
    timeline: state.timeline,
    sampleRange: state.sampleRange,
    layout,
    frames,
  }
}

export function digestWithoutSnapshot(snapshot: LockedScreenshotSnapshot): string {
  const { digest: _digest, ...draft } = snapshot
  return digestOf(draft)
}

function layoutSnapshot(
  flow: EditFlowSnapshot,
  input: ScreenshotSelectionInput,
  actorUserId: string,
  now: string,
): LockedScreenshotDraft {
  const slot = input.slot
  if (!validSlot(slot)) {
    throw new EditApprovalError('EDIT_APPROVAL_SLOT_INVALID', '请选择 A、B、C 中的一套排版方案。')
  }
  const candidate = flow.state.candidates.find((entry) => entry.kind === 'layout' && entry.slot === slot)
  if (!candidate || candidate.kind !== 'layout') {
    throw new EditApprovalError('EDIT_APPROVAL_SLOT_INVALID', '请选择 A、B、C 中的一套排版方案。')
  }
  return lockedDraft(flow, actorUserId, now, candidate, [])
}

function frameRefsFor(
  state: EditFlowSnapshot['state'],
  input: ScreenshotSelectionInput,
): ReferenceFrameRef[] | null {
  const indices = input.frameIndices
  if (indices === undefined) {
    const current = state.candidates.filter((entry): entry is FrameCandidate => entry.kind === 'frame')
    return current.length === 3 ? current : null
  }
  if (indices.length !== 3 || new Set(indices).size !== 3) return null
  const picked: ReferenceFrameRef[] = []
  for (const index of indices) {
    if (!Number.isInteger(index)) return null
    const frame = state.referenceFrames.find((entry) => entry.index === index)
    if (!frame) return null
    picked.push(frame)
  }
  return picked
}

function referenceSnapshot(
  flow: EditFlowSnapshot,
  input: ScreenshotSelectionInput,
  actorUserId: string,
  now: string,
): LockedScreenshotDraft {
  const state = flow.state
  const interval = state.binding.referenceInterval
  if (!interval) {
    throw new EditApprovalError('EDIT_APPROVAL_INVALID_INPUT', '缺少参考片分析区间')
  }
  const refs = frameRefsFor(state, input)
  if (!refs) {
    throw new EditApprovalError(
      'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID',
      '参考模式必须确认当前分析中的 3 个不同关键帧。',
    )
  }
  const explicit = input.frameIndices !== undefined
  const frames = explicit
    ? refs.map((ref) => frameCandidateOf(ref, interval)).sort((left, right) => left.index - right.index)
    : (refs as FrameCandidate[])
  validateReferenceSelection(frames, interval)
  return lockedDraft(flow, actorUserId, now, null, frames)
}

function checkLockStage(flow: EditFlowSnapshot): void {
  if (flow.stage === 'final') {
    throw new EditApprovalError('EDIT_APPROVAL_ALREADY_FINAL', '当前样片已经生成过成片。')
  }
  if (flow.stage !== 'screenshots') {
    throw new EditApprovalError('EDIT_APPROVAL_STAGE_INVALID', '当前阶段正在确认样片，不能重复确认截图。')
  }
}

export function lockScreenshotSnapshot(
  flow: EditFlowSnapshot,
  input: ScreenshotSelectionInput,
  actorUserId: string,
  now: string,
): LockedScreenshotSnapshot {
  assertFlowVersion(flow, input.version)
  checkLockStage(flow)
  const mode: EditScreenshotMode = flow.state.screenshotMode
  const draft =
    mode === 'layouts'
      ? layoutSnapshot(flow, input, actorUserId, now)
      : referenceSnapshot(flow, input, actorUserId, now)
  return { ...draft, digest: digestOf(draft) }
}
