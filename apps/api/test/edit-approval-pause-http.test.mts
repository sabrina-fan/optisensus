import './support/cy-task-removal.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { corruptActiveCheckpointDigest } from '../../../infrastructure/database/support/cy-008-test-db.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  approveStage,
  assertEditError,
  createEditFixture,
  createLayoutFlow,
  editOf,
  editRequest,
  type EditApprovalTarget,
  type EditApprovalView,
} from './support/edit-approval-http-flow.mts'
import { chromiumPathForTests, ffmpegPathForTests, ffprobePathForTests } from './support/hypit-fixtures.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { createNamedProject } from './support/projects-http-flow.mts'
import { addWorkspaceAccount, referenceContext } from './support/reference-http-flow.mts'

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'pause',
    label: '暂停续作 API',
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

type PauseDetailView = EditApprovalView & {
  paused: boolean
  checkpoint: {
    checkpointId: string
    flowVersion: number
    stage: 'screenshots' | 'sample' | 'final'
    targetStage: 'screenshots' | 'sample' | 'final'
    selection: { slot?: 'A' | 'B' | 'C'; frameIndices?: number[] } | null
    status: 'active' | 'consumed' | 'superseded'
    resumeCount: number
  } | null
}

type ResumeResult = {
  edit: PauseDetailView
  resume: {
    checkpointId: string
    targetStage: string
    performedSteps: string[]
    idempotent: boolean
    renderedCount: number
    flowVersion: number
  }
}

function pauseDetailOf(response: { status: number; body: unknown; text: string }): PauseDetailView {
  assert.equal(response.status, 200, response.text)
  const body = response.body as { status?: string; edit?: PauseDetailView }
  assert.equal(body.status, 'ok')
  assert.ok(body.edit)
  return body.edit
}

function resumeOf(response: { status: number; body: unknown; text: string }): ResumeResult {
  assert.equal(response.status, 200, response.text)
  const body = response.body as {
    status?: string
    edit?: PauseDetailView
    resume?: ResumeResult['resume']
  }
  assert.equal(body.status, 'ok')
  assert.ok(body.edit)
  assert.ok(body.resume)
  return { edit: body.edit, resume: body.resume }
}

function rendersStarted(): number {
  return env.platform.holdEvents.filter((event) => event.action === 'acquire').length
}

async function pauseFlow(
  target: EditApprovalTarget,
  editId: string,
  body: Record<string, unknown>,
  cookie?: string,
) {
  return editRequest(ctx, target, `/${editId}/pause`, {
    method: 'POST',
    body,
    ...(cookie === undefined ? {} : { cookie }),
  })
}

async function resumeFlow(
  target: EditApprovalTarget,
  editId: string,
  body: Record<string, unknown>,
  cookie?: string,
) {
  return editRequest(ctx, target, `/${editId}/resume`, {
    method: 'POST',
    body,
    ...(cookie === undefined ? {} : { cookie }),
  })
}

async function newFlow(label: string) {
  const fixture = await createEditFixture(ctx, label)
  const edit = await createLayoutFlow(ctx, fixture.target, fixture.snapshot.snapshotId, fixture.proposalId)
  return { fixture, edit }
}

test('审批前暂停保存检查点并阻止确认与修改', async () => {
  const { fixture, edit } = await newFlow('pausesample')
  const beforeRender = rendersStarted()
  const paused = pauseDetailOf(
    await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'sample', slot: 'B' }),
  )
  const checkpoint = paused.checkpoint
  assert.ok(checkpoint)
  assert.equal(paused.stage, 'screenshots')
  assert.equal(paused.version, 1)
  assert.equal(paused.paused, true)
  assert.equal(checkpoint.status, 'active')
  assert.equal(checkpoint.flowVersion, 1)
  assert.equal(checkpoint.stage, 'screenshots')
  assert.equal(checkpoint.targetStage, 'sample')
  assert.deepEqual(checkpoint.selection, { slot: 'B' })
  assert.equal(paused.events.length, 1)
  assert.equal(rendersStarted(), beforeRender)

  const blockedApproval = await approveStage(ctx, fixture.target, edit.editId, {
    stage: 'screenshots',
    version: 1,
    slot: 'A',
  })
  assertEditError(blockedApproval, 409, 'EDIT_APPROVAL_PAUSED')
  assert.equal(
    (blockedApproval.body as { message?: string }).message,
    '任务已暂停，请先继续执行，再提交新的确认或修改。',
  )
  assertEditError(
    await editRequest(ctx, fixture.target, `/${edit.editId}/rechoose`, {
      method: 'POST',
      body: { version: 1 },
    }),
    409,
    'EDIT_APPROVAL_PAUSED',
  )
  assertEditError(
    await editRequest(ctx, fixture.target, `/${edit.editId}/revoke`, {
      method: 'POST',
      body: { version: 1, reason: '暂停中尝试撤销' },
    }),
    409,
    'EDIT_APPROVAL_PAUSED',
  )
  assert.equal(rendersStarted(), beforeRender)
})

