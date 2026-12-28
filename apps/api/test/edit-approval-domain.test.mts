import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  completeScreenshotsApproval,
  completeSampleApproval,
  initialEditFlow,
  lockScreenshotSnapshot,
  prepareSampleApproval,
  rejectStage,
  reviseFlow,
  revokeApprovals,
} from '../src/edit-approval/index.ts'
import type {
  ApprovalRecord,
  EditBinding,
  EditFlowSnapshot,
  EditTimeline,
  LayoutCandidate,
  LayoutSeed,
  LockedScreenshotSnapshot,
  RenderArtifact,
} from '../src/edit-approval/index.ts'
import {
  ACTOR,
  LATER,
  NOW,
  expectCode,
  finalArtifact,
  layoutBinding,
  layoutInput,
  layoutSeed,
  runLayoutToFinal,
  sampleArtifact,
} from './support/edit-approval-domain-fixtures.mts'

const nextBinding: EditBinding = {
  ...layoutBinding,
  animationSnapshotId: 'ans_2',
  animationSnapshotDigest: '9'.repeat(64),
  animationTitle: '新版动画快照',
  proposalRevision: 2,
}
const nextTimeline: EditTimeline = { width: 160, height: 90, fps: 2, frames: 8, durationSeconds: 4 }
const nextSeed: LayoutSeed = { ...layoutSeed, palette: ['#111111', '#f4f4f4', '#ff7a00'] }

function assertInitialLayout(created: ReturnType<typeof initialEditFlow>): void {
  assert.equal(created.flow.stage, 'screenshots')
  assert.equal(created.flow.version, 1)
  assert.equal(created.event.action, 'create')
  assert.deepEqual(created.flow.state.sampleRange, {
    startSeconds: 0,
    endSeconds: 10,
    startFrame: 0,
    endFrame: 20,
  })
  const candidates = created.flow.state.candidates
  assert.equal(candidates.length, 3)
  const layouts = candidates.filter((entry): entry is LayoutCandidate => entry.kind === 'layout')
  assert.deepEqual(
    layouts.map((entry) => entry.layoutKey),
    ['atlas-route', 'index-board', 'stage-dark'],
  )
  assert.deepEqual(
    layouts.map((entry) => entry.slot),
    ['A', 'B', 'C'],
  )
  assert.equal(new Set(candidates.map((entry) => entry.id)).size, 3)
}

function assertLockedLayoutSnapshot(snapshot: LockedScreenshotSnapshot): void {
  assert.equal(snapshot.mode, 'layouts')
  assert.equal(snapshot.layout?.layoutKey, 'index-board')
  assert.equal(snapshot.layout?.slot, 'B')
  assert.equal(snapshot.approvedVersion, 1)
  assert.equal(snapshot.actorUserId, ACTOR)
  assert.equal(snapshot.lockedAt, NOW)
  assert.match(snapshot.digest, /^[0-9a-f]{64}$/u)
  assert.deepEqual(snapshot.frames, [])
  assert.deepEqual(snapshot.binding, layoutBinding)
}

function assertAfterScreenshots(
  snapshot: LockedScreenshotSnapshot,
  sample: RenderArtifact,
  afterShots: ReturnType<typeof completeScreenshotsApproval>,
): void {
  assert.equal(afterShots.flow.stage, 'sample')
  assert.equal(afterShots.flow.version, 2)
  assert.deepEqual(afterShots.flow.state.screenshotSnapshot, snapshot)
  assert.deepEqual(afterShots.flow.state.sample, sample)
  assert.equal(afterShots.flow.state.final, null)
  assert.equal(afterShots.event.action, 'approve')
  assert.equal(afterShots.event.outcome, 'approved')
  assert.equal(afterShots.event.stage, 'screenshots')
  assert.equal(afterShots.event.sampleRenderId, sample.renderId)
  const firstApproval = afterShots.flow.state.approvals[0]
  assert.ok(firstApproval)
  assert.equal(firstApproval.stage, 'screenshots')
  assert.equal(firstApproval.version, 1)
  assert.equal(firstApproval.actorUserId, ACTOR)
  assert.equal(firstApproval.snapshotDigest, snapshot.digest)
  assert.equal(firstApproval.status, 'active')
}

