import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { mediaSourceOf } from '../src/workflows/workflow-definition.ts'
import { workflowTaskIntentKey } from '../src/workflows/task-request.ts'
import {
  advanceEditingToFailedRender,
  approveAndCompose,
  completeEditingRender,
  completeInitialSegments,
  createSample,
  failInitialCanvasNodes,
  finishCanvasMerge,
  rejectAndRetryEditing,
  resumeCanvasStyle,
  resumeEditingRender,
} from './support/workflows-http-flow.mts'
import {
  runListOf,
  runOf,
  startWorkflowHarness,
  stepOf,
  type WorkflowHarness,
  type WorkflowRunView,
  type WorkflowScenario,
} from './support/workflows-http-harness.mts'

let h: WorkflowHarness

before(async () => {
  h = await startWorkflowHarness()
})

after(async () => {
  await h?.close()
})

function taskIds(run: WorkflowRunView): string[] {
  return run.steps.flatMap((step) => (step.taskId === null ? [] : [step.taskId]))
}

test('画布节点样例：等待、失败后仅恢复未完成节点并完成', async () => {
  const sc = await h.scenario('ic')
  const { sample, workflowId } = await createSample(h, sc, '画布节点验收')
  assert.equal(sample.kind, 'canvas-nodes')
  assert.deepEqual(
    sample.definition.steps.map((step) => step.id),
    ['node-source', 'node-style', 'node-merge'],
  )
  const created = runOf(await h.createRun(sc, workflowId, sample.inputs), 201)
  assert.equal(created.status, 'waiting')
  assert.equal(created.workflowVersion, 1)
  assert.deepEqual(created.progress, {
    total: 3,
    succeeded: 0,
    running: 2,
    waitingConfirmation: 0,
    pending: 1,
    failed: 0,
  })
  const sourceInitial = stepOf(created, 'node-source')
  const styleInitial = stepOf(created, 'node-style')
  assert.equal(sourceInitial.status, 'running')
  assert.equal(styleInitial.status, 'running')
  assert.equal(stepOf(created, 'node-merge').status, 'pending')
  assert.equal((await h.listTasks(sc)).length, 2)

  await failInitialCanvasNodes(h, sc, created.runId, sourceInitial)
  await h.restart()
  const persisted = runOf(await h.getRun(sc, created.runId), 200)
  assert.equal(persisted.status, 'failed')
  assert.equal(stepOf(persisted, 'node-style').taskId, styleInitial.taskId)
  assert.equal(stepOf(persisted, 'node-source').taskId, sourceInitial.taskId)

  const styleKey = workflowTaskIntentKey(created.runId, 'node-style', 1)
  const styleRetry = await resumeCanvasStyle({
    h,
    sc,
    runId: created.runId,
    sourceInitial,
    styleInitial,
    styleKey,
  })
  const done = await finishCanvasMerge(h, sc, created.runId, styleInitial, styleRetry)
  const resumeDone = await h.resume(sc, created.runId)
  assert.equal(resumeDone.status, 409)
  assert.equal((resumeDone.body as { code: string }).code, 'WORKFLOW_RUN_NOT_FAILED')
  assert.equal((await h.listTasks(sc)).length, 4)
  const listed = runListOf(await h.listRuns(sc))
  assert.equal(listed.length, 1)
  assert.equal(listed[0]!.runId, created.runId)
  assert.equal(new Set(taskIds(done)).size, 3)
})

test('剪辑审批样例：确认门等待不放行下游，失败后仅重启渲染并保留审批', async () => {
  const sc = await h.scenario('cy')
  const { sample, workflowId } = await createSample(h, sc, '剪辑审批验收')
  assert.equal(sample.kind, 'editing-approval')
  const created = runOf(await h.createRun(sc, workflowId, sample.inputs), 201)
  assert.equal(created.status, 'waiting')
  assert.equal(stepOf(created, 'draft-preview').status, 'running')
  assert.equal(stepOf(created, 'approval-gate').status, 'pending')
  assert.equal(stepOf(created, 'sample-render').status, 'pending')
  assert.equal((await h.listTasks(sc)).length, 1)

  const gateDone = await advanceEditingToFailedRender(h, sc, created)
  await resumeEditingRender(h, sc, created, gateDone)
  await completeEditingRender(h, sc, created.runId)
  await rejectAndRetryEditing(h, sc, workflowId, sample)
})

