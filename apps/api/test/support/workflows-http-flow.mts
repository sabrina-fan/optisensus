import assert from 'node:assert/strict'
import { workflowTaskIntentKey } from '../../src/workflows/task-request.ts'
import {
  runOf,
  sampleOf,
  stepOf,
  workflowListOf,
  workflowOf,
  workflowPath,
  type WorkflowHarness,
  type WorkflowRunView,
  type WorkflowSampleView,
  type WorkflowScenario,
  type WorkflowStepView,
} from './workflows-http-harness.mts'

export function mutableDefinition(sample: WorkflowSampleView) {
  return JSON.parse(JSON.stringify(sample.definition)) as {
    kind: string
    inputs: { name: string; type: string }[]
    steps: Record<string, unknown>[]
  }
}

export async function createSample(
  h: WorkflowHarness,
  sc: WorkflowScenario,
  name: string,
): Promise<{ sample: WorkflowSampleView; workflowId: string }> {
  const sample = sampleOf(await h.samples(sc))
  const workflow = workflowOf(await h.createWorkflow(sc, { name, definition: sample.definition }), 201)
  return { sample, workflowId: workflow.workflowId }
}

export async function failInitialCanvasNodes(
  h: WorkflowHarness,
  sc: WorkflowScenario,
  runId: string,
  sourceInitial: WorkflowStepView,
): Promise<void> {
  const sourceExec = h.execution(sc, workflowTaskIntentKey(runId, 'node-source', 1))
  const styleExec = h.execution(sc, workflowTaskIntentKey(runId, 'node-style', 1))
  assert.ok(sourceExec && styleExec)
  h.simulator.complete(sourceExec.executionId)
  const afterSource = runOf(await h.advance(sc, runId), 200)
  assert.equal(afterSource.status, 'waiting')
  assert.equal(stepOf(afterSource, 'node-source').status, 'succeeded')
  assert.equal(stepOf(afterSource, 'node-source').taskId, sourceInitial.taskId)
  assert.equal(stepOf(afterSource, 'node-style').status, 'running')
  assert.equal(stepOf(afterSource, 'node-merge').status, 'pending')
  assert.equal((await h.listTasks(sc)).length, 2)

  h.simulator.fail(styleExec.executionId, 'PROVIDER_ERROR')
  const failed = runOf(await h.advance(sc, runId), 200)
  assert.equal(failed.status, 'failed')
  assert.ok(failed.completedAt)
  const styleFailed = stepOf(failed, 'node-style')
  assert.equal(styleFailed.status, 'failed')
  assert.equal(styleFailed.attempt, 1)
  assert.equal(styleFailed.attempts.length, 1)
  assert.equal((styleFailed.error as { code: string }).code, 'PROVIDER_ERROR')
  assert.equal(stepOf(failed, 'node-source').status, 'succeeded')
  assert.equal(stepOf(failed, 'node-merge').status, 'pending')
}

type ResumeCanvasOptions = {
  h: WorkflowHarness
  sc: WorkflowScenario
  runId: string
  sourceInitial: WorkflowStepView
  styleInitial: WorkflowStepView
  styleKey: string
}

export async function resumeCanvasStyle(options: ResumeCanvasOptions): Promise<WorkflowStepView> {
  const { h, sc, runId, sourceInitial, styleInitial, styleKey } = options
  const resumed = runOf(await h.resume(sc, runId), 200)
  assert.equal(resumed.status, 'waiting')
  const sourceKept = stepOf(resumed, 'node-source')
  assert.equal(sourceKept.status, 'succeeded')
  assert.equal(sourceKept.attempt, 1)
  assert.equal(sourceKept.taskId, sourceInitial.taskId)
  assert.equal(sourceKept.attempts.length, 1)
  const styleRetry = stepOf(resumed, 'node-style')
  assert.equal(styleRetry.status, 'running')
  assert.equal(styleRetry.attempt, 2)
  assert.equal(styleRetry.attempts.length, 2)
  assert.equal(styleRetry.attempts[0]!.status, 'failed')
  assert.equal(styleRetry.attempts[1]!.status, 'running')
  assert.notEqual(styleRetry.taskId, styleInitial.taskId)
  assert.equal(stepOf(resumed, 'node-merge').status, 'pending')
  assert.equal((await h.listTasks(sc)).length, 3)
  assert.equal(h.simulator.submissionsFor(styleKey).length, 1)
  return styleRetry
}