function assertSampleApprovalRequest(
  afterShots: ReturnType<typeof completeScreenshotsApproval>,
  sample: RenderArtifact,
  sampleApproval: ApprovalRecord,
): void {
  assert.equal(sampleApproval.stage, 'sample')
  assert.equal(sampleApproval.decision, 'approved')
  assert.equal(sampleApproval.version, 2)
  assert.equal(sampleApproval.actorUserId, ACTOR)
  assert.equal(sampleApproval.snapshotDigest, afterShots.flow.state.screenshotSnapshot?.digest)
  assert.equal(sampleApproval.sampleRenderId, sample.renderId)
  assert.equal(sampleApproval.sampleOutputSha256, sample.outputSha256)
  assert.equal(sampleApproval.status, 'active')
}

function assertCompletedFlow(
  done: ReturnType<typeof completeSampleApproval>,
  final: RenderArtifact,
  sampleApproval: ApprovalRecord,
): void {
  assert.equal(done.flow.stage, 'final')
  assert.equal(done.flow.version, 3)
  assert.deepEqual(done.flow.state.final, final)
  assert.equal(done.flow.state.approvals.length, 2)
  const sampleRecord = done.flow.state.approvals[1]
  assert.ok(sampleRecord)
  assert.equal(sampleRecord.stage, 'sample')
  assert.equal(sampleRecord.status, 'active')
  assert.equal(done.flow.state.final?.approvalId, sampleApproval.id)
  assert.equal(done.flow.state.final?.approvedByUserId, ACTOR)
  assert.equal(done.event.action, 'approve')
  assert.equal(done.event.stage, 'sample')
  assert.equal(done.event.finalRenderId, final.renderId)
}

test('截图确认与样片确认分段推进，记录审核人、版本与锁定快照', () => {
  const created = initialEditFlow(layoutInput(), ACTOR, NOW)
  assertInitialLayout(created)
  const snapshot = lockScreenshotSnapshot(created.flow, { version: 1, slot: 'B' }, ACTOR, NOW)
  assertLockedLayoutSnapshot(snapshot)
  expectCode(
    () => lockScreenshotSnapshot(created.flow, { version: 1, slot: 'D' as 'A' }, ACTOR, NOW),
    'EDIT_APPROVAL_SLOT_INVALID',
  )
  expectCode(
    () => lockScreenshotSnapshot(created.flow, { version: 0, slot: 'A' }, ACTOR, NOW),
    'EDIT_APPROVAL_VERSION_MISMATCH',
    /版本已更新/u,
  )
  const sample = sampleArtifact(created.flow, snapshot)
  expectCode(
    () =>
      completeScreenshotsApproval(
        created.flow,
        snapshot,
        { ...sample, verification: { ok: false, passed: 16, total: 17, failures: ['output'] } },
        ACTOR,
        NOW,
      ),
    'EDIT_APPROVAL_RENDER_FAILED',
  )
  const afterShots = completeScreenshotsApproval(created.flow, snapshot, sample, ACTOR, NOW)
  assertAfterScreenshots(snapshot, sample, afterShots)
  expectCode(
    () => prepareSampleApproval(afterShots.flow, { version: 1 }, ACTOR, NOW),
    'EDIT_APPROVAL_VERSION_MISMATCH',
    /版本已更新，请查看左边的最新结果后再确认。/u,
  )
  expectCode(
    () => lockScreenshotSnapshot(afterShots.flow, { version: 2, slot: 'A' }, ACTOR, NOW),
    'EDIT_APPROVAL_STAGE_INVALID',
  )
  const sampleApproval = prepareSampleApproval(afterShots.flow, { version: 2 }, ACTOR, NOW)
  assertSampleApprovalRequest(afterShots, sample, sampleApproval)
  const final = finalArtifact(afterShots.flow, sampleApproval)
  const done = completeSampleApproval(afterShots.flow, sampleApproval, final, ACTOR, LATER)
  assertCompletedFlow(done, final, sampleApproval)
  expectCode(
    () => prepareSampleApproval(done.flow, { version: 3 }, ACTOR, LATER),
    'EDIT_APPROVAL_ALREADY_FINAL',
    /当前样片已经生成过成片。/u,
  )
  expectCode(
    () => lockScreenshotSnapshot(done.flow, { version: 3, slot: 'A' }, ACTOR, LATER),
    'EDIT_APPROVAL_ALREADY_FINAL',
  )
})

