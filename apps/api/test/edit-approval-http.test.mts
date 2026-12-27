import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  approveStage,
  assertEditError,
  createEditFixture,
  createLayoutFlow,
  editOf,
  editRequest,
  editsOf,
  optionsOf,
  type EditApprovalTarget,
  type EditApprovalView,
} from './support/edit-approval-http-flow.mts'
import {
  assertLayoutSampleApproval,
  assertLayoutScreenshotApproval,
  assertRevisedFlow,
  assertRevokedFlow,
} from './support/edit-approval-http-asserts.mts'
import { createBadFlowInputs, layoutCandidates } from './support/edit-approval-http-helpers.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import { addWorkspaceAccount, referenceContext } from './support/reference-http-flow.mts'
import { approvedCut, guardCut, twelveSecondApproval } from './support/edit-approval-editor.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'editap',
    label: '截图与样片审批 API',
    media: true,
    models: true,
    readGrantTtlSeconds: 600,
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  ctx = referenceContext(env)
})

after(async () => {
  await env?.stop()
})

test('审批选项只暴露可用快照与同源提案，创建流程返回三套排版候选', async () => {
  const fixture = await createEditFixture(ctx, 'editcreate')
  const options = optionsOf(await editRequest(ctx, fixture.target, '/options'))
  assert.ok(options.snapshots.some((entry) => entry.animationSnapshotId === fixture.snapshot.snapshotId))
  assert.ok(
    options.snapshots.some((entry) => entry.animationSnapshotId === fixture.secondSnapshot.snapshotId),
  )
  const proposal = options.proposals.find((entry) => entry.proposalId === fixture.proposalId)
  assert.ok(proposal)
  assert.equal(proposal.kind, 'layouts')
  assert.equal(proposal.matchesCurrentSource, true)
  assert.equal(proposal.isActive, true)
  assert.equal(proposal.layoutKey, 'index-board')
  assert.equal(options.state.kind, 'no-reference')
  assert.equal(options.state.activeProposalId, fixture.proposalId)
  assert.deepEqual(editsOf(await editRequest(ctx, fixture.target)), [])

  const edit = await createLayoutFlow(ctx, fixture.target, fixture.snapshot.snapshotId, fixture.proposalId)
  assert.equal(edit.screenshotMode, 'layouts')
  assert.equal(edit.stage, 'screenshots')
  assert.equal(edit.version, 1)
  assert.equal(edit.animationSnapshotId, fixture.snapshot.snapshotId)
  assert.equal(edit.animationSnapshotDigest, fixture.snapshot.snapshotDigest)
  assert.equal(edit.animationTitle, '审批动画标题')
  assert.equal(edit.proposalId, fixture.proposalId)
  assert.equal(edit.proposalRevision, 1)
  assert.equal(edit.binding.analysisId, null)
  assert.equal(edit.binding.referenceInterval, null)
  assert.equal(edit.binding.proposalLayoutKey, 'index-board')
  assert.deepEqual(edit.timeline, {
    width: 160,
    height: 90,
    fps: 2,
    frames: 2,
    durationSeconds: 1,
  })
  const candidates = layoutCandidates(edit)
  assert.equal(candidates.length, 3)
  assert.deepEqual(
    candidates.map((entry) => entry.slot),
    ['A', 'B', 'C'],
  )
  assert.equal(new Set(candidates.map((entry) => entry.id)).size, 3)
  assert.equal(new Set(candidates.map((entry) => entry.layoutKey)).size, 3)
  assert.equal(edit.screenshotSnapshot, null)
  assert.equal(edit.sample, null)
  assert.equal(edit.final, null)
  assert.deepEqual(edit.approvals, [])
  assert.equal(edit.events.length, 1)
  assert.equal(edit.events[0]?.action, 'create')
  assert.equal(edit.events[0]?.actorUserId, edit.createdByUserId)
  assert.equal(edit.events[0]?.outcome, 'recorded')

  const listed = editsOf(await editRequest(ctx, fixture.target))
  assert.equal(listed.length, 1)
  assert.equal(listed[0]?.editId, edit.editId)
  assert.equal(listed[0]?.stage, 'screenshots')
  const detail = editOf(await editRequest(ctx, fixture.target, `/${edit.editId}`))
  assert.equal(detail.editId, edit.editId)
  assert.equal(detail.candidates.length, 3)

  await createBadFlowInputs(ctx, fixture)
})

