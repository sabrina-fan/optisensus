import { expect, type Page } from '@playwright/test'
import {
  completeExecution,
  decideStep,
  expectAttemptCount,
  expectAttemptStatus,
  expectBanner,
  expectCycleRejected,
  expectMissingRejected,
  expectReadonly,
  expectRunStatus,
  expectStepStatus,
  failExecution,
  refreshRun,
  resumeRun,
  startSampleRun,
  stepTaskId,
} from './sh-005-workflow-web-flow.mts'
import { workflowScreenshot, type WorkflowWebServices } from './sh-005-workflow-web-services.mts'

type CanvasState = { runId: string; sourceTask: string; styleTask: string }

type EditingState = {
  runId: string
  draftTask: string
  gateDecision: string
  renderTask: string
}

type SegmentState = {
  runId: string
  seg1Task: string
  seg2Task: string
  seg3Task: string
}

export async function runCanvasToFailure(page: Page, services: WorkflowWebServices): Promise<CanvasState> {
  await expect(page.getByTestId('workflow-sample')).toHaveAttribute('data-kind', 'canvas-nodes')
  const runId = await startSampleRun(page)
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'node-source', 'running', 1)
  await expectStepStatus(page, 'node-style', 'running', 1)
  await expectStepStatus(page, 'node-merge', 'pending', 0)
  await workflowScreenshot(page, '01-canvas-waiting.png')

  await completeExecution(services, 'ic', runId, 'node-source')
  await refreshRun(page, runId)
  await expectStepStatus(page, 'node-source', 'succeeded', 1)
  await expectStepStatus(page, 'node-style', 'running', 1)
  await expectStepStatus(page, 'node-merge', 'pending', 0)
  const sourceTask = await stepTaskId(page, 'node-source')

  await failExecution(services, 'ic', runId, 'node-style', 'PROVIDER_ERROR')
  await refreshRun(page, runId)
  await expectRunStatus(page, 'failed')
  await expectBanner(page, 'failed')
  await expectStepStatus(page, 'node-style', 'failed', 1)
  await expectStepStatus(page, 'node-merge', 'pending', 0)
  await expect(page.getByTestId('workflow-step-error-node-style')).toContainText('PROVIDER_ERROR')
  const styleTask = await stepTaskId(page, 'node-style')
  await workflowScreenshot(page, '02-canvas-failed.png')
  return { runId, sourceTask, styleTask }
}

export async function resumeCanvasAndFinish(
  page: Page,
  services: WorkflowWebServices,
  state: CanvasState,
): Promise<void> {
  await resumeRun(page, state.runId)
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'node-source', 'succeeded', 1)
  await expectAttemptCount(page, 'node-source', 1)
  const keptSourceTask = await stepTaskId(page, 'node-source')
  expect(keptSourceTask).toBe(state.sourceTask)
  await expectStepStatus(page, 'node-style', 'running', 2)
  await expectAttemptCount(page, 'node-style', 2)
  await expectAttemptStatus(page, 'node-style', 1, 'failed')
  await expectAttemptStatus(page, 'node-style', 2, 'running')
  await expect(page.getByTestId('workflow-step-attempt-node-style-1')).toHaveAttribute(
    'data-task-id',
    state.styleTask,
  )
  const retryTask = await stepTaskId(page, 'node-style')
  expect(retryTask).not.toBe(state.styleTask)
  await expectStepStatus(page, 'node-merge', 'pending', 0)
  await workflowScreenshot(page, '03-canvas-resumed.png')

  await completeExecution(services, 'ic', state.runId, 'node-style', 2)
  await refreshRun(page, state.runId)
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'node-style', 'succeeded', 2)
  await expectAttemptStatus(page, 'node-style', 1, 'failed')
  await expectAttemptStatus(page, 'node-style', 2, 'succeeded')
  await expect(page.getByTestId('workflow-step-attempt-node-style-2')).toHaveAttribute(
    'data-task-id',
    retryTask,
  )
  await expectStepStatus(page, 'node-merge', 'running', 1)
  const mergeTask = await stepTaskId(page, 'node-merge')

  await completeExecution(services, 'ic', state.runId, 'node-merge')
  await refreshRun(page, state.runId)
  await expectRunStatus(page, 'succeeded')
  await expectBanner(page, 'succeeded')
  await expectStepStatus(page, 'node-merge', 'succeeded', 1)
  await expectStepStatus(page, 'node-source', 'succeeded', 1)
  expect(await stepTaskId(page, 'node-merge')).toBe(mergeTask)
  expect(await stepTaskId(page, 'node-source')).toBe(state.sourceTask)
  await expect(page.getByTestId('workflow-resume-run')).toHaveCount(0)
  await expect(page.locator('[data-testid="workflow-progress"] [data-kind="succeeded"]')).toContainText('3')
  await workflowScreenshot(page, '04-canvas-succeeded.png')
}