test('审批前恢复只重做未完成步骤且重复恢复不重复渲染计费', async () => {
  const { fixture, edit } = await newFlow('pauseresume')
  const beforeRender = rendersStarted()
  const paused = pauseDetailOf(
    await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'sample', slot: 'B' }),
  )
  assert.ok(paused.checkpoint)
  const checkpointId = paused.checkpoint.checkpointId
  const resumed = resumeOf(await resumeFlow(fixture.target, edit.editId, { version: 1, checkpointId }))
  assert.ok(resumed.edit.screenshotSnapshot?.layout)
  assert.ok(resumed.edit.sample)
  assert.equal(resumed.edit.stage, 'sample')
  assert.equal(resumed.edit.version, 2)
  assert.equal(resumed.edit.paused, false)
  assert.equal(resumed.edit.checkpoint, null)
  assert.equal(resumed.edit.screenshotSnapshot.layout.slot, 'B')
  assert.equal(resumed.edit.sample.verification.ok, true)
  assert.deepEqual(resumed.resume.performedSteps, ['screenshots'])
  assert.equal(resumed.resume.idempotent, false)
  assert.equal(resumed.resume.renderedCount, 1)
  assert.equal(resumed.resume.flowVersion, 2)
  assert.equal(rendersStarted(), beforeRender + 1)
  const sampleRenderId = resumed.edit.sample.renderId

  const repeated = resumeOf(await resumeFlow(fixture.target, edit.editId, { version: 2, checkpointId }))
  assert.ok(repeated.edit.sample)
  assert.equal(repeated.edit.version, 2)
  assert.equal(repeated.edit.sample.renderId, sampleRenderId)
  assert.deepEqual(repeated.resume.performedSteps, [])
  assert.equal(repeated.resume.idempotent, true)
  assert.equal(repeated.resume.renderedCount, 0)
  assert.equal(rendersStarted(), beforeRender + 1)

  const repeatedOriginal = resumeOf(
    await resumeFlow(fixture.target, edit.editId, { version: 1, checkpointId }),
  )
  assert.equal(repeatedOriginal.resume.idempotent, true)
  assert.equal(repeatedOriginal.resume.renderedCount, 0)
  assert.equal(rendersStarted(), beforeRender + 1)
  const detail = pauseDetailOf(await editRequest(ctx, fixture.target, `/${edit.editId}`))
  assert.equal(detail.version, 2)
  assert.ok(detail.sample)
  assert.equal(detail.sample.renderId, sampleRenderId)
  assert.equal(detail.events.length, 2)
})