test('排版流程分步确认截图与样片并生成绑定审批记录的成片', async () => {
  const fixture = await createEditFixture(ctx, 'editfull')
  const edit = await createLayoutFlow(ctx, fixture.target, fixture.snapshot.snapshotId, fixture.proposalId)
  const locked = await assertLayoutScreenshotApproval(ctx, fixture.target, edit.editId)
  const approved = await assertLayoutSampleApproval(ctx, fixture.target, locked)
  const detail = editOf(await editRequest(ctx, fixture.target, `/${edit.editId}`))
  assert.equal(detail.stage, 'final')
  assert.equal(detail.version, 3)
  assert.equal(detail.final?.renderId, approved.final?.renderId)
  assert.equal('manifest' in (detail.final ?? {}), false)
  assert.equal('manifest' in (detail.sample ?? {}), false)
  assert.equal(detail.events.length, 3)
  assert.deepEqual(
    detail.events.map((entry) => entry.action),
    ['create', 'approve', 'approve'],
  )
})

test('换三套排版不复用已查看方案并在耗尽后拒绝', async () => {
  const fixture = await createEditFixture(ctx, 'editrechoose')
  const edit = await createLayoutFlow(ctx, fixture.target, fixture.snapshot.snapshotId, fixture.proposalId)
  const firstIds = edit.candidates.map((entry) => entry.id)
  const second = editOf(
    await editRequest(ctx, fixture.target, `/${edit.editId}/rechoose`, {
      method: 'POST',
      body: { version: 1 },
    }),
  )
  assert.equal(second.version, 2)
  assert.equal(second.stage, 'screenshots')
  assert.equal(second.layoutRound, 1)
  assert.equal(second.seenCount, 6)
  const secondIds = second.candidates.map((entry) => entry.id)
  assert.equal(secondIds.length, 3)
  assert.ok(secondIds.every((id) => !firstIds.includes(id)))
  assert.equal(second.events.at(-1)?.action, 'rechoose')
  assert.equal(second.events.at(-1)?.flowVersion, 2)

  const third = editOf(
    await editRequest(ctx, fixture.target, `/${edit.editId}/rechoose`, {
      method: 'POST',
      body: { version: 2 },
    }),
  )
  assert.equal(third.version, 3)
  assert.equal(third.layoutRound, 2)
  assert.ok(third.candidates.every((entry) => !firstIds.includes(entry.id)))
  assert.ok(third.candidates.every((entry) => !secondIds.includes(entry.id)))

  const exhausted = await editRequest(ctx, fixture.target, `/${edit.editId}/rechoose`, {
    method: 'POST',
    body: { version: 3 },
  })
  assertEditError(exhausted, 409, 'EDIT_APPROVAL_RECHOOSE_EXHAUSTED')
  const stale = await editRequest(ctx, fixture.target, `/${edit.editId}/rechoose`, {
    method: 'POST',
    body: { version: 2 },
  })
  assertEditError(stale, 409, 'EDIT_APPROVAL_VERSION_MISMATCH')
  const unchanged = editOf(await editRequest(ctx, fixture.target, `/${edit.editId}`))
  assert.equal(unchanged.version, 3)
  assert.equal(unchanged.candidates.length, 3)
})

function assertRejectedRecord(rejected: EditApprovalView, locked: EditApprovalView): void {
  assert.equal(rejected.stage, 'screenshots')
  assert.equal(rejected.version, 3)
  assert.equal(rejected.screenshotSnapshot, null)
  assert.equal(rejected.sample, null)
  assert.equal(rejected.final, null)
  assert.equal(rejected.approvals.length, 2)
  const firstApproval = rejected.approvals[0]
  assert.ok(firstApproval)
  assert.equal(firstApproval.status, 'invalidated')
  assert.equal(firstApproval.invalidationReason, '驳回：字幕节奏需要调整')
  assert.equal(firstApproval.invalidatedAtVersion, 3)
  const record = rejected.approvals[1]
  assert.ok(record)
  assert.ok(locked.screenshotSnapshot)
  assert.equal(record.decision, 'rejected')
  assert.equal(record.stage, 'sample')
  assert.equal(record.status, 'rejected')
  assert.equal(record.reason, '字幕节奏需要调整')
  assert.equal(record.version, 2)
  assert.equal(record.snapshotDigest, locked.screenshotSnapshot.digest)
}

