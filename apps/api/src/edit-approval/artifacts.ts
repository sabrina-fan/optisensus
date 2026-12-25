import { EditApprovalError } from './errors.ts'
import type {
  EditFlowSnapshot,
  LockedScreenshotSnapshot,
  RenderArtifact,
  RenderVerificationSummary,
} from './types.ts'

function renderFailed(message: string): EditApprovalError {
  return new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', message)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '未知错误'
}

function assertArtifactVerification(artifact: RenderArtifact, kind: 'sample' | 'final'): void {
  if (!artifact.verification.ok || artifact.verification.failures.length > 0) {
    throw renderFailed(`${kind === 'sample' ? '样片' : '成片'}渲染结果未通过核对`)
  }
}

function assertArtifactMatches(
  flow: EditFlowSnapshot,
  snapshot: LockedScreenshotSnapshot,
  artifact: RenderArtifact,
  actorUserId: string,
): void {
  if (artifact.snapshotDigest !== flow.state.binding.animationSnapshotDigest) {
    throw renderFailed('渲染结果与当前动画快照不一致')
  }
  if (artifact.screenshotSnapshotDigest !== snapshot.digest) {
    throw renderFailed('渲染结果与锁定的截图快照不一致')
  }
  if (artifact.actorUserId !== actorUserId) {
    throw renderFailed('渲染操作人与当前确认人不一致')
  }
}

function assertArtifactApprovalBinding(
  artifact: RenderArtifact,
  actorUserId: string,
  options: { kind: 'sample' | 'final'; approvalId?: string },
): void {
  if (options.kind === 'final') {
    const bound = artifact.approvalId === options.approvalId && artifact.approvedByUserId === actorUserId
    if (!bound) throw renderFailed('成片未绑定当前样片确认记录')
    return
  }
  if (artifact.approvalId !== null || artifact.approvedByUserId !== null) {
    throw renderFailed('样片不能携带成片确认信息')
  }
}

export function checkedRenderArtifact(
  flow: EditFlowSnapshot,
  snapshot: LockedScreenshotSnapshot,
  artifact: RenderArtifact,
  actorUserId: string,
  options: { kind: 'sample' | 'final'; approvalId?: string },
): RenderArtifact {
  assertArtifactVerification(artifact, options.kind)
  if (artifact.flowVersion !== flow.version) {
    throw new EditApprovalError(
      'EDIT_APPROVAL_VERSION_MISMATCH',
      '版本已更新，请查看左边的最新结果后再确认。',
    )
  }
  assertArtifactMatches(flow, snapshot, artifact, actorUserId)
  assertArtifactApprovalBinding(artifact, actorUserId, options)
  return artifact
}

function verificationSummaryOf(
  checks: Record<string, boolean>,
  failures: string[],
): RenderVerificationSummary {
  const values = Object.values(checks)
  const passed = values.filter(Boolean).length
  return {
    ok: failures.length === 0 && passed === values.length,
    passed,
    total: values.length,
    failures: [...failures],
  }
}

export function renderError(error: unknown): EditApprovalError {
  if (error instanceof EditApprovalError) return error
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : 'UNKNOWN'
  return renderFailed(`渲染服务失败（${code}）：${errorMessage(error)}`)
}

export function renderPlaybackError(error: unknown): EditApprovalError {
  if (error instanceof EditApprovalError) return error
  return new EditApprovalError('EDIT_APPROVAL_PLAYBACK_UNAVAILABLE', '播放授权暂不可用，请刷新后重试。')
}

export type RenderOutcomeLike = {
  id: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  fileName: string
  manifest: {
    output: { width: number; height: number; fps: number; frames: number; durationSeconds?: number }
  }
  verification: { ok: boolean; checks: Record<string, boolean>; failures: string[] }
  createdAt: string
}

export function artifactFromRender(
  record: RenderOutcomeLike,
  input: {
    snapshotDigest: string
    screenshotSnapshotDigest: string
    flowVersion: number
    actorUserId: string
    approvalId: string | null
    approvedByUserId: string | null
  },
): RenderArtifact {
  const output = record.manifest.output
  return {
    renderId: record.id,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: record.outputBytes,
    fileName: record.fileName,
    width: output.width,
    height: output.height,
    fps: output.fps,
    frames: output.frames,
    durationSeconds: output.durationSeconds ?? output.frames / Math.max(1, output.fps),
    verification: verificationSummaryOf(record.verification.checks, record.verification.failures),
    snapshotDigest: input.snapshotDigest,
    screenshotSnapshotDigest: input.screenshotSnapshotDigest,
    flowVersion: input.flowVersion,
    actorUserId: input.actorUserId,
    createdAt: record.createdAt,
    approvalId: input.approvalId,
    approvedByUserId: input.approvedByUserId,
  }
}