export async function runEditingToFailure(page: Page, services: WorkflowWebServices): Promise<EditingState> {
  await expect(page.getByTestId('workflow-sample')).toHaveAttribute('data-kind', 'editing-approval')
  const runId = await startSampleRun(page)
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'draft-preview', 'running', 1)
  await expectStepStatus(page, 'approval-gate', 'pending', 0)
  await expectStepStatus(page, 'sample-render', 'pending', 0)

  await completeExecution(services, 'cy', runId, 'draft-preview')
  await refreshRun(page, runId)
  await expectRunStatus(page, 'waiting_confirmation')
  await expectBanner(page, 'gate')
  await expectStepStatus(page, 'draft-preview', 'succeeded', 1)
  await expectStepStatus(page, 'approval-gate', 'waiting_confirmation', 0)
  await expect(page.getByTestId('workflow-step-task-approval-gate')).toHaveText('—')
  await expectStepStatus(page, 'sample-render', 'pending', 0)
  await expect(page.getByTestId('workflow-approve-approval-gate')).toBeVisible()
  await expect(page.getByTestId('workflow-reject-approval-gate')).toBeVisible()
  const draftTask = await stepTaskId(page, 'draft-preview')
  await workflowScreenshot(page, '05-editing-gate.png')

  await decideStep(page, runId, 'approval-gate', 'approve')
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'approval-gate', 'succeeded', 0)
  await expect(page.getByTestId('workflow-step-decision-approval-gate')).toHaveAttribute(
    'data-decision',
    'approve',
  )
  const gateDecision = await page.getByTestId('workflow-step-decision-approval-gate').innerText()
  await expectStepStatus(page, 'sample-render', 'running', 1)
  const renderTask = await stepTaskId(page, 'sample-render')

  await failExecution(services, 'cy', runId, 'sample-render', 'MODEL_ERROR')
  await refreshRun(page, runId)
  await expectRunStatus(page, 'failed')
  await expectBanner(page, 'failed')
  await expectStepStatus(page, 'sample-render', 'failed', 1)
  await expectStepStatus(page, 'approval-gate', 'succeeded', 0)
  await expectStepStatus(page, 'draft-preview', 'succeeded', 1)
  await workflowScreenshot(page, '06-editing-render-failed.png')
  return { runId, draftTask, gateDecision, renderTask }
}