function assertRejectedEvent(rejected: EditApprovalView): void {
  const event = rejected.events.at(-1)
  assert.ok(event)
  assert.equal(event.action, 'reject')
  assert.equal(event.outcome, 'rejected')
  assert.equal(event.stage, 'sample')
  assert.equal(event.reason, '字幕节奏需要调整')
  assert.equal(event.flowVersion, 3)
}

function assertRejectedRedo(redo: EditApprovalView): void {
  assert.equal(redo.stage, 'sample')
  assert.equal(redo.version, 4)
  assert.ok(redo.screenshotSnapshot)
  assert.ok(redo.screenshotSnapshot.layout)
  assert.equal(redo.screenshotSnapshot.layout.slot, 'C')
  assert.ok(redo.sample)
  assert.equal(redo.sample.verification.ok, true)
  assert.equal(redo.approvals.find((entry) => entry.status === 'active')?.stage, 'screenshots')
}

test('退回必须填写原因并失效当前确认，随后可重新确认', async () => {
  const fixture = await createEditFixture(ctx, 'editreject')
  const edit = await createLayoutFlow(ctx, fixture.target, fixture.snapshot.snapshotId, fixture.proposalId)
  const locked = editOf(
    await approveStage(ctx, fixture.target, edit.editId, {
      stage: 'screenshots',
      version: 1,
      slot: 'A',
    }),
  )
  const missingReason = await approveStage(ctx, fixture.target, edit.editId, {
    stage: 'sample',
    version: 2,
    decision: 'reject',
    reason: '   ',
  })
  assertEditError(missingReason, 422, 'EDIT_APPROVAL_REASON_REQUIRED')
  const wrongStage = await approveStage(ctx, fixture.target, edit.editId, {
    stage: 'screenshots',
    version: 2,
    decision: 'reject',
    reason: '阶段不符',
  })
  assertEditError(wrongStage, 409, 'EDIT_APPROVAL_STAGE_INVALID')
  const rejected = editOf(
    await approveStage(ctx, fixture.target, edit.editId, {
      stage: 'sample',
      version: 2,
      decision: 'reject',
      reason: '字幕节奏需要调整',
    }),
  )
  assertRejectedRecord(rejected, locked)
  assertRejectedEvent(rejected)
  const redo = editOf(
    await approveStage(ctx, fixture.target, edit.editId, {
      stage: 'screenshots',
      version: 3,
      slot: 'C',
    }),
  )
  assertRejectedRedo(redo)
})

test('撤销后旧确认全部失效，重新确认截图和样片才能生成新成片', async () => {
  const fixture = await createEditFixture(ctx, 'editrevoke')
  const edit = await createLayoutFlow(ctx, fixture.target, fixture.snapshot.snapshotId, fixture.proposalId)
  const locked = await assertLayoutScreenshotApproval(ctx, fixture.target, edit.editId)
  const approved = await assertLayoutSampleApproval(ctx, fixture.target, locked)
  assert.ok(approved.sample)
  assert.ok(approved.final)
  await assertRevokedFlow(ctx, fixture.target, edit.editId, {
    sampleRenderId: approved.sample.renderId,
    finalRenderId: approved.final.renderId,
  })
})

test('换版后旧确认不能放行，需按新快照或新提案重新确认', async () => {
  const fixture = await createEditFixture(ctx, 'editrevise')
  const edit = await createLayoutFlow(ctx, fixture.target, fixture.snapshot.snapshotId, fixture.proposalId)
  const locked = editOf(
    await approveStage(ctx, fixture.target, edit.editId, {
      stage: 'screenshots',
      version: 1,
      slot: 'A',
    }),
  )
  assert.equal(locked.version, 2)
  await assertRevisedFlow(ctx, fixture, edit.editId)
})