test('分段复核样例：串行分段、失败恢复、确认门与汇合完成', async () => {
  const sc = await h.scenario('jm')
  const { sample, workflowId } = await createSample(h, sc, '分段复核验收')
  assert.equal(sample.kind, 'segment-review')
  assert.deepEqual(
    sample.definition.steps.map((step) => step.id),
    ['segment-1', 'segment-2', 'segment-3', 'review-gate', 'compose'],
  )
  const created = runOf(await h.createRun(sc, workflowId, sample.inputs), 201)
  assert.equal(created.status, 'waiting')
  assert.equal(stepOf(created, 'segment-1').status, 'running')
  assert.equal(stepOf(created, 'segment-2').status, 'pending')
  assert.equal((await h.listTasks(sc)).length, 1)

  const { segment1Task, segment2Task } = await completeInitialSegments(h, sc, created.runId)

  const segment3Key1 = workflowTaskIntentKey(created.runId, 'segment-3', 1)
  const segment3Exec1 = h.execution(sc, segment3Key1)
  assert.ok(segment3Exec1)
  h.simulator.fail(segment3Exec1.executionId, 'NARRATION_ERROR')
  const failed = runOf(await h.advance(sc, created.runId), 200)
  assert.equal(failed.status, 'failed')
  assert.equal(stepOf(failed, 'segment-3').status, 'failed')
  assert.equal(stepOf(failed, 'review-gate').status, 'pending')
  assert.equal(stepOf(failed, 'compose').status, 'pending')

  const resumed = runOf(await h.resume(sc, created.runId), 200)
  assert.equal(resumed.status, 'waiting')
  assert.equal(stepOf(resumed, 'segment-1').taskId, segment1Task)
  assert.equal(stepOf(resumed, 'segment-2').taskId, segment2Task)
  assert.equal(stepOf(resumed, 'segment-1').attempts.length, 1)
  assert.equal(stepOf(resumed, 'segment-2').attempts.length, 1)
  const segment3Retry = stepOf(resumed, 'segment-3')
  assert.equal(segment3Retry.status, 'running')
  assert.equal(segment3Retry.attempt, 2)
  assert.equal(segment3Retry.attempts.length, 2)
  assert.equal(segment3Retry.attempts[0]!.status, 'failed')
  assert.equal(segment3Retry.attempts[1]!.status, 'running')
  assert.equal((await h.listTasks(sc)).length, 4)
  assert.equal(h.simulator.submissionsFor(segment3Key1).length, 1)

  const segment3Exec2 = h.execution(sc, workflowTaskIntentKey(created.runId, 'segment-3', 2))
  assert.ok(segment3Exec2)
  h.simulator.complete(segment3Exec2.executionId)
  const gated = runOf(await h.advance(sc, created.runId), 200)
  assert.equal(gated.status, 'waiting_confirmation')
  const segment3Done = stepOf(gated, 'segment-3')
  assert.equal(segment3Done.status, 'succeeded')
  assert.equal(segment3Done.attempt, 2)
  assert.deepEqual(
    segment3Done.attempts.map((attempt) => attempt.status),
    ['failed', 'succeeded'],
  )
  assert.equal(stepOf(gated, 'review-gate').status, 'waiting_confirmation')
  assert.equal(stepOf(gated, 'compose').status, 'pending')
  assert.equal((await h.listTasks(sc)).length, 4)

  await approveAndCompose(h, sc, created.runId)
})

