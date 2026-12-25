import assert from 'node:assert/strict'
import {
  approveStage,
  assertEditError,
  createLayoutProposalFor,
  editOf,
  editRequest,
  type EditApprovalFixture,
  type EditApprovalTarget,
  type EditApprovalView,
  type EditArtifactView,
} from './edit-approval-http-flow.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { errorMessage } from './edit-approval-http-helpers.mts'

function assertLayoutLocked(locked: EditApprovalView): void {
  assert.equal(locked.stage, 'sample')
  assert.equal(locked.version, 2)
  assert.ok(locked.screenshotSnapshot)
  const snapshot = locked.screenshotSnapshot
  assert.equal(snapshot.mode, 'layouts')
  assert.equal(snapshot.approvedVersion, 1)
  assert.ok(snapshot.layout)
  assert.equal(snapshot.layout.slot, 'B')
  assert.equal(snapshot.layout.layoutKey, 'index-board')
  assert.equal(snapshot.frames.length, 0)
  assert.match(snapshot.digest, /^[a-f0-9]{64}$/u)
  assert.equal(locked.final, null)
}

function assertRenderedSample(locked: EditApprovalView): EditArtifactView {
  const sample = locked.sample
  assert.ok(sample)
  assert.ok(locked.screenshotSnapshot)
  assert.equal(sample.width, 160)
  assert.equal(sample.height, 90)
  assert.equal(sample.fps, 2)
  assert.equal(sample.frames, 2)
  assert.equal(sample.durationSeconds, 1)
  assert.equal(sample.fileName.endsWith('.mp4'), true)
  assert.equal(sample.approvalId, null)
  assert.equal(sample.approvedByUserId, null)
  assert.equal(sample.flowVersion, 1)
  assert.equal(sample.verification.ok, true)
  assert.equal(sample.verification.failures.length, 0)
  assert.equal(sample.verification.total, 17)
  assert.equal(sample.verification.passed, 17)
  assert.equal(sample.snapshotDigest, locked.animationSnapshotDigest)
  assert.equal(sample.screenshotSnapshotDigest, locked.screenshotSnapshot.digest)
  assert.equal(sample.actorUserId, locked.createdByUserId)
  assert.ok(sample.playback)
  assert.equal(sample.playback.versionId, sample.outputVersionId)
  assert.ok(sample.playback.url.length > 0)
  return sample
}

function assertScreenshotRecord(locked: EditApprovalView, sample: EditArtifactView): void {
  assert.equal(locked.approvals.length, 1)
  const approval = locked.approvals[0]
  assert.ok(approval)
  assert.ok(locked.screenshotSnapshot)
  assert.equal(approval.stage, 'screenshots')
  assert.equal(approval.decision, 'approved')
  assert.equal(approval.version, 1)
  assert.equal(approval.status, 'active')
  assert.equal(approval.snapshotDigest, locked.screenshotSnapshot.digest)
  assert.equal(approval.sampleRenderId, sample.renderId)
  assert.equal(approval.sampleOutputSha256, sample.outputSha256)
  const event = locked.events.at(-1)
  assert.ok(event)
  assert.equal(event.action, 'approve')
  assert.equal(event.stage, 'screenshots')
  assert.equal(event.flowVersion, 2)
}

export async function assertLayoutScreenshotApproval(
  ctx: PermissionContext,
  target: EditApprovalTarget,
  editId: string,
): Promise<EditApprovalView> {
  const missingSlot = await approveStage(ctx, target, editId, { stage: 'screenshots', version: 1 })
  assertEditError(missingSlot, 422, 'EDIT_APPROVAL_SLOT_INVALID')
  const stale = await approveStage(ctx, target, editId, {
    stage: 'screenshots',
    version: 2,
    slot: 'A',
  })
  assertEditError(stale, 409, 'EDIT_APPROVAL_VERSION_MISMATCH')
  assert.equal(errorMessage(stale), '版本已更新，请查看左边的最新结果后再确认。')
  const locked = editOf(
    await approveStage(ctx, target, editId, { stage: 'screenshots', version: 1, slot: 'B' }),
  )
  assertLayoutLocked(locked)
  const sample = assertRenderedSample(locked)
  assertScreenshotRecord(locked, sample)
  return locked
}