test('审批路由要求 CY 成员写权限并隔离跨工作台和跨项目', async () => {
  const fixture = await createEditFixture(ctx, 'editguard')
  const edit = await createLayoutFlow(ctx, fixture.target, fixture.snapshot.snapshotId, fixture.proposalId)
  const anonymousList = await editRequest(ctx, fixture.target, '', { cookie: null })
  assert.equal(anonymousList.status, 401, anonymousList.text)
  const anonymousDetail = await editRequest(ctx, fixture.target, `/${edit.editId}`, { cookie: null })
  assert.equal(anonymousDetail.status, 401, anonymousDetail.text)

  const viewerCookie = await addWorkspaceAccount(
    ctx,
    fixture.target.group,
    `edit-viewer-${Date.now()}@example.test`,
    'viewer',
  )
  const viewerRead = await editRequest(ctx, fixture.target, `/${edit.editId}`, {
    cookie: viewerCookie,
  })
  assert.equal(viewerRead.status, 200, viewerRead.text)
  const viewerOptions = await editRequest(ctx, fixture.target, '/options', { cookie: viewerCookie })
  assert.equal(viewerOptions.status, 200, viewerOptions.text)
  const viewerWrite = await editRequest(ctx, fixture.target, `/${edit.editId}/approvals`, {
    method: 'POST',
    cookie: viewerCookie,
    body: { stage: 'screenshots', version: 1, slot: 'A' },
  })
  assert.equal(viewerWrite.status, 403, viewerWrite.text)
  const viewerCreate = await editRequest(ctx, fixture.target, '', {
    method: 'POST',
    cookie: viewerCookie,
    body: { animationSnapshotId: fixture.snapshot.snapshotId, proposalId: fixture.proposalId },
  })
  assert.equal(viewerCreate.status, 403, viewerCreate.text)

  const icGroup = await createSyntheticGroup(ctx, 'edit-cross', 'ic')
  const icProject = await createNamedProject(ctx, icGroup, '跨工作台审批')
  const cross = await editRequest(ctx, { group: icGroup, project: icProject })
  assertEditError(cross, 403, 'EDIT_APPROVAL_WORKBENCH_FORBIDDEN')
  const crossOptions = await editRequest(ctx, { group: icGroup, project: icProject }, '/options')
  assertEditError(crossOptions, 403, 'EDIT_APPROVAL_WORKBENCH_FORBIDDEN')

  const project2 = await createNamedProject(ctx, fixture.target.group, '隔离审批项目')
  const other: EditApprovalTarget = { group: fixture.target.group, project: project2 }
  assert.deepEqual(editsOf(await editRequest(ctx, other)), [])
  const foreignDetail = await editRequest(ctx, other, `/${edit.editId}`)
  assertEditError(foreignDetail, 404, 'EDIT_APPROVAL_NOT_FOUND')
  const foreignApprove = await editRequest(ctx, other, `/${edit.editId}/approvals`, {
    method: 'POST',
    body: { stage: 'screenshots', version: 1, slot: 'A' },
  })
  assertEditError(foreignApprove, 404, 'EDIT_APPROVAL_NOT_FOUND')
  const foreignCreate = await editRequest(ctx, other, '', {
    method: 'POST',
    body: { animationSnapshotId: fixture.snapshot.snapshotId, proposalId: fixture.proposalId },
  })
  assertEditError(foreignCreate, 404, 'EDIT_APPROVAL_SNAPSHOT_NOT_FOUND')
})

test('工程剪辑与原片在十二秒边界显式选择', () => twelveSecondApproval(ctx, env))

for (const duration of [6, 14.1, 15]) {
  test('工程剪辑锁定字幕与音画并显式换版 ' + duration + ' 秒', () => approvedCut(ctx, env, duration))
}

test('工程剪辑拒绝异源、未剪及叠加修订，允许显式切回同源原片', () => guardCut(ctx, env))