test('审批前可直接暂停到成片阶段并按顺序生成样片成片', async () => {
  const { fixture, edit } = await newFlow('pausefinal')
  const beforeRender = rendersStarted()
  const paused = pauseDetailOf(
    await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'final', slot: 'C' }),
  )
  assert.ok(paused.checkpoint)
  assert.equal(paused.checkpoint.targetStage, 'final')
  assert.deepEqual(paused.checkpoint.selection, { slot: 'C' })
  const repeatedPause = pauseDetailOf(
    await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'final', slot: 'C' }),
  )
  assert.ok(repeatedPause.checkpoint)
  assert.equal(repeatedPause.checkpoint.checkpointId, paused.checkpoint.checkpointId)
  const updated = pauseDetailOf(
    await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'final', slot: 'A' }),
  )
  assert.deepEqual(updated.checkpoint?.selection, { slot: 'A' })

  const resumed = resumeOf(await resumeFlow(fixture.target, edit.editId, { version: 1 }))
  const snapshot = resumed.edit.screenshotSnapshot
  const sample = resumed.edit.sample
  const final = resumed.edit.final
  assert.ok(snapshot?.layout)
  assert.ok(sample)
  assert.ok(final)
  assert.equal(resumed.edit.stage, 'final')
  assert.equal(resumed.edit.version, 3)
  assert.equal(snapshot.layout.slot, 'A')
  assert.equal(sample.verification.ok, true)
  assert.equal(final.verification.ok, true)
  assert.equal(resumed.edit.approvals.length, 2)
  assert.ok(resumed.edit.approvals.every((entry) => entry.status === 'active'))
  assert.deepEqual(
    resumed.edit.events.map((entry) => entry.action),
    ['create', 'approve', 'approve'],
  )
  assert.deepEqual(resumed.resume.performedSteps, ['screenshots', 'sample'])
  assert.equal(resumed.resume.renderedCount, 2)
  assert.equal(resumed.resume.flowVersion, 3)
  assert.equal(rendersStarted(), beforeRender + 2)
})

test('恢复成片阶段后重复恢复幂等不重复渲染', async () => {
  const { fixture, edit } = await newFlow('pausefinalrepeat')
  const beforeRender = rendersStarted()
  pauseDetailOf(await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'final', slot: 'C' }))
  const resumed = resumeOf(await resumeFlow(fixture.target, edit.editId, { version: 1 }))
  const renderIds = {
    sample: resumed.edit.sample?.renderId,
    final: resumed.edit.final?.renderId,
  }
  assert.ok(renderIds.sample)
  assert.ok(renderIds.final)
  const repeated = resumeOf(await resumeFlow(fixture.target, edit.editId, { version: 3 }))
  assert.equal(repeated.resume.idempotent, true)
  assert.equal(repeated.resume.renderedCount, 0)
  assert.deepEqual(repeated.resume.performedSteps, [])
  assert.equal(repeated.edit.sample?.renderId, renderIds.sample)
  assert.equal(repeated.edit.final?.renderId, renderIds.final)
  assert.equal(rendersStarted(), beforeRender + 2)
  const repeatedOriginal = resumeOf(await resumeFlow(fixture.target, edit.editId, { version: 1 }))
  assert.equal(repeatedOriginal.resume.idempotent, true)
  assert.equal(rendersStarted(), beforeRender + 2)
})

test('审批后暂停只重做成片阶段，保留既有样片且暂停时拒绝写入', async () => {
  const { fixture, edit } = await newFlow('pauseafter')
  const locked = editOf(
    await approveStage(ctx, fixture.target, edit.editId, { stage: 'screenshots', version: 1, slot: 'A' }),
  )
  assert.equal(locked.stage, 'sample')
  assert.equal(locked.version, 2)
  const rendersAfterScreenshots = rendersStarted()
  const paused = pauseDetailOf(
    await pauseFlow(fixture.target, edit.editId, { version: 2, targetStage: 'final' }),
  )
  assert.equal(paused.paused, true)
  assert.equal(paused.stage, 'sample')
  assert.equal(paused.checkpoint?.targetStage, 'final')
  assert.deepEqual(paused.checkpoint?.selection, { slot: 'A' })
  assert.equal(paused.sample?.renderId, locked.sample?.renderId)

  const blocked = await approveStage(ctx, fixture.target, edit.editId, { stage: 'sample', version: 2 })
  assertEditError(blocked, 409, 'EDIT_APPROVAL_PAUSED')
  assert.equal(rendersStarted(), rendersAfterScreenshots)
  const resumed = resumeOf(await resumeFlow(fixture.target, edit.editId, { version: 2 }))
  assert.equal(resumed.edit.stage, 'final')
  assert.equal(resumed.edit.version, 3)
  assert.equal(resumed.edit.sample?.renderId, locked.sample?.renderId)
  assert.notEqual(resumed.edit.final?.renderId, null)
  assert.ok(resumed.edit.final?.approvalId)
  assert.deepEqual(resumed.resume.performedSteps, ['sample'])
  assert.equal(resumed.resume.renderedCount, 1)
  assert.equal(rendersStarted(), rendersAfterScreenshots + 1)
  const repeated = resumeOf(await resumeFlow(fixture.target, edit.editId, { version: 3 }))
  assert.equal(repeated.resume.idempotent, true)
  assert.equal(rendersStarted(), rendersAfterScreenshots + 1)
})

