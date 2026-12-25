import assert from 'node:assert/strict'
import {
  createAnimationTarget,
  createAnimationTemplate,
  uploadAnimationImage,
  type AnimationAssetRef,
  type AnimationSnapshotView,
} from './animation-http-flow.mts'
import { createSnapshotFrom } from './animation-http-scenarios.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'
import type { ProposalView } from './reference-http-asserts.mts'
import { referenceRequest } from './reference-http-flow.mts'
import type { TemplateVersionView } from './template-http-client.mts'

export type EditApprovalTarget = { group: SyntheticGroup; project: ProjectIdentity }

export type PlaybackView = {
  url: string
  method: string
  expiresAt: string
  purpose: string
  versionId: string
}

export type LayoutCandidateView = {
  kind: 'layout'
  id: string
  slot: 'A' | 'B' | 'C'
  layoutKey: string
  name: string
  family: string
  description: string
  palette: string[]
  typography: string
  motionNotes: string[]
  variant: number
}

export type FrameCandidateView = {
  kind: 'frame'
  id: string
  index: number
  fraction: number
  requestedSeconds: string
  pointSeconds: string
  actualSeconds: string
  versionId: string
  fileName: string
  sha256: string
  byteSize: number
  width: number
  height: number
  range: { startSeconds: number; endSeconds: number }
  playback?: PlaybackView
}

export type EditCandidateView = LayoutCandidateView | FrameCandidateView

export type EditArtifactView = {
  renderId: string
  outputVersionId: string
  outputSha256: string
  outputBytes: number
  fileName: string
  width: number
  height: number
  fps: number
  frames: number
  durationSeconds: number
  verification: { ok: boolean; passed: number; total: number; failures: string[] }
  snapshotDigest: string
  screenshotSnapshotDigest: string
  flowVersion: number
  actorUserId: string
  createdAt: string
  approvalId: string | null
  approvedByUserId: string | null
  playback?: PlaybackView
}

export type EditApprovalRecordView = {
  id: string
  stage: 'screenshots' | 'sample'
  decision: 'approved' | 'rejected'
  version: number
  actorUserId: string
  decidedAt: string
  snapshotDigest: string | null
  sampleRenderId: string | null
  sampleOutputSha256: string | null
  reason: string | null
  status: 'active' | 'invalidated' | 'revoked' | 'rejected'
  invalidatedAt: string | null
  invalidatedByUserId: string | null
  invalidationReason: string | null
  invalidatedAtVersion: number | null
}

export type EditEventView = {
  eventId: string
  flowVersion: number
  stage: 'flow' | 'screenshots' | 'sample' | 'final'
  action: 'create' | 'rechoose' | 'revise' | 'approve' | 'reject' | 'revoke'
  outcome: 'recorded' | 'approved' | 'rejected' | 'revoked'
  actorUserId: string
  reason: string | null
  snapshotDigest: string | null
  sampleRenderId: string | null
  finalRenderId: string | null
  detail: Record<string, unknown>
  createdAt: string
}

export type EditApprovalView = {
  editId: string
  title: string
  stage: 'screenshots' | 'sample' | 'final'
  version: number
  screenshotMode: 'layouts' | 'reference'
  animationSnapshotId: string
  animationSnapshotDigest: string
  animationTitle: string
  proposalId: string
  proposalRevision: number
  proposalBindingKey: string
  proposalTitle: string
  sampleOutputSha256: string | null
  finalOutputSha256: string | null
  finalRenderId: string | null
  binding: {
    animationSnapshotId: string
    animationSnapshotDigest: string
    animationTitle: string
    proposalId: string
    proposalRevision: number
    proposalBindingKey: string
    proposalTitle: string
    proposalKind: 'layouts' | 'reference'
    proposalLayoutKey: string
    analysisId: string | null
    referenceInterval: { startSeconds: number; endSeconds: number } | null
    referenceSource: {
      assetId: string
      versionId: string
      fileName: string
      sha256: string
      durationSeconds: string
    } | null
  }
  timeline: { width: number; height: number; fps: number; frames: number; durationSeconds: number }
  sampleRange: { startSeconds: number; endSeconds: number; startFrame: number; endFrame: number }
  candidates: EditCandidateView[]
  referenceFrames: FrameCandidateView[]
  referenceFrameCount: number
  layoutRound: number
  seenCount: number
  screenshotSnapshot: {
    mode: 'layouts' | 'reference'
    approvedVersion: number
    digest: string
    layout: LayoutCandidateView | null
    frames: FrameCandidateView[]
  } | null
  approvals: EditApprovalRecordView[]
  sample: EditArtifactView | null
  final: EditArtifactView | null
  events: EditEventView[]
  createdAt: string
  updatedAt: string
  createdByUserId: string
  updatedByUserId: string
}