function assertFinalArtifact(approved: EditApprovalView, locked: EditApprovalView): void {
  const final = approved.final
  const lockedSample = locked.sample
  assert.ok(final)
  assert.ok(lockedSample)
  assert.ok(approved.screenshotSnapshot)
  assert.equal(final.approvedByUserId, locked.createdByUserId)
  assert.equal(final.flowVersion, 2)
  assert.equal(final.outputSha256, lockedSample.outputSha256)
  assert.equal(final.verification.ok, true)
  assert.equal(final.verification.passed, 17)
  assert.equal(final.verification.total, 17)
  assert.equal(final.snapshotDigest, approved.animationSnapshotDigest)
  assert.equal(final.screenshotSnapshotDigest, approved.screenshotSnapshot.digest)
  assert.ok(final.playback)
  assert.equal(final.playback.versionId, final.outputVersionId)
  const approvedSample = approved.sample
  assert.ok(approvedSample)
  assert.equal(approvedSample.renderId, lockedSample.renderId)
}

function assertSampleApprovalRecord(approved: EditApprovalView, locked: EditApprovalView): void {
  const lockedSample = locked.sample
  assert.ok(lockedSample)
  assert.equal(approved.approvals.length, 2)
  const sampleApproval = approved.approvals[1]
  assert.ok(sampleApproval)
  assert.ok(approved.screenshotSnapshot)
  assert.equal(sampleApproval.stage, 'sample')
  assert.equal(sampleApproval.decision, 'approved')
  assert.equal(sampleApproval.version, 2)
  assert.equal(sampleApproval.status, 'active')
  assert.equal(sampleApproval.snapshotDigest, approved.screenshotSnapshot.digest)
  assert.equal(sampleApproval.sampleRenderId, lockedSample.renderId)
  const final = approved.final
  assert.ok(final)
  assert.equal(final.approvalId, sampleApproval.id)
  const event = approved.events.at(-1)
  assert.ok(event)
  assert.equal(event.stage, 'sample')
  assert.equal(event.flowVersion, 3)
  assert.equal(event.finalRenderId, final.renderId)
}

async function assertFinalGuards(
  ctx: PermissionContext,
  target: EditApprovalTarget,
  locked: EditApprovalView,
): Promise<void> {
  const repeatSample = await approveStage(ctx, target, locked.editId, { stage: 'sample', version: 3 })
  assertEditError(repeatSample, 409, 'EDIT_APPROVAL_ALREADY_FINAL')
  assert.equal(errorMessage(repeatSample), '当前样片已经生成过成片。')
  const repeatScreenshot = await approveStage(ctx, target, locked.editId, {
    stage: 'screenshots',
    version: 3,
    slot: 'A',
  })
  assertEditError(repeatScreenshot, 409, 'EDIT_APPROVAL_ALREADY_FINAL')
  const oldScreenshot = await approveStage(ctx, target, locked.editId, {
    stage: 'screenshots',
    version: 1,
    slot: 'A',
  })
  assertEditError(oldScreenshot, 409, 'EDIT_APPROVAL_VERSION_MISMATCH')
}

export async function assertLayoutSampleApproval(
  ctx: PermissionContext,
  target: EditApprovalTarget,
  locked: EditApprovalView,
): Promise<EditApprovalView> {
  const wrongStage = await approveStage(ctx, target, locked.editId, {
    stage: 'screenshots',
    version: 2,
    slot: 'A',
  })
  assertEditError(wrongStage, 409, 'EDIT_APPROVAL_STAGE_INVALID')
  const stale = await approveStage(ctx, target, locked.editId, { stage: 'sample', version: 1 })
  assertEditError(stale, 409, 'EDIT_APPROVAL_VERSION_MISMATCH')
  assert.equal(errorMessage(stale), '版本已更新，请查看左边的最新结果后再确认。')
  const approved = editOf(await approveStage(ctx, target, locked.editId, { stage: 'sample', version: 2 }))
  assert.equal(approved.stage, 'final')
  assert.equal(approved.version, 3)
  assertFinalArtifact(approved, locked)
  assertSampleApprovalRecord(approved, locked)
  await assertFinalGuards(ctx, target, locked)
  return approved
}

function assertRevokedState(revoked: EditApprovalView): void {
  assert.equal(revoked.stage, 'screenshots')
  assert.equal(revoked.version, 4)
  assert.equal(revoked.screenshotSnapshot, null)
  assert.equal(revoked.sample, null)
  assert.equal(revoked.final, null)
  assert.equal(revoked.approvals.length, 2)
  assert.ok(revoked.approvals.every((entry) => entry.status === 'revoked'))
  assert.ok(
    revoked.approvals.every(
      (entry) => entry.invalidationReason === '审批人撤回确认' && entry.invalidatedAtVersion === 4,
    ),
  )
  const revokeEvent = revoked.events.at(-1)
  assert.ok(revokeEvent)
  assert.equal(revokeEvent.action, 'revoke')
  assert.equal(revokeEvent.outcome, 'revoked')
  assert.equal(revokeEvent.stage, 'final')
  assert.equal(revokeEvent.reason, '审批人撤回确认')
  assert.equal(revokeEvent.flowVersion, 4)
}