export async function resumeEditingAndFinish(
  page: Page,
  services: WorkflowWebServices,
  state: EditingState,
): Promise<void> {
  await resumeRun(page, state.runId)
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'draft-preview', 'succeeded', 1)
  expect(await stepTaskId(page, 'draft-preview')).toBe(state.draftTask)
  await expectStepStatus(page, 'approval-gate', 'succeeded', 0)
  await expect(page.getByTestId('workflow-step-decision-approval-gate')).toHaveText(state.gateDecision)
  await expectStepStatus(page, 'sample-render', 'running', 2)
  await expectAttemptCount(page, 'sample-render', 2)
  await expectAttemptStatus(page, 'sample-render', 1, 'failed')
  await expectAttemptStatus(page, 'sample-render', 2, 'running')
  await expect(page.getByTestId('workflow-step-attempt-sample-render-1')).toHaveAttribute(
    'data-task-id',
    state.renderTask,
  )
  const retryTask = await stepTaskId(page, 'sample-render')
  expect(retryTask).not.toBe(state.renderTask)
  await workflowScreenshot(page, '07-editing-resumed.png')

  await completeExecution(services, 'cy', state.runId, 'sample-render', 2)
  await refreshRun(page, state.runId)
  await expectRunStatus(page, 'succeeded')
  await expectBanner(page, 'succeeded')
  await expectStepStatus(page, 'sample-render', 'succeeded', 2)
  await expectAttemptStatus(page, 'sample-render', 1, 'failed')
  await expectAttemptStatus(page, 'sample-render', 2, 'succeeded')
  await workflowScreenshot(page, '08-editing-succeeded.png')
}

export async function rejectAndReopenEditing(page: Page, services: WorkflowWebServices): Promise<void> {
  const runId = await startSampleRun(page)
  await completeExecution(services, 'cy', runId, 'draft-preview')
  await refreshRun(page, runId)
  await expectRunStatus(page, 'waiting_confirmation')
  await expectBanner(page, 'gate')
  const draftTask = await stepTaskId(page, 'draft-preview')
  await decideStep(page, runId, 'approval-gate', 'reject')
  await expectRunStatus(page, 'failed')
  await expectBanner(page, 'failed')
  await expectStepStatus(page, 'approval-gate', 'failed', 0)
  await expect(page.getByTestId('workflow-step-decision-approval-gate')).toHaveAttribute(
    'data-decision',
    'reject',
  )
  await expect(page.getByTestId('workflow-step-error-approval-gate')).toContainText(
    'WORKFLOW_CONFIRM_REJECTED',
  )
  await expectStepStatus(page, 'sample-render', 'pending', 0)
  await expectStepStatus(page, 'draft-preview', 'succeeded', 1)
  await workflowScreenshot(page, '09-editing-rejected.png')

  await resumeRun(page, runId)
  await expectRunStatus(page, 'waiting_confirmation')
  await expectBanner(page, 'gate')
  await expectStepStatus(page, 'approval-gate', 'waiting_confirmation', 0)
  await expect(page.getByTestId('workflow-step-decision-approval-gate')).toHaveCount(0)
  await expect(page.getByTestId('workflow-step-error-approval-gate')).toHaveCount(0)
  expect(await stepTaskId(page, 'draft-preview')).toBe(draftTask)
  await expect(page.getByTestId('workflow-approve-approval-gate')).toBeVisible()
  await workflowScreenshot(page, '10-editing-reopened.png')

  await decideStep(page, runId, 'approval-gate', 'approve')
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'sample-render', 'running', 1)
  await completeExecution(services, 'cy', runId, 'sample-render')
  await refreshRun(page, runId)
  await expectRunStatus(page, 'succeeded')
  await expectBanner(page, 'succeeded')
}

export async function runSegmentToFailure(page: Page, services: WorkflowWebServices): Promise<SegmentState> {
  await expect(page.getByTestId('workflow-sample')).toHaveAttribute('data-kind', 'segment-review')
  const runId = await startSampleRun(page)
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'segment-1', 'running', 1)
  await expectStepStatus(page, 'segment-2', 'pending', 0)
  await completeExecution(services, 'jm', runId, 'segment-1')
  await refreshRun(page, runId)
  await expectStepStatus(page, 'segment-1', 'succeeded', 1)
  await expectStepStatus(page, 'segment-2', 'running', 1)
  const seg1Task = await stepTaskId(page, 'segment-1')

  await completeExecution(services, 'jm', runId, 'segment-2')
  await refreshRun(page, runId)
  await expectStepStatus(page, 'segment-2', 'succeeded', 1)
  await expectStepStatus(page, 'segment-3', 'running', 1)
  const seg2Task = await stepTaskId(page, 'segment-2')

  await failExecution(services, 'jm', runId, 'segment-3', 'NARRATION_ERROR')
  await refreshRun(page, runId)
  await expectRunStatus(page, 'failed')
  await expectBanner(page, 'failed')
  await expectStepStatus(page, 'segment-3', 'failed', 1)
  await expectStepStatus(page, 'review-gate', 'pending', 0)
  await expectStepStatus(page, 'compose', 'pending', 0)
  const seg3Task = await stepTaskId(page, 'segment-3')
  await workflowScreenshot(page, '11-segment-failed.png')
  return { runId, seg1Task, seg2Task, seg3Task }
}