test('无效目标、缺少选择与版本过期暂停恢复均被拒绝', async () => {
  const { fixture, edit } = await newFlow('pauseguard')
  const beforeRender = rendersStarted()
  assertEditError(
    await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'unknown' }),
    400,
    'EDIT_APPROVAL_INVALID_INPUT',
  )
  assertEditError(
    await pauseFlow(fixture.target, edit.editId, { version: 9, targetStage: 'sample', slot: 'A' }),
    409,
    'EDIT_APPROVAL_VERSION_MISMATCH',
  )
  assertEditError(
    await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'sample' }),
    422,
    'EDIT_APPROVAL_SLOT_INVALID',
  )
  const unpaused = pauseDetailOf(await editRequest(ctx, fixture.target, `/${edit.editId}`))
  assert.equal(unpaused.paused, false)
  assert.equal(unpaused.checkpoint, null)
  const paused = pauseDetailOf(
    await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'sample', slot: 'B' }),
  )
  assert.ok(paused.checkpoint)
  assertEditError(
    await resumeFlow(fixture.target, edit.editId, { version: 2 }),
    409,
    'EDIT_APPROVAL_VERSION_MISMATCH',
  )
  assertEditError(
    await resumeFlow(fixture.target, edit.editId, { version: 1, checkpointId: 'edc_missing' }),
    404,
    'EDIT_APPROVAL_CHECKPOINT_NOT_FOUND',
  )
  assert.equal(rendersStarted(), beforeRender)
})

test('只读成员、未登录与跨项目暂停恢复被拒绝', async () => {
  const { fixture, edit } = await newFlow('pauseauth')
  const viewerCookie = await addWorkspaceAccount(
    ctx,
    fixture.target.group,
    'pause-viewer@example.test',
    'viewer',
  )
  const viewerPause = await pauseFlow(
    fixture.target,
    edit.editId,
    { version: 1, targetStage: 'sample', slot: 'B' },
    viewerCookie,
  )
  assert.equal(viewerPause.status, 403, viewerPause.text)
  const viewerResume = await resumeFlow(fixture.target, edit.editId, { version: 1 }, viewerCookie)
  assert.equal(viewerResume.status, 403, viewerResume.text)
  const anonymousResume = await editRequest(ctx, fixture.target, `/${edit.editId}/resume`, {
    method: 'POST',
    cookie: null,
    body: { version: 1 },
  })
  assert.equal(anonymousResume.status, 401, anonymousResume.text)
  const otherProject = await createNamedProject(ctx, fixture.target.group, '暂停越权项目')
  const otherTarget: EditApprovalTarget = { group: fixture.target.group, project: otherProject }
  assertEditError(await resumeFlow(otherTarget, edit.editId, { version: 1 }), 404, 'EDIT_APPROVAL_NOT_FOUND')
  assertEditError(
    await pauseFlow(otherTarget, edit.editId, { version: 1, targetStage: 'final', slot: 'A' }),
    404,
    'EDIT_APPROVAL_NOT_FOUND',
  )
})

test('失效检查点恢复被拒绝且不改状态', async () => {
  const { fixture, edit } = await newFlow('pausestale')
  const beforeRender = rendersStarted()
  const paused = pauseDetailOf(
    await pauseFlow(fixture.target, edit.editId, { version: 1, targetStage: 'sample', slot: 'B' }),
  )
  assert.ok(paused.checkpoint)
  await corruptActiveCheckpointDigest(
    env.space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!,
    paused.checkpoint.checkpointId,
  )
  assertEditError(
    await resumeFlow(fixture.target, edit.editId, { version: 1 }),
    409,
    'EDIT_APPROVAL_CHECKPOINT_STALE',
  )
  assert.equal(rendersStarted(), beforeRender)
  const unchanged = pauseDetailOf(await editRequest(ctx, fixture.target, `/${edit.editId}`))
  assert.equal(unchanged.version, 1)
  assert.equal(unchanged.stage, 'screenshots')
  assert.equal(unchanged.sample, null)
  assert.equal(unchanged.paused, true)
})