function assertRelockedAndReformed(
  relocked: EditApprovalView,
  reformed: EditApprovalView,
  old: { sampleRenderId: string; finalRenderId: string },
): void {
  assert.equal(relocked.stage, 'sample')
  assert.equal(relocked.version, 5)
  const relockedSample = relocked.sample
  assert.ok(relockedSample)
  assert.notEqual(relockedSample.renderId, old.sampleRenderId)
  assert.equal(relocked.approvals.length, 3)
  assert.equal(relocked.approvals.filter((entry) => entry.status === 'active').length, 1)
  assert.equal(relocked.approvals.filter((entry) => entry.status === 'revoked').length, 2)
  assert.equal(reformed.stage, 'final')
  assert.equal(reformed.version, 6)
  const reformedFinal = reformed.final
  assert.ok(reformedFinal)
  assert.notEqual(reformedFinal.renderId, old.finalRenderId)
  assert.equal(reformedFinal.verification.ok, true)
  assert.equal(reformed.approvals.filter((entry) => entry.status === 'active').length, 2)
}

export async function assertRevokedFlow(
  ctx: PermissionContext,
  target: EditApprovalTarget,
  editId: string,
  old: { sampleRenderId: string; finalRenderId: string },
): Promise<void> {
  const missingReason = await editRequest(ctx, target, `/${editId}/revoke`, {
    method: 'POST',
    body: { version: 3 },
  })
  assertEditError(missingReason, 422, 'EDIT_APPROVAL_REASON_REQUIRED')
  const stale = await editRequest(ctx, target, `/${editId}/revoke`, {
    method: 'POST',
    body: { version: 2, reason: '过期版本撤销' },
  })
  assertEditError(stale, 409, 'EDIT_APPROVAL_VERSION_MISMATCH')
  const revoked = editOf(
    await editRequest(ctx, target, `/${editId}/revoke`, {
      method: 'POST',
      body: { version: 3, reason: '审批人撤回确认' },
    }),
  )
  assertRevokedState(revoked)
  const staleSample = await approveStage(ctx, target, editId, { stage: 'sample', version: 4 })
  assertEditError(staleSample, 409, 'EDIT_APPROVAL_STAGE_INVALID')
  const oldScreenshot = await approveStage(ctx, target, editId, {
    stage: 'screenshots',
    version: 3,
    slot: 'A',
  })
  assertEditError(oldScreenshot, 409, 'EDIT_APPROVAL_VERSION_MISMATCH')
  const noActive = await editRequest(ctx, target, `/${editId}/revoke`, {
    method: 'POST',
    body: { version: 4, reason: '再次撤销' },
  })
  assertEditError(noActive, 409, 'EDIT_APPROVAL_NOT_ACTIVE')
  const relocked = editOf(
    await approveStage(ctx, target, editId, { stage: 'screenshots', version: 4, slot: 'A' }),
  )
  const reformed = editOf(await approveStage(ctx, target, editId, { stage: 'sample', version: 5 }))
  assertRelockedAndReformed(relocked, reformed, old)
}

function assertRevisedBinding(revised: EditApprovalView, fixture: EditApprovalFixture): void {
  assert.equal(revised.stage, 'screenshots')
  assert.equal(revised.version, 3)
  assert.equal(revised.animationSnapshotId, fixture.secondSnapshot.snapshotId)
  assert.equal(revised.animationSnapshotDigest, fixture.secondSnapshot.snapshotDigest)
  assert.equal(revised.binding.animationSnapshotId, fixture.secondSnapshot.snapshotId)
  assert.equal(revised.timeline.frames, 4)
  assert.equal(revised.screenshotSnapshot, null)
  assert.equal(revised.sample, null)
  assert.equal(revised.final, null)
  const invalidated = revised.approvals[0]
  assert.ok(invalidated)
  assert.equal(invalidated.status, 'invalidated')
  assert.equal(invalidated.invalidationReason, '版本已更换')
  assert.equal(invalidated.invalidatedAtVersion, 3)
  const reviseEvent = revised.events.at(-1)
  assert.ok(reviseEvent)
  assert.equal(reviseEvent.action, 'revise')
  assert.equal(reviseEvent.detail.previousAnimationSnapshotId, fixture.snapshot.snapshotId)
  assert.equal(reviseEvent.detail.animationSnapshotId, fixture.secondSnapshot.snapshotId)
}