export async function resumeSegmentAndComplete(
  page: Page,
  services: WorkflowWebServices,
  state: SegmentState,
): Promise<void> {
  await resumeRun(page, state.runId)
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'segment-1', 'succeeded', 1)
  await expectStepStatus(page, 'segment-2', 'succeeded', 1)
  await expectAttemptCount(page, 'segment-1', 1)
  await expectAttemptCount(page, 'segment-2', 1)
  expect(await stepTaskId(page, 'segment-1')).toBe(state.seg1Task)
  expect(await stepTaskId(page, 'segment-2')).toBe(state.seg2Task)
  await expectStepStatus(page, 'segment-3', 'running', 2)
  await expectAttemptCount(page, 'segment-3', 2)
  await expectAttemptStatus(page, 'segment-3', 1, 'failed')
  await expectAttemptStatus(page, 'segment-3', 2, 'running')
  const retryTask = await stepTaskId(page, 'segment-3')
  expect(retryTask).not.toBe(state.seg3Task)
  await expectStepStatus(page, 'review-gate', 'pending', 0)
  await workflowScreenshot(page, '12-segment-resumed.png')

  await completeExecution(services, 'jm', state.runId, 'segment-3', 2)
  await refreshRun(page, state.runId)
  await expectRunStatus(page, 'waiting_confirmation')
  await expectBanner(page, 'gate')
  await expectStepStatus(page, 'segment-3', 'succeeded', 2)
  await expectAttemptStatus(page, 'segment-3', 1, 'failed')
  await expectAttemptStatus(page, 'segment-3', 2, 'succeeded')
  await expectStepStatus(page, 'review-gate', 'waiting_confirmation', 0)
  await expectStepStatus(page, 'compose', 'pending', 0)
  await expect(page.getByTestId('workflow-approve-review-gate')).toBeVisible()
  await workflowScreenshot(page, '13-segment-gate.png')

  await decideStep(page, state.runId, 'review-gate', 'approve')
  await expectRunStatus(page, 'waiting')
  await expectStepStatus(page, 'review-gate', 'succeeded', 0)
  await expectStepStatus(page, 'compose', 'running', 1)
  await completeExecution(services, 'jm', state.runId, 'compose')
  await refreshRun(page, state.runId)
  await expectRunStatus(page, 'succeeded')
  await expectBanner(page, 'succeeded')
  await expectStepStatus(page, 'compose', 'succeeded', 1)
  await expect(page.locator('[data-testid="workflow-progress"] [data-kind="succeeded"]')).toContainText('5')
  await workflowScreenshot(page, '14-segment-succeeded.png')
}

export async function verifyRejections(page: Page): Promise<void> {
  const before = await page.getByTestId('workflow-run-item').count()
  await page.getByText('高级验证', { exact: true }).press('Enter')
  await expectCycleRejected(page, before)
  await workflowScreenshot(page, '15-reject-cycle.png')
  await expectMissingRejected(page, before)
  await workflowScreenshot(page, '16-reject-missing.png')
  await expect(page.getByTestId('workflow-run-item')).toHaveCount(before)
}

export async function verifyReadonlyViewer(page: Page): Promise<void> {
  await expectReadonly(page)
  expect(await page.getByTestId('workflow-run-item').count()).toBeGreaterThan(0)
  await expect(page.getByTestId('workflow-refresh-run')).toBeDisabled()
  await workflowScreenshot(page, '17-readonly-viewer.png')
}