export async function finishCanvasMerge(
  h: WorkflowHarness,
  sc: WorkflowScenario,
  runId: string,
  styleInitial: WorkflowStepView,
  styleRetry: WorkflowStepView,
): Promise<WorkflowRunView> {
  const styleExec2 = h.execution(sc, workflowTaskIntentKey(runId, 'node-style', 2))
  assert.ok(styleExec2)
  h.simulator.complete(styleExec2.executionId)
  const afterStyle = runOf(await h.advance(sc, runId), 200)
  assert.equal(afterStyle.status, 'waiting')
  const styleDone = stepOf(afterStyle, 'node-style')
  assert.equal(styleDone.status, 'succeeded')
  assert.equal(styleDone.attempt, 2)
  assert.deepEqual(
    styleDone.attempts.map((attempt) => [attempt.attempt, attempt.status]),
    [
      [1, 'failed'],
      [2, 'succeeded'],
    ],
  )
  assert.equal(styleDone.attempts[0]!.taskId, styleInitial.taskId)
  assert.equal(styleDone.attempts[1]!.taskId, styleRetry.taskId)
  const mergeStarted = stepOf(afterStyle, 'node-merge')
  assert.equal(mergeStarted.status, 'running')
  assert.equal(mergeStarted.attempt, 1)
  assert.equal((await h.listTasks(sc)).length, 4)

  const mergeExec = h.execution(sc, workflowTaskIntentKey(runId, 'node-merge', 1))
  assert.ok(mergeExec)
  h.simulator.complete(mergeExec.executionId)
  const done = runOf(await h.advance(sc, runId), 200)
  assert.equal(done.status, 'succeeded')
  assert.ok(done.completedAt)
  assert.equal(done.progress.succeeded, 3)
  assert.equal(done.progress.pending, 0)
  assert.equal(stepOf(done, 'node-source').attempts.length, 1)
  assert.equal(stepOf(done, 'node-merge').taskId, mergeStarted.taskId)
  return done
}

export async function advanceEditingToFailedRender(
  h: WorkflowHarness,
  sc: WorkflowScenario,
  created: WorkflowRunView,
): Promise<WorkflowStepView> {
  const premature = await h.decide(sc, created.runId, 'approval-gate', { decision: 'approve' })
  assert.equal(premature.status, 409)
  assert.equal((premature.body as { code: string }).code, 'WORKFLOW_STEP_NOT_WAITING')
  const invalidDecision = await h.decide(sc, created.runId, 'approval-gate', { decision: 'maybe' })
  assert.equal(invalidDecision.status, 400)
  assert.equal((invalidDecision.body as { code: string }).code, 'INVALID_INPUT')

  const draftExec = h.execution(sc, workflowTaskIntentKey(created.runId, 'draft-preview', 1))
  assert.ok(draftExec)
  h.simulator.complete(draftExec.executionId)
  const gated = runOf(await h.advance(sc, created.runId), 200)
  assert.equal(gated.status, 'waiting_confirmation')
  assert.equal(stepOf(gated, 'draft-preview').status, 'succeeded')
  const gate = stepOf(gated, 'approval-gate')
  assert.equal(gate.status, 'waiting_confirmation')
  assert.equal(gate.type, 'confirm')
  assert.equal(gate.attempt, 0)
  assert.equal(gate.taskId, null)
  assert.ok(gate.startedAt)
  assert.equal(stepOf(gated, 'sample-render').status, 'pending')
  assert.equal((await h.listTasks(sc)).length, 1)

  const approved = runOf(await h.decide(sc, created.runId, 'approval-gate', { decision: 'approve' }), 200)
  assert.equal(approved.status, 'waiting')
  const gateDone = stepOf(approved, 'approval-gate')
  assert.equal(gateDone.status, 'succeeded')
  assert.equal(gateDone.decision?.decision, 'approve')
  assert.ok(gateDone.decision?.decidedBy)
  const renderInitial = stepOf(approved, 'sample-render')
  assert.equal(renderInitial.status, 'running')
  assert.equal(renderInitial.attempt, 1)
  assert.equal((await h.listTasks(sc)).length, 2)

  const renderExec1 = h.execution(sc, workflowTaskIntentKey(created.runId, 'sample-render', 1))
  assert.ok(renderExec1)
  h.simulator.fail(renderExec1.executionId, 'MODEL_ERROR')
  const failed = runOf(await h.advance(sc, created.runId), 200)
  assert.equal(failed.status, 'failed')
  assert.equal(stepOf(failed, 'sample-render').status, 'failed')
  assert.equal(stepOf(failed, 'approval-gate').status, 'succeeded')
  return gateDone
}

