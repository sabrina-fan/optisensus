import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type {
  StepAttempt,
  WorkflowRun,
  WorkflowSample,
  WorkflowStep,
  WorkflowStepStatus,
} from '../lib/workflow-types.ts'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { createProject, permissionApiRequest } from './support/permissions-web-api.mts'
import { login } from './support/sh-005-workflow-web-flow.mts'
import {
  startWorkflowWebServices,
  type WorkflowWebServices,
} from './support/sh-005-workflow-web-services.mts'

let services: WorkflowWebServices
const screenshotDir = resolve(root, '.cache/workflows-foundation-1229/screens/after')
const MATRIX_WIDTHS = [390, 820, 1440] as const
const MATRIX_THEMES = ['light', 'dark'] as const
const SYNTHETIC_STATUSES = [
  'pending',
  'running',
  'waiting',
  'waiting_confirmation',
  'succeeded',
  'failed',
] as const
type SyntheticStatus = (typeof SYNTHETIC_STATUSES)[number]
type StepDefinition = WorkflowSample['definition']['steps'][number]

const STEP_STATUS: Record<SyntheticStatus, (index: number) => WorkflowStepStatus> = {
  pending: () => 'pending',
  running: (index) => (index === 0 ? 'running' : 'pending'),
  waiting: (index) => (index === 0 ? 'running' : 'pending'),
  waiting_confirmation: (index) =>
    index === 0 ? 'succeeded' : index === 1 ? 'waiting_confirmation' : 'pending',
  succeeded: () => 'succeeded',
  failed: (index) => (index === 0 ? 'succeeded' : index === 1 ? 'failed' : 'pending'),
}

test.beforeAll(async () => {
  services = await startWorkflowWebServices()
  await mkdir(screenshotDir, { recursive: true })
})

test.afterAll(async () => {
  await services?.close()
})

async function sessionCookie(email: string): Promise<string> {
  const signedIn = await permissionApiRequest(services.apiBase, '/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password: services.password },
  })
  expect(signedIn.status).toBe(200)
  const cookie = signedIn.cookies.find((value) => value.startsWith('better-auth.session_token='))
  expect(cookie).toBeTruthy()
  return cookie!.split(';', 1)[0]!
}

function workflowApiBase(workbench: string, projectId: string): string {
  return (
    '/api/workbench/workspaces/' +
    encodeURIComponent(services.workspaceId) +
    '/workbenches/' +
    encodeURIComponent(workbench) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/workflows'
  )
}

function syntheticDecision(definition: StepDefinition, status: WorkflowStepStatus, createdAt: string) {
  if (definition.type !== 'confirm') return null
  if (status === 'succeeded') {
    return { decision: 'approve' as const, decidedBy: 'foundation-approver', decidedAt: createdAt }
  }
  if (status === 'failed') {
    return { decision: 'reject' as const, decidedBy: 'foundation-approver', decidedAt: createdAt }
  }
  return null
}

function syntheticAttempts(
  definition: StepDefinition,
  status: WorkflowStepStatus,
  runStatus: SyntheticStatus,
  createdAt: string,
): StepAttempt[] {
  if (status === 'pending' || status === 'waiting_confirmation') return []
  return [
    {
      attempt: 1,
      taskId: `tsk_foundation_${runStatus}_${definition.id}`,
      status,
      taskStatus: status === 'running' ? 'running' : 'completed',
      output: status === 'succeeded' ? { contentType: 'image/png' } : null,
      error:
        status === 'failed'
          ? { code: 'WORKFLOW_CONFIRM_REJECTED', message: '合成审批已退回，未执行下游步骤' }
          : null,
      startedAt: createdAt,
      completedAt: status === 'running' ? null : createdAt,
    },
  ]
}

function stepTaskStatus(active: boolean, status: WorkflowStepStatus): string | null {
  if (!active) return null
  return status === 'running' ? 'running' : 'completed'
}

function stepOutput(status: WorkflowStepStatus): unknown {
  return status === 'succeeded' ? { contentType: 'image/png', width: 1920, height: 1080 } : null
}

function syntheticStep(
  runStatus: SyntheticStatus,
  definition: StepDefinition,
  index: number,
  createdAt: string,
): WorkflowStep {
  const status = STEP_STATUS[runStatus](index)
  const active = status !== 'pending' && status !== 'waiting_confirmation'
  const taskId = active ? `tsk_foundation_${runStatus}_${definition.id}` : null
  const error =
    status === 'failed'
      ? { code: 'WORKFLOW_CONFIRM_REJECTED', message: '合成审批已退回，未执行下游步骤' }
      : null
  return {
    stepId: definition.id,
    title: definition.title,
    type: definition.type,
    action: definition.action,
    dependsOn: definition.dependsOn,
    requires: definition.requires,
    status,
    attempt: active ? 1 : 0,
    taskId,
    taskStatus: stepTaskStatus(active, status),
    output: stepOutput(status),
    error,
    decision: syntheticDecision(definition, status, createdAt),
    attempts: syntheticAttempts(definition, status, runStatus, createdAt),
    startedAt: active ? createdAt : null,
    completedAt: active && status !== 'running' ? createdAt : null,
  }
}