test('撤销后旧确认不能放行，新样片须重新按截图、样片阶段确认', () => {
  const { flow } = runLayoutToFinal()
  expectCode(
    () => revokeApprovals(flow, { version: 3, reason: '   ' }, ACTOR, LATER),
    'EDIT_APPROVAL_REASON_REQUIRED',
  )
  const revoked = revokeApprovals(flow, { version: 3, reason: '审批人撤回确认' }, ACTOR, LATER)
  assert.equal(revoked.flow.stage, 'screenshots')
  assert.equal(revoked.flow.version, 4)
  assert.equal(revoked.flow.state.screenshotSnapshot, null)
  assert.equal(revoked.flow.state.sample, null)
  assert.equal(revoked.flow.state.final, null)
  assert.equal(revoked.flow.state.approvals.length, 2)
  assert.ok(revoked.flow.state.approvals.every((entry) => entry.status === 'revoked'))
  assert.ok(revoked.flow.state.approvals.every((entry) => entry.invalidationReason === '审批人撤回确认'))
  assert.ok(revoked.flow.state.approvals.every((entry) => entry.invalidatedAtVersion === 4))
  assert.equal(revoked.event.action, 'revoke')
  assert.equal(revoked.event.outcome, 'revoked')
  assert.equal(revoked.event.reason, '审批人撤回确认')
  assert.equal(revoked.flow.state.candidates.length, 3)

  expectCode(
    () => revokeApprovals(revoked.flow, { version: 4, reason: '无确认可撤' }, ACTOR, LATER),
    'EDIT_APPROVAL_NOT_ACTIVE',
  )
  const oldApproval = flow.state.approvals[1]
  assert.ok(oldApproval)
  expectCode(
    () => completeSampleApproval(revoked.flow, oldApproval, finalArtifact(flow, oldApproval), ACTOR, LATER),
    'EDIT_APPROVAL_VERSION_MISMATCH',
  )
  expectCode(
    () => prepareSampleApproval(revoked.flow, { version: 4 }, ACTOR, LATER),
    'EDIT_APPROVAL_STAGE_INVALID',
  )

  const snapshot = lockScreenshotSnapshot(revoked.flow, { version: 4, slot: 'A' }, ACTOR, LATER)
  const newSample = sampleArtifact(revoked.flow, snapshot, { renderId: 'anr_sample_2' })
  const afterShots = completeScreenshotsApproval(revoked.flow, snapshot, newSample, ACTOR, LATER)
  assert.equal(afterShots.flow.stage, 'sample')
  assert.equal(afterShots.flow.version, 5)
  assert.equal(afterShots.flow.state.approvals.length, 3)
  const active = afterShots.flow.state.approvals.filter((entry) => entry.status === 'active')
  assert.equal(active.length, 1)
  assert.equal(active[0]?.stage, 'screenshots')
  assert.equal(active[0]?.version, 4)
  const sampleApproval = prepareSampleApproval(afterShots.flow, { version: 5 }, ACTOR, LATER)
  const newFinal = finalArtifact(afterShots.flow, sampleApproval, { renderId: 'anr_final_2' })
  const done = completeSampleApproval(afterShots.flow, sampleApproval, newFinal, ACTOR, LATER)
  assert.equal(done.flow.stage, 'final')
  assert.equal(done.flow.version, 6)
  assert.equal(done.flow.state.final?.renderId, 'anr_final_2')
  assert.notEqual(done.flow.state.final?.renderId, flow.state.final?.renderId)
  assert.equal(done.flow.state.approvals.filter((entry) => entry.status === 'active').length, 2)
  assert.equal(done.flow.state.approvals.filter((entry) => entry.status === 'revoked').length, 2)
})

