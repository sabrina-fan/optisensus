import { expect, type Page, type Response } from '@playwright/test'
import { identity } from './identity-fixtures.mts'
import type { WorkflowWebServices, WorkflowWorkbench } from './sh-005-workflow-web-services.mts'

export async function login(
  page: Page,
  services: WorkflowWebServices,
  email = services.email,
): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openWorkbenchDetail(
  page: Page,
  services: WorkflowWebServices,
  workbench: WorkflowWorkbench,
): Promise<void> {
  await page.goto(`${services.webBase}/workbench/${workbench}?workspaceId=${services.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
}

export async function openWorkflowFromDetail(
  page: Page,
  services: WorkflowWebServices,
  workbench: WorkflowWorkbench,
): Promise<void> {
  const link = page.getByTestId('detail-workflow-link')
  await expect(link).toHaveAttribute(
    'href',
    new RegExp(`/workbench/${workbench}/projects/${services.projects[workbench]}/workflows`, 'u'),
  )
  await link.click()
  const container = page.getByTestId('workflows-page')
  await expect(container).toBeVisible()
  await expect(container).toHaveAttribute('data-workbench', workbench)
  await expect(container).toHaveAttribute('data-workspace-id', services.workspaceId)
  await expect(container).toHaveAttribute('data-project-id', services.projects[workbench])
  await expect(page.getByTestId('workflow-sample')).toBeVisible()
}

export async function openWorkflowPage(
  page: Page,
  services: WorkflowWebServices,
  workbench: WorkflowWorkbench,
): Promise<void> {
  await openWorkbenchDetail(page, services, workbench)
  await openWorkflowFromDetail(page, services, workbench)
}

function claimsOf(services: WorkflowWebServices, workbench: WorkflowWorkbench) {
  return {
    clientId: identity.clientId,
    environment: 'test',
    tenantId: identity.tenantId,
    ownerNamespace: services.namespaces[workbench],
  }
}

export function workflowIntentKey(runId: string, stepId: string, attempt = 1): string {
  return `wf-${runId}-${stepId}-${attempt}`
}

async function executionOf(
  services: WorkflowWebServices,
  workbench: WorkflowWorkbench,
  runId: string,
  stepId: string,
  attempt = 1,
) {
  const key = workflowIntentKey(runId, stepId, attempt)
  const claims = claimsOf(services, workbench)
  await expect
    .poll(() => Boolean(services.simulator.lookupByKey(claims, key)), {
      message: `等待模拟执行 ${key}`,
      timeout: 5000,
    })
    .toBe(true)
  const execution = services.simulator.lookupByKey(claims, key)
  expect(execution, `缺少模拟执行 ${key}`).toBeTruthy()
  return execution!
}

export async function completeExecution(
  services: WorkflowWebServices,
  workbench: WorkflowWorkbench,
  runId: string,
  stepId: string,
  attempt = 1,
): Promise<void> {
  const execution = await executionOf(services, workbench, runId, stepId, attempt)
  services.simulator.complete(execution.executionId)
}

export async function failExecution(
  services: WorkflowWebServices,
  workbench: WorkflowWorkbench,
  runId: string,
  stepId: string,
  code: string,
): Promise<void> {
  const execution = await executionOf(services, workbench, runId, stepId, 1)
  services.simulator.fail(execution.executionId, code)
}

export async function startSampleRun(page: Page): Promise<string> {
  const pending = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      /\/workflows\/[^/]+\/runs$/u.test(new URL(response.url()).pathname),
  )
  await page.getByTestId('workflow-start-run').click()
  const response = await pending
  expect(response.status(), '启动样例运行').toBe(201)
  const body = (await response.json()) as { run: { runId: string } }
  await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-run-id', body.run.runId)
  return body.run.runId
}

async function clickAndAwaitPost(
  page: Page,
  testId: string,
  suffix: string,
  expectedStatus = 200,
): Promise<Response> {
  const pending = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith(suffix),
  )
  await page.getByTestId(testId).click()
  const response = await pending
  expect(response.status(), `${testId} 响应`).toBe(expectedStatus)
  return response
}

export async function refreshRun(page: Page, runId: string): Promise<void> {
  await clickAndAwaitPost(page, 'workflow-refresh-run', `/runs/${runId}/advance`)
}

export async function resumeRun(page: Page, runId: string): Promise<void> {
  await clickAndAwaitPost(page, 'workflow-resume-run', `/runs/${runId}/resume`)
}

export async function decideStep(
  page: Page,
  runId: string,
  stepId: string,
  decision: 'approve' | 'reject',
): Promise<void> {
  const testId = decision === 'approve' ? `workflow-approve-${stepId}` : `workflow-reject-${stepId}`
  await clickAndAwaitPost(page, testId, `/runs/${runId}/steps/${stepId}/decision`)
}

export async function expectRunStatus(page: Page, status: string): Promise<void> {
  await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-status', status)
  await expect(page.getByTestId('workflow-run-status')).toHaveAttribute('data-status', status)
}

export async function expectStepStatus(
  page: Page,
  stepId: string,
  status: string,
  attempt?: number,
): Promise<void> {
  await expect(page.getByTestId(`workflow-step-${stepId}`)).toHaveAttribute('data-status', status)
  await expect(page.getByTestId(`workflow-step-status-${stepId}`)).toHaveAttribute('data-status', status)
  if (attempt !== undefined) {
    await expect(page.getByTestId(`workflow-step-attempt-${stepId}`)).toHaveText(String(attempt))
  }
}

export async function expectAttemptStatus(
  page: Page,
  stepId: string,
  attempt: number,
  status: string,
): Promise<void> {
  await expect(page.getByTestId(`workflow-step-attempt-${stepId}-${attempt}`)).toHaveAttribute(
    'data-status',
    status,
  )
}

export async function expectAttemptCount(page: Page, stepId: string, count: number): Promise<void> {
  await expect(page.locator(`[data-testid^="workflow-step-attempt-${stepId}-"]`)).toHaveCount(count)
}

export async function stepTaskId(page: Page, stepId: string): Promise<string> {
  const value = (await page.getByTestId(`workflow-step-task-${stepId}`).innerText()).trim()
  expect(value, `${stepId} 任务 ID`).not.toBe('')
  return value
}

export async function expectBanner(page: Page, kind: 'failed' | 'succeeded' | 'gate'): Promise<void> {
  const testId =
    kind === 'failed'
      ? 'workflow-failure-banner'
      : kind === 'succeeded'
        ? 'workflow-success-banner'
        : 'workflow-gate-banner'
  await expect(page.getByTestId(testId)).toBeVisible()
}

async function awaitRunRejection(
  page: Page,
  buttonTestId: string,
  expectedCode: string,
  expectedText: RegExp,
  previousRuns: number,
): Promise<void> {
  const pending = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      /\/workflows\/[^/]+\/runs$/u.test(new URL(response.url()).pathname),
  )
  await page.getByTestId(buttonTestId).click()
  const response = await pending
  expect(response.status(), `${expectedCode} 响应状态`).toBe(400)
  const body = (await response.json()) as { code: string }
  expect(body.code).toBe(expectedCode)
  const panel = page.getByTestId('workflow-rejection')
  await expect(panel).toHaveAttribute('data-code', expectedCode)
  await expect(panel).toContainText(expectedText)
  await expect(page.getByTestId('workflow-run-item')).toHaveCount(previousRuns)
}

export async function expectCycleRejected(page: Page, previousRuns: number): Promise<void> {
  await awaitRunRejection(
    page,
    'workflow-demo-cycle',
    'WORKFLOW_CYCLE',
    /node-source -> node-merge/u,
    previousRuns,
  )
}

export async function expectMissingRejected(page: Page, previousRuns: number): Promise<void> {
  await awaitRunRejection(page, 'workflow-demo-missing', 'WORKFLOW_INPUT_MISSING', /source/u, previousRuns)
}

export async function expectReadonly(page: Page): Promise<void> {
  await expect(page.getByTestId('workflows-page')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('workflow-readonly-note').first()).toBeVisible()
  await expect(page.getByTestId('workflow-start-run')).toBeDisabled()
  await expect(page.getByTestId('workflow-demo-cycle')).toBeDisabled()
  await expect(page.getByTestId('workflow-demo-missing')).toBeDisabled()
}
