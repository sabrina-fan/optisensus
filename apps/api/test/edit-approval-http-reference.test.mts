import { deferred } from './support/worker-platform-proxy.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  approveStage,
  assertEditError,
  createLayoutFlow,
  editOf,
  editRequest,
  type EditApprovalTarget,
  type EditApprovalView,
} from './support/edit-approval-http-flow.mts'
import { createAnimationTemplate, uploadAnimationImage } from './support/animation-http-flow.mts'
import { createSnapshotFrom } from './support/animation-http-scenarios.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import {
  createReferenceScenario,
  referenceContext,
  seedStyleProfile,
} from './support/reference-http-flow.mts'
import {
  activateProposal,
  createAnalysis,
  createReferenceProposal,
  type AnalysisView,
  type ProposalView,
} from './support/reference-http-asserts.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'editref',
    label: '截图与样片审批参考模式 API',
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

type ReferenceScenario = Awaited<ReturnType<typeof createReferenceScenario>>

function frameIndices(edit: EditApprovalView): number[] {
  const indices: number[] = []
  for (const entry of edit.candidates) {
    if (entry.kind === 'frame') indices.push(entry.index)
  }
  return indices
}

async function createReferenceEditScenario(
  label: string,
  seed: number,
  output?: { width: number; height: number; fps: number; frames: number },
  model = 'vendor-l-style-proposal-v1',
): Promise<{
  scenario: ReferenceScenario
  analysis: AnalysisView
  proposal: ProposalView
  edit: EditApprovalView
}> {
  const scenario = await createReferenceScenario(env, ctx, label, seed)
  seedStyleProfile(env, scenario.group, 'style-default', model)
  const analysis = await createAnalysis(ctx, scenario, {
    asset: scenario.asset,
    startSeconds: 0.5,
    endSeconds: 2,
  })
  const proposal = await createReferenceProposal(ctx, scenario, analysis.analysisId, {
    profileKey: 'style-default',
    idempotencyKey: `prop-${label}`,
  })
  await activateProposal(ctx, scenario, proposal.proposalId)
  const target: EditApprovalTarget = { group: scenario.group, project: scenario.project }
  const asset = await uploadAnimationImage(ctx, target)
  const template = await createAnimationTemplate(ctx, scenario.group, '参考审批动画')
  const snapshot = await createSnapshotFrom(ctx, target, asset, template, output)
  const edit = await createLayoutFlow(ctx, target, snapshot.snapshotId, proposal.proposalId)
  return { scenario, analysis, proposal, edit }
}

function assertReferenceBinding(
  edit: EditApprovalView,
  scenario: ReferenceScenario,
  analysis: AnalysisView,
  proposal: ProposalView,
): void {
  assert.equal(edit.screenshotMode, 'reference')
  assert.equal(edit.title, '参考片节奏提案')
  assert.equal(edit.proposalTitle, proposal.content.title)
  assert.equal(edit.binding.proposalKind, 'reference')
  assert.equal(edit.binding.analysisId, analysis.analysisId)
  assert.deepEqual(edit.binding.referenceInterval, { startSeconds: 0.5, endSeconds: 2 })
  const source = edit.binding.referenceSource
  assert.ok(source)
  assert.equal(source.assetId, scenario.asset.asset.id)
  assert.equal(source.versionId, scenario.asset.version.versionId)
  assert.equal(edit.referenceFrameCount, analysis.frameCount)
  assert.equal(edit.referenceFrames.length, analysis.frameCount)
  assert.ok(edit.referenceFrames.every((entry) => entry.playback?.url))
  assert.ok(edit.referenceFrameCount >= 3)
  assert.equal(edit.layoutRound, 0)
  assert.equal(edit.seenCount, 1)
  assert.ok(edit.candidates.every((entry) => entry.kind === 'frame'))
}

function assertReferenceCandidates(edit: EditApprovalView): void {
  for (const candidate of edit.candidates) {
    assert.equal(candidate.kind, 'frame')
    if (candidate.kind !== 'frame') continue
    assert.deepEqual(candidate.range, { startSeconds: 0.5, endSeconds: 2 })
    assert.ok(candidate.playback)
    assert.equal(candidate.playback.versionId, candidate.versionId)
    assert.ok(candidate.playback.url.length > 0)
  }
  assert.equal(new Set(frameIndices(edit)).size, 3)
}

async function assertReferenceSelectionErrors(target: EditApprovalTarget, editId: string): Promise<void> {
  const duplicate = await approveStage(ctx, target, editId, {
    stage: 'screenshots',
    version: 1,
    frameIndices: [0, 0, 1],
  })
  assertEditError(duplicate, 422, 'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID')
  const outOfRange = await approveStage(ctx, target, editId, {
    stage: 'screenshots',
    version: 1,
    frameIndices: [0, 1, 99],
  })
  assertEditError(outOfRange, 422, 'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID')
  const tooFew = await approveStage(ctx, target, editId, {
    stage: 'screenshots',
    version: 1,
    frameIndices: [0, 1],
  })
  assertEditError(tooFew, 422, 'EDIT_APPROVAL_REFERENCE_FRAMES_INVALID')
}