async function renew(sc: WorkflowScenario, taskId: string | null) {
  assert.ok(taskId)
  const response = await h.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/tasks/${taskId}/authorization`,
    {
      method: 'POST',
      cookie: sc.group.account.cookie,
      body: { authorizationExpiresAt: new Date(Date.now() + 600_000).toISOString() },
    },
  )
  assert.equal(response.status, 200)
}

async function startExpiredRun(sc: WorkflowScenario) {
  const { sample, workflowId } = await createSample(h, sc, '工作流授权过期')
  return runOf(
    await h.createRun(sc, workflowId, {
      source: { ...mediaSourceOf(sample.inputs), authorizationExpiresAt: '2020-01-01T00:00:00.000Z' },
    }),
    201,
  )
}

test('即梦首段授权过期后运行失败，重复推进保留失败记录且不派发后续分段', async () => {
  const sc = await h.newScenario('jm')
  const created = await startExpiredRun(sc)
  const first = stepOf(created, 'segment-1')
  assert.equal(first.taskStatus, 'authorization_blocked')
  assert.equal(created.status, 'failed')
  assert.equal(first.status, 'failed')
  assert.deepEqual(first.error, { code: 'AUTHORIZATION_EXPIRED', retryable: false })
  assert.equal(first.output, null)
  assert.equal(first.attempts.length, 1)
  assert.deepEqual(first.attempts[0]!.error, first.error)
  assert.ok(first.completedAt)
  assert.equal(created.progress.pending, 4)
  const replay = runOf(await h.advance(sc, created.runId))
  assert.deepEqual(replay, created)
  assert.equal((await h.listTasks(sc)).length, 1)
  assert.equal(h.simulator.submissionsFor(workflowTaskIntentKey(created.runId, 'segment-1', 1)).length, 0)
})

test('画布授权阻塞后续做沿用已续权任务，成功节点不重跑', async () => {
  const sc = await h.newScenario('ic')
  const created = await startExpiredRun(sc)
  assert.equal(created.progress.failed, 2)
  const source = stepOf(created, 'node-source')
  const style = stepOf(created, 'node-style')
  await renew(sc, source.taskId)
  const partial = runOf(await h.resume(sc, created.runId))
  const active = stepOf(partial, 'node-source')
  assert.equal(active.taskId, source.taskId)
  assert.equal(active.status, 'running')
  assert.equal(active.attempts.length, 1)
  assert.equal(active.attempts[0]!.error, undefined)
  assert.equal(partial.status, 'failed')
  assert.equal(stepOf(partial, 'node-style').taskId, style.taskId)
  assert.equal(stepOf(partial, 'node-merge').status, 'pending')
  const execution = h.execution(sc, workflowTaskIntentKey(created.runId, 'node-source', 1))
  assert.ok(execution)
  h.simulator.complete(execution.executionId)
  const done = stepOf(runOf(await h.advance(sc, created.runId)), 'node-source')
  assert.equal(done.status, 'succeeded')
  await renew(sc, style.taskId)
  const resumed = runOf(await h.resume(sc, created.runId))
  assert.equal(resumed.status, 'waiting')
  assert.deepEqual(stepOf(resumed, 'node-source'), done)
  assert.equal(stepOf(resumed, 'node-style').taskId, style.taskId)
  assert.equal((await h.listTasks(sc)).length, 2)
})

test('剪辑样片单独续权后完成，保留预览结果、审批决定和原尝试', async () => {
  const sc = await h.newScenario('cy')
  const { runId, steps } = await startExpiredRun(sc)
  await renew(sc, steps[0]!.taskId)
  const preview = runOf(await h.resume(sc, runId))
  assert.equal(preview.status, 'waiting')
  const draft = h.execution(sc, workflowTaskIntentKey(runId, 'draft-preview', 1))
  assert.ok(draft)
  h.simulator.complete(draft.executionId)
  assert.equal(runOf(await h.advance(sc, runId)).status, 'waiting_confirmation')
  const approved = runOf(await h.decide(sc, runId, 'approval-gate', { decision: 'approve' }))
  const blocked = stepOf(approved, 'sample-render')
  assert.equal(approved.status, 'failed')
  assert.equal(blocked.taskStatus, 'authorization_blocked')
  await renew(sc, blocked.taskId)
  const resumed = runOf(await h.resume(sc, runId))
  assert.equal(resumed.status, 'waiting')
  const render = h.execution(sc, workflowTaskIntentKey(runId, 'sample-render', 1))
  assert.ok(render)
  h.simulator.complete(render.executionId)
  const done = runOf(await h.advance(sc, runId))
  assert.equal(done.status, 'succeeded')
  assert.deepEqual(stepOf(done, 'draft-preview'), stepOf(approved, 'draft-preview'))
  assert.deepEqual(stepOf(done, 'approval-gate'), stepOf(approved, 'approval-gate'))
  const result = stepOf(done, 'sample-render')
  assert.equal(result.taskId, blocked.taskId)
  assert.equal(result.attempts.length, 1)
  assert.equal(result.attempts[0]!.status, 'succeeded')
  assert.equal(result.attempts[0]!.error, undefined)
  assert.equal((await h.listTasks(sc)).length, 2)
})