export async function resumeEditingRender(
  h: WorkflowHarness,
  sc: WorkflowScenario,
  created: WorkflowRunView,
  gateDone: WorkflowStepView,
): Promise<WorkflowStepView> {
  const resumed = runOf(await h.resume(sc, created.runId), 200)
  assert.equal(resumed.status, 'waiting')
  assert.equal(stepOf(resumed, 'draft-preview').status, 'succeeded')
  assert.equal(stepOf(resumed, 'draft-preview').attempt, 1)
  assert.equal(stepOf(resumed, 'draft-preview').taskId, stepOf(created, 'draft-preview').taskId)
  const gateKept = stepOf(resumed, 'approval-gate')
  assert.equal(gateKept.status, 'succeeded')
  assert.equal(gateKept.decision?.decision, 'approve')
  assert.equal(gateKept.decision?.decidedAt, gateDone.decision?.decidedAt)
  const renderRetry = stepOf(resumed, 'sample-render')
  assert.equal(renderRetry.status, 'running')
  assert.equal(renderRetry.attempt, 2)
  assert.equal(renderRetry.attempts.length, 2)
  assert.equal(renderRetry.attempts[0]!.status, 'failed')
  assert.equal(renderRetry.attempts[1]!.status, 'running')
  assert.equal((await h.listTasks(sc)).length, 3)
  const renderKey1 = workflowTaskIntentKey(created.runId, 'sample-render', 1)
  assert.equal(h.simulator.submissionsFor(renderKey1).length, 1)
  return renderRetry
}

export async function completeEditingRender(
  h: WorkflowHarness,
  sc: WorkflowScenario,
  runId: string,
): Promise<void> {
  const renderExec2 = h.execution(sc, workflowTaskIntentKey(runId, 'sample-render', 2))
  assert.ok(renderExec2)
  h.simulator.complete(renderExec2.executionId)
  const done = runOf(await h.advance(sc, runId), 200)
  assert.equal(done.status, 'succeeded')
  assert.equal(stepOf(done, 'sample-render').attempt, 2)
  assert.deepEqual(
    stepOf(done, 'sample-render').attempts.map((attempt) => attempt.status),
    ['failed', 'succeeded'],
  )
}

export async function rejectAndRetryEditing(
  h: WorkflowHarness,
  sc: WorkflowScenario,
  workflowId: string,
  sample: WorkflowSampleView,
): Promise<void> {
  const second = runOf(await h.createRun(sc, workflowId, sample.inputs), 201)
  const secondDraftExec = h.execution(sc, workflowTaskIntentKey(second.runId, 'draft-preview', 1))
  assert.ok(secondDraftExec)
  h.simulator.complete(secondDraftExec.executionId)
  const secondGated = runOf(await h.advance(sc, second.runId), 200)
  assert.equal(secondGated.status, 'waiting_confirmation')
  const rejected = runOf(await h.decide(sc, second.runId, 'approval-gate', { decision: 'reject' }), 200)
  assert.equal(rejected.status, 'failed')
  const rejectedGate = stepOf(rejected, 'approval-gate')
  assert.equal(rejectedGate.status, 'failed')
  assert.equal(rejectedGate.decision?.decision, 'reject')
  assert.equal((rejectedGate.error as { code: string }).code, 'WORKFLOW_CONFIRM_REJECTED')
  assert.equal(stepOf(rejected, 'sample-render').status, 'pending')
  assert.equal(stepOf(rejected, 'draft-preview').status, 'succeeded')
  assert.equal((await h.listTasks(sc)).length, 4)

  const reopened = runOf(await h.resume(sc, second.runId), 200)
  assert.equal(reopened.status, 'waiting_confirmation')
  const reopenedGate = stepOf(reopened, 'approval-gate')
  assert.equal(reopenedGate.status, 'waiting_confirmation')
  assert.equal(reopenedGate.decision, null)
  assert.equal(reopenedGate.error, null)
  assert.equal(reopenedGate.attempt, 0)
  assert.equal(stepOf(reopened, 'draft-preview').taskId, stepOf(second, 'draft-preview').taskId)
  assert.equal(stepOf(reopened, 'sample-render').status, 'pending')
  assert.equal((await h.listTasks(sc)).length, 4)

  const approvedAgain = runOf(await h.decide(sc, second.runId, 'approval-gate', { decision: 'approve' }), 200)
  const renderSecond = stepOf(approvedAgain, 'sample-render')
  assert.equal(renderSecond.status, 'running')
  assert.equal(renderSecond.attempt, 1)
  assert.equal((await h.listTasks(sc)).length, 5)
  const renderSecondExec = h.execution(sc, workflowTaskIntentKey(second.runId, 'sample-render', 1))
  assert.ok(renderSecondExec)
  h.simulator.complete(renderSecondExec.executionId)
  const secondDone = runOf(await h.advance(sc, second.runId), 200)
  assert.equal(secondDone.status, 'succeeded')
  assert.equal(stepOf(secondDone, 'sample-render').attempts.length, 1)
}