export type EditApprovalOptions = {
  snapshots: {
    animationSnapshotId: string
    title: string
    snapshotDigest: string
    timeline: { width: number; height: number; fps: number; frames: number; durationSeconds: number }
    createdAt: string
  }[]
  proposals: {
    proposalId: string
    title: string
    kind: 'layouts' | 'reference'
    revision: number
    layoutKey: string
    bindingKey: string
    analysisId: string | null
    matchesCurrentSource: boolean
    isActive: boolean
    createdAt: string
  }[]
  state: { kind: 'no-reference' | 'reference'; bindingKey: string; activeProposalId: string | null }
}

export type EditApprovalFixture = {
  target: EditApprovalTarget
  asset: AnimationAssetRef
  template: TemplateVersionView
  snapshot: AnimationSnapshotView
  secondSnapshot: AnimationSnapshotView
  proposalId: string
}

export function editApprovalPath(
  group: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>,
  projectId: string,
  suffix = '',
): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/edits${suffix}`
}

export function editRequest(
  ctx: PermissionContext,
  target: EditApprovalTarget,
  suffix = '',
  options: { method?: string; cookie?: string | null; body?: unknown } = {},
): Promise<ApiResponse> {
  const cookie = options.cookie === undefined ? target.group.account.cookie : options.cookie
  return ctx.client.request(editApprovalPath(target.group, target.project.id, suffix), {
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(cookie === null || cookie === undefined ? {} : { cookie }),
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

export function assertEditError(response: ApiResponse, status: number, code: string): void {
  assert.equal(response.status, status, `状态码不符: ${response.text}`)
  const body = response.body as { code?: unknown; message?: unknown }
  assert.equal(body.code, code, response.text)
  assert.equal(typeof body.message, 'string')
  assert.ok((body.message as string).length > 0)
}

function bodyOf(response: ApiResponse, status: number): Record<string, unknown> {
  assert.equal(response.status, status, response.text)
  const body = response.body as Record<string, unknown>
  assert.equal(body.status, 'ok', response.text)
  return body
}

export function editOf(response: ApiResponse, status = 200): EditApprovalView {
  return bodyOf(response, status).edit as EditApprovalView
}

export function editsOf(response: ApiResponse): EditApprovalView[] {
  return bodyOf(response, 200).edits as EditApprovalView[]
}

export function optionsOf(response: ApiResponse): EditApprovalOptions {
  return bodyOf(response, 200).options as EditApprovalOptions
}

export async function createEditTarget(ctx: PermissionContext, label: string): Promise<EditApprovalTarget> {
  const target = await createAnimationTarget(ctx, label)
  return { group: target.group, project: target.project }
}

export async function createLayoutProposalFor(
  ctx: PermissionContext,
  target: EditApprovalTarget,
  layoutKey: string,
  requestKey: string,
): Promise<string> {
  const response = await referenceRequest(ctx, target, 'POST', '/layout-proposals', {
    layoutKey,
    requestKey,
  })
  assert.equal(response.status, 201, response.text)
  const proposal = (response.body as { proposal: ProposalView }).proposal
  const activated = await referenceRequest(
    ctx,
    target,
    'POST',
    `/proposals/${proposal.proposalId}/activate`,
    {},
  )
  assert.equal(activated.status, 200, activated.text)
  return proposal.proposalId
}

export async function createEditFixture(ctx: PermissionContext, label: string): Promise<EditApprovalFixture> {
  const target = await createEditTarget(ctx, label)
  const asset = await uploadAnimationImage(ctx, target)
  const template = await createAnimationTemplate(ctx, target.group, '审批动画标题')
  const snapshot = await createSnapshotFrom(ctx, target, asset, template)
  const secondSnapshot = await createSnapshotFrom(ctx, target, asset, template, {
    width: 160,
    height: 90,
    fps: 2,
    frames: 4,
  })
  const proposalId = await createLayoutProposalFor(ctx, target, 'index-board', `layout-${label}`)
  return { target, asset, template, snapshot, secondSnapshot, proposalId }
}

export async function createLayoutFlow(
  ctx: PermissionContext,
  target: EditApprovalTarget,
  snapshotId: string,
  proposalId: string,
): Promise<EditApprovalView> {
  const response = await editRequest(ctx, target, '', {
    method: 'POST',
    body: { animationSnapshotId: snapshotId, proposalId },
  })
  return editOf(response, 201)
}

export async function approveStage(
  ctx: PermissionContext,
  target: EditApprovalTarget,
  editId: string,
  body: Record<string, unknown>,
  cookie?: string,
): Promise<ApiResponse> {
  return editRequest(ctx, target, `/${editId}/approvals`, {
    method: 'POST',
    body,
    ...(cookie === undefined ? {} : { cookie }),
  })
}
