import type {
  EditApprovalDetail,
  EditApprovalEvent,
  EditApprovalOptions,
  EditApprovalRecord,
  EditApprovalStage,
  EditApprovalStageName,
  EditApprovalStatus,
  EditCandidate,
  EditFlowAction,
  EditFrameCandidate,
  EditRenderArtifact,
  EditScreenshotMode,
  EditApprovalSummary,
  EditVerification,
} from './edit-approval-types.ts'

export {
  parseEditApprovalDetailPayload,
  parseEditApprovalFlowListPayload,
  parseEditApprovalOptionsPayload,
} from './edit-approval-parsers.ts'

export function editStageLabel(stage: EditApprovalStage): string {
  if (stage === 'screenshots') return '截图确认'
  if (stage === 'sample') return '样片确认'
  return '成片已生成'
}

export function editStageNameLabel(stage: EditApprovalStageName): string {
  return stage === 'screenshots' ? '截图' : '样片'
}

export function editModeLabel(mode: EditScreenshotMode): string {
  return mode === 'layouts' ? '排版布局' : '参考片关键帧'
}

export function approvalStatusLabel(status: EditApprovalStatus): string {
  if (status === 'active') return '有效'
  if (status === 'invalidated') return '已失效'
  if (status === 'revoked') return '已撤销'
  return '已退回'
}

export function approvalDecisionLabel(decision: EditApprovalRecord['decision']): string {
  return decision === 'approved' ? '确认通过' : '退回'
}

export function eventActionLabel(action: EditFlowAction): string {
  if (action === 'create') return '创建流程'
  if (action === 'rechoose') return '换三套'
  if (action === 'revise') return '更换版本'
  if (action === 'approve') return '阶段确认'
  if (action === 'reject') return '退回'
  return '撤销确认'
}

export function shortEditDigest(value: string | null | undefined): string {
  if (!value) return '—'
  return value.length > 12 ? `${value.slice(0, 12)}…` : value
}

export function editSecondsLabel(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—'
  return `${seconds.toFixed(2)} 秒`
}

export function editByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function editTimestamp(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toISOString().replace('T', ' ').slice(0, 19)
}

export function verificationLabel(verification: EditVerification): string {
  if (verification.ok && verification.failures.length === 0) {
    return `核对通过（${verification.passed}/${verification.total} 项）`
  }
  const failed = verification.failures.length > 0 ? verification.failures.join('、') : '未通过'
  return `核对未通过：${failed}`
}

export function editRationalSeconds(raw: string): number {
  const parts = raw.split('/')
  const numerator = Number(parts[0])
  const denominator = parts.length > 1 ? Number(parts[1]) : 1
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return 0
  return numerator / denominator
}

export function candidateLabel(candidate: EditCandidate): string {
  if (candidate.kind === 'layout') return `${candidate.slot} · ${candidate.name}`
  return `帧 ${candidate.index + 1} · ${editSecondsLabel(editRationalSeconds(candidate.actualSeconds))}`
}

export function frameCandidateIndices(frames: readonly EditFrameCandidate[]): number[] {
  return [...new Set(frames.map((frame) => frame.index))]
}

export function candidateFrameSelection(
  candidates: readonly EditCandidate[],
  fallbackFrames: readonly EditFrameCandidate[],
): number[] {
  const frames = candidates.filter((entry): entry is EditFrameCandidate => entry.kind === 'frame')
  const picked = frames.length > 0 ? frames : fallbackFrames.slice(0, 3)
  return frameCandidateIndices(picked).slice(0, 3)
}

export function canSubmitSample(detail: EditApprovalDetail): boolean {
  return detail.stage === 'sample'
}

export function canRevoke(detail: EditApprovalDetail): boolean {
  return detail.approvals.some((entry) => entry.status === 'active')
}

export function defaultCreateSelection(options: EditApprovalOptions): {
  snapshotId: string
  proposalId: string
} {
  const snapshot = options.snapshots.at(-1)
  const proposal =
    options.proposals.find((entry) => entry.isActive && entry.matchesCurrentSource) ??
    options.proposals.find((entry) => entry.matchesCurrentSource) ??
    options.proposals.at(-1)
  return { snapshotId: snapshot?.animationSnapshotId ?? '', proposalId: proposal?.proposalId ?? '' }
}

export function defaultReviseSelection(detail: EditApprovalDetail): {
  snapshotId: string
  proposalId: string
} {
  return { snapshotId: detail.animationSnapshotId, proposalId: detail.proposalId }
}

export function activeApprovalOf(
  detail: EditApprovalDetail,
  stage: EditApprovalStageName,
): EditApprovalRecord | undefined {
  return detail.approvals.find((entry) => entry.stage === stage && entry.status === 'active')
}

export function artifactSummary(artifact: EditRenderArtifact): string {
  return `${artifact.fileName} · ${editByteSize(artifact.outputBytes)} · ${artifact.width}×${artifact.height} @ ${artifact.fps}fps · ${artifact.frames} 帧 · ${editSecondsLabel(artifact.durationSeconds)}`
}

function rechooseEventText(detail: EditApprovalEvent['detail']): string {
  const round = detail.layoutRound
  return typeof round === 'number' ? `切换到第 ${round + 1} 轮候选` : '更换候选方案'
}

function reviseEventText(detail: EditApprovalEvent['detail']): string {
  const previous = detail.previousAnimationSnapshotId
  const next = detail.animationSnapshotId
  if (typeof previous === 'string' && typeof next === 'string') {
    return `快照 ${shortEditDigest(previous)} → ${shortEditDigest(next)}`
  }
  return '绑定输入已更新'
}

export function eventDetailText(event: EditApprovalEvent): string {
  if (event.action === 'rechoose') return rechooseEventText(event.detail)
  if (event.action === 'revise') return reviseEventText(event.detail)
  if (event.action === 'approve') {
    return event.stage === 'sample' ? '样片确认后生成成片' : '截图确认并生成样片'
  }
  if (event.action === 'reject' || event.action === 'revoke') return event.reason ?? '未填写原因'
  return '初始化审批流程'
}

export function editApprovalSummaryOf(detail: EditApprovalDetail): EditApprovalSummary {
  return {
    editId: detail.editId,
    title: detail.title,
    stage: detail.stage,
    version: detail.version,
    screenshotMode: detail.screenshotMode,
    animationSnapshotId: detail.animationSnapshotId,
    animationSnapshotDigest: detail.animationSnapshotDigest,
    animationTitle: detail.animationTitle,
    proposalId: detail.proposalId,
    proposalRevision: detail.proposalRevision,
    proposalBindingKey: detail.proposalBindingKey,
    proposalTitle: detail.proposalTitle,
    sampleOutputSha256: detail.sampleOutputSha256,
    finalOutputSha256: detail.finalOutputSha256,
    finalRenderId: detail.finalRenderId,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
    createdByUserId: detail.createdByUserId,
    updatedByUserId: detail.updatedByUserId,
  }
}