function assertRevisedState(revised: ReturnType<typeof reviseFlow>): void {
  assert.equal(revised.flow.stage, 'screenshots')
  assert.equal(revised.flow.version, 4)
  assert.deepEqual(revised.flow.state.binding, nextBinding)
  assert.deepEqual(revised.flow.state.timeline, nextTimeline)
  assert.equal(revised.flow.state.sampleRange.endSeconds, 4)
  assert.equal(revised.flow.state.sample, null)
  assert.equal(revised.flow.state.final, null)
  assert.equal(revised.flow.state.screenshotSnapshot, null)
  assert.equal(revised.flow.state.approvals.length, 2)
  assert.ok(revised.flow.state.approvals.every((entry) => entry.status === 'invalidated'))
  assert.ok(revised.flow.state.approvals.every((entry) => entry.invalidationReason === '版本已更换'))
  assert.equal(revised.event.action, 'revise')
  assert.equal(revised.flow.state.candidates.length, 3)
}

function assertRevisedRejections(
  revised: ReturnType<typeof reviseFlow>,
  flow: EditFlowSnapshot,
  oldSnapshot: LockedScreenshotSnapshot,
  oldSample: RenderArtifact,
): void {
  expectCode(
    () =>
      reviseFlow(
        revised.flow,
        {
          version: 4,
          binding: nextBinding,
          timeline: nextTimeline,
          layoutSeed: nextSeed,
          referenceFrames: [],
        },
        ACTOR,
        LATER,
      ),
    'EDIT_APPROVAL_NO_CHANGE',
  )
  expectCode(
    () => prepareSampleApproval(revised.flow, { version: 4 }, ACTOR, LATER),
    'EDIT_APPROVAL_STAGE_INVALID',
  )
  expectCode(
    () => completeScreenshotsApproval(revised.flow, oldSnapshot, oldSample, ACTOR, LATER),
    'EDIT_APPROVAL_VERSION_MISMATCH',
  )
  const oldApproval = flow.state.approvals[1]
  assert.ok(oldApproval)
  expectCode(
    () => completeSampleApproval(revised.flow, oldApproval, finalArtifact(flow, oldApproval), ACTOR, LATER),
    'EDIT_APPROVAL_VERSION_MISMATCH',
  )
}

function assertRevisedFinal(
  revised: ReturnType<typeof reviseFlow>,
  oldSnapshot: LockedScreenshotSnapshot,
): void {
  const snapshot = lockScreenshotSnapshot(revised.flow, { version: 4, slot: 'A' }, ACTOR, LATER)
  assert.equal(snapshot.binding.animationSnapshotId, 'ans_2')
  assert.notEqual(snapshot.digest, oldSnapshot.digest)
  const newSample = sampleArtifact(revised.flow, snapshot, { renderId: 'anr_sample_2' })
  const afterShots = completeScreenshotsApproval(revised.flow, snapshot, newSample, ACTOR, LATER)
  const sampleApproval = prepareSampleApproval(afterShots.flow, { version: 5 }, ACTOR, LATER)
  const final = finalArtifact(afterShots.flow, sampleApproval, { renderId: 'anr_final_2' })
  const done = completeSampleApproval(afterShots.flow, sampleApproval, final, ACTOR, LATER)
  assert.equal(done.flow.version, 6)
  assert.equal(done.flow.state.final?.renderId, 'anr_final_2')
  assert.equal(done.flow.state.final?.snapshotDigest, '9'.repeat(64))
  assert.equal(done.flow.state.final?.screenshotSnapshotDigest, snapshot.digest)
  assert.equal(done.flow.state.approvals.filter((entry) => entry.status === 'invalidated').length, 2)
  assert.equal(done.flow.state.approvals.filter((entry) => entry.status === 'active').length, 2)
}