export async function completeInitialSegments(
  h: WorkflowHarness,
  sc: WorkflowScenario,
  runId: string,
): Promise<{ segment1Task: string | null; segment2Task: string | null }> {
  for (const [stepId, nextId] of [
    ['segment-1', 'segment-2'],
    ['segment-2', 'segment-3'],
  ] as const) {
    const exec = h.execution(sc, workflowTaskIntentKey(runId, stepId, 1))
    assert.ok(exec)
    h.simulator.complete(exec.executionId)
    const advanced = runOf(await h.advance(sc, runId), 200)
    assert.equal(stepOf(advanced, stepId).status, 'succeeded')
    assert.equal(stepOf(advanced, nextId).status, 'running')
  }
  assert.equal((await h.listTasks(sc)).length, 3)
  const latest = runOf(await h.getRun(sc, runId), 200)
  return {
    segment1Task: stepOf(latest, 'segment-1').taskId,
    segment2Task: stepOf(latest, 'segment-2').taskId,
  }
}

export async function approveAndCompose(
  h: WorkflowHarness,
  sc: WorkflowScenario,
  runId: string,
): Promise<void> {
  const approved = runOf(await h.decide(sc, runId, 'review-gate', { decision: 'approve' }), 200)
  assert.equal(approved.status, 'waiting')
  assert.equal(stepOf(approved, 'review-gate').status, 'succeeded')
  assert.equal(stepOf(approved, 'compose').status, 'running')
  assert.equal((await h.listTasks(sc)).length, 5)
  const composeExec = h.execution(sc, workflowTaskIntentKey(runId, 'compose', 1))
  assert.ok(composeExec)
  h.simulator.complete(composeExec.executionId)
  const done = runOf(await h.advance(sc, runId), 200)
  assert.equal(done.status, 'succeeded')
  assert.equal(done.progress.succeeded, 5)
  assert.equal(done.progress.total, 5)
}

export async function assertViewerIsolation(
  h: WorkflowHarness,
  owner: WorkflowScenario,
  workflowId: string,
): Promise<void> {
  const viewer = await h.addViewer(owner)
  const viewerSamples = await h.request(workflowPath(owner, '/samples'), { cookie: viewer.cookie })
  assert.equal(viewerSamples.status, 200)
  const viewerList = await h.request(workflowPath(owner), { cookie: viewer.cookie })
  assert.equal(viewerList.status, 200)
  assert.equal(workflowListOf(viewerList).length, 1)
  const viewerGet = await h.request(workflowPath(owner, `/${workflowId}`), { cookie: viewer.cookie })
  assert.equal(viewerGet.status, 200)
  const viewerCreate = await h.request(workflowPath(owner), {
    method: 'POST',
    cookie: viewer.cookie,
    body: { name: '只读写入', definition: sampleOf(viewerSamples).definition },
  })
  assert.equal(viewerCreate.status, 403)
  assert.equal((viewerCreate.body as { code: string }).code, 'ROLE_FORBIDDEN')
  const viewerRun = await h.request(workflowPath(owner, `/${workflowId}/runs`), {
    method: 'POST',
    cookie: viewer.cookie,
    body: { inputs: {} },
  })
  assert.equal(viewerRun.status, 403)
  assert.equal((viewerRun.body as { code: string }).code, 'ROLE_FORBIDDEN')
  const viewerResume = await h.request(workflowPath(owner, '/runs/wfr_missing/resume'), {
    method: 'POST',
    cookie: viewer.cookie,
  })
  assert.equal(viewerResume.status, 403)
  assert.equal((viewerResume.body as { code: string }).code, 'ROLE_FORBIDDEN')
}