async function assertRevisedLockCycle(
  ctx: PermissionContext,
  fixture: EditApprovalFixture,
  editId: string,
): Promise<void> {
  const oldSample = await approveStage(ctx, fixture.target, editId, { stage: 'sample', version: 3 })
  assertEditError(oldSample, 409, 'EDIT_APPROVAL_STAGE_INVALID')
  const oldVersion = await approveStage(ctx, fixture.target, editId, {
    stage: 'screenshots',
    version: 2,
    slot: 'A',
  })
  assertEditError(oldVersion, 409, 'EDIT_APPROVAL_VERSION_MISMATCH')
  const locked = editOf(
    await approveStage(ctx, fixture.target, editId, { stage: 'screenshots', version: 3, slot: 'A' }),
  )
  assert.equal(locked.stage, 'sample')
  assert.equal(locked.version, 4)
  const lockedSample = locked.sample
  assert.ok(lockedSample)
  assert.equal(lockedSample.frames, 4)
  assert.equal(lockedSample.snapshotDigest, fixture.secondSnapshot.snapshotDigest)
  assert.ok(locked.screenshotSnapshot)
  assert.equal(locked.screenshotSnapshot.approvedVersion, 3)
  const approved = editOf(await approveStage(ctx, fixture.target, editId, { stage: 'sample', version: 4 }))
  assert.equal(approved.stage, 'final')
  assert.equal(approved.version, 5)
  const final = approved.final
  assert.ok(final)
  assert.equal(final.snapshotDigest, fixture.secondSnapshot.snapshotDigest)
}

async function assertReproposed(
  ctx: PermissionContext,
  fixture: EditApprovalFixture,
  editId: string,
): Promise<void> {
  const proposal2 = await createLayoutProposalFor(ctx, fixture.target, 'stage-dark', 'layout-second')
  const reProposed = editOf(
    await editRequest(ctx, fixture.target, `/${editId}/revise`, {
      method: 'POST',
      body: { version: 5, proposalId: proposal2 },
    }),
  )
  assert.equal(reProposed.stage, 'screenshots')
  assert.equal(reProposed.version, 6)
  assert.equal(reProposed.proposalId, proposal2)
  assert.equal(reProposed.proposalRevision, 1)
  assert.equal(reProposed.proposalTitle, '暗场演示风格提案')
  assert.equal(reProposed.binding.proposalLayoutKey, 'stage-dark')
  assert.ok(reProposed.approvals.every((entry) => entry.status === 'invalidated'))
  const lastApproval = reProposed.approvals.at(-1)
  assert.ok(lastApproval)
  assert.equal(lastApproval.invalidationReason, '版本已更换')
  const lastEvent = reProposed.events.at(-1)
  assert.ok(lastEvent)
  assert.equal(lastEvent.action, 'revise')
}

export async function assertRevisedFlow(
  ctx: PermissionContext,
  fixture: EditApprovalFixture,
  editId: string,
): Promise<void> {
  const noChange = await editRequest(ctx, fixture.target, `/${editId}/revise`, {
    method: 'POST',
    body: {
      version: 2,
      animationSnapshotId: fixture.snapshot.snapshotId,
      proposalId: fixture.proposalId,
    },
  })
  assertEditError(noChange, 422, 'EDIT_APPROVAL_NO_CHANGE')
  const empty = await editRequest(ctx, fixture.target, `/${editId}/revise`, {
    method: 'POST',
    body: { version: 2 },
  })
  assertEditError(empty, 400, 'EDIT_APPROVAL_INVALID_INPUT')
  const stale = await editRequest(ctx, fixture.target, `/${editId}/revise`, {
    method: 'POST',
    body: { version: 1, animationSnapshotId: fixture.secondSnapshot.snapshotId },
  })
  assertEditError(stale, 409, 'EDIT_APPROVAL_VERSION_MISMATCH')
  const revised = editOf(
    await editRequest(ctx, fixture.target, `/${editId}/revise`, {
      method: 'POST',
      body: { version: 2, animationSnapshotId: fixture.secondSnapshot.snapshotId },
    }),
  )
  assertRevisedBinding(revised, fixture)
  await assertRevisedLockCycle(ctx, fixture, editId)
  await assertReproposed(ctx, fixture, editId)
}
