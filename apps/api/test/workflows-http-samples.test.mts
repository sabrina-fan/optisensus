import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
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