function assertReferenceLocked(locked: EditApprovalView): string {
  assert.equal(locked.stage, 'sample')
  assert.equal(locked.version, 2)
  assert.ok(locked.screenshotSnapshot)
  const snapshot = locked.screenshotSnapshot
  assert.equal(snapshot.mode, 'reference')
  assert.equal(snapshot.layout, null)
  assert.equal(snapshot.frames.length, 3)
  assert.deepEqual(
    snapshot.frames.map((entry) => entry.index),
    [0, 1, 2],
  )
  for (const frame of snapshot.frames) assert.ok(frame.playback?.url)
  const sample = locked.sample
  assert.ok(sample)
  assert.equal(sample.verification.ok, true)
  assert.equal(sample.screenshotSnapshotDigest, snapshot.digest)
  assert.ok(sample.playback?.url)
  return snapshot.digest
}

function assertReferenceFinal(
  approved: EditApprovalView,
  locked: EditApprovalView,
  sampleDigest: string,
): void {
  assert.equal(approved.stage, 'final')
  assert.equal(approved.version, 3)
  const final = approved.final
  assert.ok(final)
  assert.equal(final.verification.ok, true)
  assert.equal(final.screenshotSnapshotDigest, sampleDigest)
  const sampleApproval = approved.approvals[1]
  const lockedSample = locked.sample
  assert.ok(sampleApproval)
  assert.ok(lockedSample)
  assert.equal(final.approvalId, sampleApproval.id)
  assert.equal(sampleApproval.sampleRenderId, lockedSample.renderId)
  assert.equal(final.approvedByUserId, locked.createdByUserId)
  assert.ok(final.playback?.url)
  assert.equal(approved.binding.proposalKind, 'reference')
  assert.equal(approved.approvals.length, 2)
}

test('参考模式确认三帧同区间关键帧并生成可追溯样片与成片', async () => {
  const { scenario, analysis, proposal, edit } = await createReferenceEditScenario('editref', 5)
  const target: EditApprovalTarget = { group: scenario.group, project: scenario.project }
  assertReferenceBinding(edit, scenario, analysis, proposal)
  assertReferenceCandidates(edit)
  await assertReferenceSelectionErrors(target, edit.editId)
  const locked = editOf(
    await approveStage(ctx, target, edit.editId, {
      stage: 'screenshots',
      version: 1,
      frameIndices: [2, 0, 1],
    }),
  )
  const sampleDigest = assertReferenceLocked(locked)
  const approved = editOf(await approveStage(ctx, target, edit.editId, { stage: 'sample', version: 2 }))
  assertReferenceFinal(approved, locked, sampleDigest)
  const detail = editOf(await editRequest(ctx, target, `/${edit.editId}`))
  assert.equal(detail.events.at(-1)?.stage, 'sample')
  assert.equal(detail.screenshotSnapshot?.frames.length, 3)
})

test('参考模式换三套跳过已查看关键帧组合', async () => {
  const { scenario, edit } = await createReferenceEditScenario('editref2', 7)
  const target: EditApprovalTarget = { group: scenario.group, project: scenario.project }
  const first = frameIndices(edit)
  const second = editOf(
    await editRequest(ctx, target, `/${edit.editId}/rechoose`, {
      method: 'POST',
      body: { version: 1 },
    }),
  )
  assert.equal(second.stage, 'screenshots')
  assert.equal(second.version, 2)
  assert.equal(second.seenCount, 2)
  const next = frameIndices(second)
  assert.equal(next.length, 3)
  assert.equal(new Set(next).size, 3)
  assert.notDeepEqual(
    [...next].sort((left, right) => left - right),
    [...first].sort((left, right) => left - right),
  )
  assert.ok(second.events.at(-1)?.detail.candidateIds)
})

import { configureMedia } from './support/edit-revision-auto-frames.mts'
import { revReq } from './support/edit-revision-http-flow.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { openingIdFor, revokeEntitlement } from './support/permissions-http-flow.mts'
async function fundFrames(group: ReferenceScenario['group']) {
  await configureTestModelBudget(env.base, group.account, {
    workspaceId: group.workspaceId,
    entitlementId: openingIdFor(group.namespace),
    workbench: 'cy',
    operation: 'media.frame',
    model: 'frame-model-studio',
    taskKind: 'clip_frame',
  })
}