test('换版后旧确认不能放行，新样片须按对应阶段确认', () => {
  const { flow } = runLayoutToFinal()
  const revised = reviseFlow(
    flow,
    {
      version: 3,
      binding: nextBinding,
      timeline: nextTimeline,
      layoutSeed: nextSeed,
      referenceFrames: [],
    },
    ACTOR,
    LATER,
  )
  assertRevisedState(revised)
  const oldSnapshot = flow.state.screenshotSnapshot
  const oldSample = flow.state.sample
  assert.ok(oldSnapshot)
  assert.ok(oldSample)
  assertRevisedRejections(revised, flow, oldSnapshot, oldSample)
  assertRevisedFinal(revised, oldSnapshot)
})

test('驳回样片记录退回原因并使旧确认失效', () => {
  const created = initialEditFlow(layoutInput(), ACTOR, NOW)
  const snapshot = lockScreenshotSnapshot(created.flow, { version: 1, slot: 'A' }, ACTOR, NOW)
  const afterShots = completeScreenshotsApproval(
    created.flow,
    snapshot,
    sampleArtifact(created.flow, snapshot),
    ACTOR,
    NOW,
  )
  expectCode(
    () => rejectStage(afterShots.flow, { version: 2, stage: 'sample', reason: '' }, ACTOR, LATER),
    'EDIT_APPROVAL_REASON_REQUIRED',
  )
  expectCode(
    () =>
      rejectStage(afterShots.flow, { version: 2, stage: 'screenshots', reason: '时机不对' }, ACTOR, LATER),
    'EDIT_APPROVAL_STAGE_INVALID',
  )
  const rejected = rejectStage(
    afterShots.flow,
    { version: 2, stage: 'sample', reason: '字幕需要调整' },
    ACTOR,
    LATER,
  )
  assert.equal(rejected.flow.stage, 'screenshots')
  assert.equal(rejected.flow.version, 3)
  assert.equal(rejected.flow.state.sample, null)
  assert.equal(rejected.flow.state.screenshotSnapshot, null)
  assert.equal(rejected.flow.state.approvals[0]?.status, 'invalidated')
  const rejection = rejected.flow.state.approvals.at(-1)
  assert.equal(rejection?.decision, 'rejected')
  assert.equal(rejection?.status, 'rejected')
  assert.equal(rejection?.reason, '字幕需要调整')
  assert.equal(rejection?.stage, 'sample')
  assert.equal(rejection?.version, 2)
  assert.equal(rejected.event.action, 'reject')
  assert.equal(rejected.event.outcome, 'rejected')
  assert.equal(rejected.event.reason, '字幕需要调整')
})

test('CY-LAYOUT-FRAME 同版本号不同手选帧的截图不能用于确认', () => {
  const { flow } = initialEditFlow(layoutInput(), ACTOR, NOW)
  flow.state.manualFrames = { B: 7 }
  const snapshot = lockScreenshotSnapshot(flow, { version: 1, slot: 'B' }, ACTOR, NOW)
  const sample = sampleArtifact(flow, snapshot)
  const other = initialEditFlow(layoutInput(), ACTOR, NOW).flow
  other.state.manualFrames = { B: 6 }
  assert.throws(
    () => completeScreenshotsApproval(other, snapshot, sample, ACTOR, LATER),
    /快照与当前版本不一致/u,
  )
})