function syntheticProgress(steps: WorkflowStep[]): WorkflowRun['progress'] {
  return {
    total: steps.length,
    succeeded: steps.filter((step) => step.status === 'succeeded').length,
    running: steps.filter((step) => step.status === 'running').length,
    waitingConfirmation: steps.filter((step) => step.status === 'waiting_confirmation').length,
    pending: steps.filter((step) => step.status === 'pending').length,
    failed: steps.filter((step) => step.status === 'failed').length,
  }
}

function syntheticRun(sample: WorkflowSample, runStatus: SyntheticStatus, index: number): WorkflowRun {
  const createdAt = new Date(Date.UTC(2026, 11, 29, 8, index)).toISOString()
  const steps = sample.definition.steps.map((definition, stepIndex) =>
    syntheticStep(runStatus, definition, stepIndex, createdAt),
  )
  return {
    runId: `wfr_foundation_${runStatus}`,
    workflowId: `wf_foundation_${runStatus}`,
    workflowVersion: 1,
    name: `跨项目超长工作流运行名称 · ${'剪辑审批分段复核与预算核对'.repeat(4)} · ${runStatus}`,
    kind: sample.kind,
    workbench: sample.workbench,
    status: runStatus,
    inputs: sample.inputs,
    progress: syntheticProgress(steps),
    steps,
    createdAt,
    updatedAt: createdAt,
    completedAt: runStatus === 'succeeded' ? new Date(Date.UTC(2026, 11, 29, 8, 30)).toISOString() : null,
  }
}

function syntheticRuns(sample: WorkflowSample): WorkflowRun[] {
  return SYNTHETIC_STATUSES.map((status, index) => syntheticRun(sample, status, index))
}

async function longSampleFor(page: Page, projectId: string): Promise<WorkflowSample> {
  const apiBase = workflowApiBase('cy', projectId)
  const sample = await page.evaluate(async (base) => {
    const response = await fetch(base + '/samples', { cache: 'no-store' })
    return ((await response.json()) as { sample: WorkflowSample }).sample
  }, apiBase)
  return {
    ...sample,
    title: `超长剪辑审批工作流样例 · ${'逐段核对与发布前确认'.repeat(4)}`,
    description: `超长样例说明 · ${'保留审批、退回与恢复步骤。'.repeat(6)}`,
    definition: {
      ...sample.definition,
      steps: sample.definition.steps.map((step, index) => ({
        ...step,
        title: `${step.title} · 超长步骤名称 ${index + 1} ${'分段复核'.repeat(4)}`,
      })),
    },
  }
}

async function verifyStatusMatrix(page: Page, longSample: WorkflowSample): Promise<void> {
  await expect(page.getByTestId('workflow-sample-title')).toHaveText(longSample.title)
  for (const status of SYNTHETIC_STATUSES) {
    await page.locator(`[data-testid="workflow-run-item"][data-status="${status}"]`).click()
    await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-status', status)
    const pill = page.getByTestId('workflow-run-status')
    await expect(pill).toHaveAttribute('data-status', status)
    await expect(pill).toHaveClass(new RegExp(`(?:^|\\s)\\S*status_${status}(?:\\s|$)`, 'u'))
    expect(await pill.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(
      'rgba(0, 0, 0, 0)',
    )
  }
  await page.locator('[data-testid="workflow-run-item"][data-status="failed"]').click()
  await expect(page.getByTestId('workflow-failure-banner')).toBeVisible()
}

async function captureStatusMatrix(page: Page, projectId: string): Promise<void> {
  const longSample = await longSampleFor(page, projectId)
  const runs = syntheticRuns(longSample)
  await page.route(
    '**/workflows/samples',
    (route) => route.fulfill({ status: 200, json: { sample: longSample } }),
    { times: 1 },
  )
  await page.route('**/workflows/runs', (route) => route.fulfill({ status: 200, json: { runs } }), {
    times: 1,
  })
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('workflow-sample-title')).toHaveText(longSample.title)
  await expect(page.getByTestId('workflow-run-item')).toHaveCount(runs.length)
  for (const width of MATRIX_WIDTHS) {
    for (const colorScheme of MATRIX_THEMES) {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' })
      await verifyStatusMatrix(page, longSample)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: resolve(screenshotDir, `workflows-statuses-${width}-${colorScheme}.png`),
        fullPage: true,
        animations: 'disabled',
      })
    }
  }
}

test('三宽双主题验证六种运行状态与长名称', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  const ownerCookie = await sessionCookie(services.email)
  const project = await createProject(
    services.apiBase,
    ownerCookie,
    services.workspaceId,
    'cy',
    `工作流状态矩阵 ${randomUUID().slice(0, 8)}`,
  )
  const pageUrl =
    `${services.webBase}/workbench/cy/projects/${project.id}/workflows?workspaceId=` +
    encodeURIComponent(services.workspaceId)
  await page.goto(pageUrl, { waitUntil: 'networkidle' })
  await captureStatusMatrix(page, project.id)
  expect(blocked).toEqual([])
})