test('CY-LAYOUT-FRAME 参考模式共用一个动画输出，三次取帧不同且拒绝过期手选', async () => {
  const { scenario, edit } = await createReferenceEditScenario('frames', 14, {
    width: 160,
    height: 90,
    fps: 2,
    frames: 20,
  })
  const { group, project } = scenario
  await fundFrames(group)
  const request = (slot: string, more = {}) =>
    revReq(ctx, { group, project }, edit.editId, '/layout-preview', {
      method: 'POST',
      body: { expectedFlowVersion: 1, slot, ...more },
    })
  const before = env.modelsSimulator!.requests.length
  const first = await request('A')
  assert.equal(first.status, 200, first.text.slice(0, 180))
  const { renderId, outputVersionId } = first.body as { renderId: string; outputVersionId: string }
  const points = configureMedia(env.simulator!, outputVersionId, 'render', 10000)
  const digests = new Set<string>()
  for (const slot of ['A', 'B', 'C']) {
    assert.deepEqual((await request(slot)).body, first.body)
    const view = await request(slot, { renderId })
    assert.equal(view.status, 200, view.text.slice(0, 200))
    const repeat = await request(slot, { renderId })
    assert.equal(repeat.status, 200)
    assert.deepEqual(
      (repeat.body as { layoutPreview: unknown }).layoutPreview,
      (view.body as { layoutPreview: unknown }).layoutPreview,
    )
    digests.add((view.body as { layoutPreview: { sha256: string } }).layoutPreview.sha256)
  }
  assert.equal(digests.size, 3)
  assert.equal(new Set(points).size, 3)
  assert.equal((await request('A', { setFrame: 19 })).status, 409)
  const changes = await Promise.all([request('A', { setFrame: 0 }), request('C', { setFrame: 19 })])
  assert.deepEqual(
    changes.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  )
  assert.equal((await request('A', { renderId })).status, 409)
  assert.equal((await request('A', { setFrame: 1 })).status, 409)
  assert.equal(points.length, 3)
  assert.equal(env.modelsSimulator!.requests.length, before)
  const summary = await ctx.client.request(
    '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/cy/usage/summary',
    { cookie: group.account.cookie },
  )
  const { reservations } = summary.body as import('./support/usage-http-harness.mts').SummaryView
  const charges = reservations.filter((r) => r.model === 'frame-model-studio')
  assert.equal(new Set(charges.map((r) => r.taskId)).size, 3)
  assert.equal(charges.length, 6)
  for (const unit of ['compute_ms', 'provider_fee_micros'])
    assert.equal(charges.filter((r) => r.unit === unit).length, 3)
})

test('CY-LAYOUT-FRAME 使用同轮模型指定帧，换帧后丢弃迟到结果并拒绝撤权写入', async () => {
  const { scenario, edit, proposal } = await createReferenceEditScenario(
    'lateframe',
    16,
    { width: 160, height: 90, fps: 2, frames: 20 },
    'vendor-l-style-proposal-frame-v1',
  )
  const { group, project } = scenario
  assert.equal(proposal.content.frame, 7)
  const target = { group, project }
  const read = async () => {
    const result = await editRequest(ctx, target, '/' + edit.editId)
    return (result.body as { edit: { displayFrames: { slot: string; frame: number; reason: string }[] } })
      .edit.displayFrames
  }
  const specified = (await read()).find((c) => c.reason === '方案指定')!
  assert.equal(specified.frame, 7)
  await fundFrames(group)
  const request = (expectedFlowVersion: number, more = {}) =>
    revReq(ctx, target, edit.editId, '/layout-preview', {
      method: 'POST',
      body: { expectedFlowVersion, slot: specified.slot, ...more },
    })
  const first = await request(1)
  const { renderId, outputVersionId } = first.body as { renderId: string; outputVersionId: string }
  const held = deferred()
  const resume = deferred()
  const points = configureMedia(env.simulator!, outputVersionId, 'render', 10000, () => {
    held.resolve()
    return resume.promise
  })
  const late = request(1, { renderId })
  try {
    await Promise.race([held.promise, late.then((r) => assert.fail(r.text))])
    assert.equal((await request(1, { setFrame: 6 })).status, 200)
  } finally {
    resume.resolve()
  }
  assert.equal((await late).status, 409)
  assert.deepEqual(points, [3500])
  assert.equal((await read()).find((c) => c.reason === '手选')?.frame, 6)
  assert.equal((await request(2, { setFrame: null })).status, 200)
  assert.deepEqual(
    (await read()).find((c) => c.reason === '方案指定'),
    specified,
  )
  await revokeEntitlement(ctx, group.account.cookie, group.workspaceId, 'cy')
  assert.equal((await request(3, { setFrame: 6 })).status, 403)
  assert.equal((await request(3)).status, 403)
})
