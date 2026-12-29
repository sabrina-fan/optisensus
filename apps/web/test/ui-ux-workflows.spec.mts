import { test, expect, type Page } from '@playwright/test'
import { createProject } from './support/permissions-web-api.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startWorkflowWebServices,
  type WorkflowWebServices,
  type WorkflowWorkbench,
} from './support/sh-005-workflow-web-services.mts'
import {
  login,
  openWorkflowPage,
  startSampleRun,
  completeExecution,
  failExecution,
  refreshRun,
  decideStep,
  resumeRun,
  expectRunStatus,
  expectStepStatus,
} from './support/sh-005-workflow-web-flow.mts'

async function capture(page: Page, bench: WorkflowWorkbench) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: test.info().outputPath(bench + '-' + width + '-' + colorScheme + '.png'),
        fullPage: true,
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}

async function reject(page: Page, s: WorkflowWebServices, bench: WorkflowWorkbench, id: string) {
  if (bench === 'ic') {
    await completeExecution(s, bench, id, 'node-source')
    await failExecution(s, bench, id, 'node-style', 'PROVIDER_ERROR')
    await refreshRun(page, id)
  } else {
    const gate = bench === 'cy' ? 'approval-gate' : 'review-gate'
    for (const step of bench === 'cy' ? ['draft-preview'] : ['segment-1', 'segment-2', 'segment-3']) {
      await completeExecution(s, bench, id, step)
      await refreshRun(page, id)
    }
    await expectRunStatus(page, 'waiting_confirmation')
    await page.getByRole('link', { name: '查看待确认步骤' }).press('Enter')
    await expect(page.getByTestId('workflow-step-' + gate)).toBeFocused()
    await decideStep(page, id, gate, 'reject')
    await expectStepStatus(page, gate, 'failed', 0)
  }
  await expectRunStatus(page, 'failed')
}

const rejectedSteps = {
  ic: ['node-style', '取风格参考帧节点'],
  cy: ['approval-gate', '人工审批确认'],
  jm: ['review-gate', '分段复核确认'],
} as const

function stepDetail(page: Page, bench: WorkflowWorkbench) {
  const [id, title] = rejectedSteps[bench]
  const step = page.getByRole('region', { name: '时间线', exact: true }).getByTestId('workflow-step-' + id)
  return {
    button: step.getByRole('button', { name: '查看' + title + '的步骤详情', exact: true }),
    dialog: page.getByRole('dialog', { name: title, exact: true }),
  }
}

async function inspectRun(page: Page, bench: WorkflowWorkbench) {
  const run = page.getByTestId('workflow-run')
  await expect(run).toBeFocused()
  await expect(run).toContainText('下一步')
  await expectStepStatus(
    page,
    rejectedSteps[bench][0],
    bench === 'ic' ? 'running' : 'waiting_confirmation',
    bench === 'ic' ? 2 : 0,
  )
  const { button: detail, dialog } = stepDetail(page, bench)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await detail.press('Enter')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('任务')
  await expect(dialog.getByRole('button', { name: '关闭' })).toBeFocused()
  await expect(dialog).toHaveCSS('animation-name', 'none')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath(bench + '-detail.png') })
  await page.keyboard.press('Escape')
  await expect(detail).toBeFocused()
}

async function retryRead(page: Page, s: WorkflowWebServices, id: string) {
  const count = s.simulator.executions.size
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/workflows')) posts.push(r.url())
  })
  await page.route(
    '**/workflows/runs',
    (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }),
    { times: 1 },
  )
  await page.reload()
  await expect(page.getByTestId('workflow-error')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('503.png') })
  await page.getByRole('button', { name: '重新加载工作流' }).click({ timeout: 4000 })
  await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-run-id', id)
  await expect(page.getByTestId('workflow-error')).toHaveCount(0)
  await expect(page.getByTestId('workflow-run')).toBeFocused()
  await expect(page.getByTestId('workflow-run-item')).toHaveCount(1)
  expect(posts).toEqual([])
  expect(s.simulator.executions.size).toBe(count)
}

async function lostReceipt(page: Page, s: WorkflowWebServices) {
  const prior = s.simulator.executions.size
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/workflows')) writes.push(request.url())
  })
  await page.route(
    s.webBase + '/**/workflows/*/runs',
    async (route) => {
      const result = await route.fetch({ maxRedirects: 0 })
      expect(result.status()).toBe(201)
      await route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } })
    },
    { times: 1 },
  )
  await page.getByTestId('workflow-start-run').click()
  await expect(page.getByTestId('workflow-error')).toBeVisible()
  const submitted = [...writes]
  await page.getByRole('button', { name: '重新加载工作流' }).click()
  await expect(page.getByTestId('workflow-run-item')).toHaveCount(2)
  expect(writes).toEqual(submitted)
  expect(s.simulator.executions.size).toBe(prior + 1)
}

async function diagnostics(page: Page, bench: WorkflowWorkbench, id: string) {
  const run = page.getByTestId('workflow-run')
  expect(await run.innerText()).not.toMatch(
    /wfr_|WORKFLOW_CONFIRM_REJECTED|draft-preview|node-source|segment-1|PROVIDER_ERROR/,
  )
  await run.getByText('运行编号', { exact: false }).first().press('Enter')
  const number = run.getByRole('textbox', { name: '完整运行编号' })
  await expect(number).toHaveValue(id)
  await number.focus()
  expect(
    await number.evaluate((field: HTMLInputElement) => field.selectionEnd! - field.selectionStart!),
  ).toBe(id.length)
  const [stepId, title] = rejectedSteps[bench]
  await expectStepStatus(page, stepId, 'failed', bench === 'ic' ? 1 : 0)
  await expect(run.getByText('下一步 · 检查「' + title + '」', { exact: true })).toBeVisible()
  const { button, dialog } = stepDetail(page, bench)
  await button.click()
  const reason = dialog.getByTestId('workflow-step-error-' + stepId)
  await expect(reason).toBeVisible()
  await expect(reason).toHaveText(
    bench === 'ic'
      ? /^失败原因：PROVIDER_ERROR(?: · .+)?$/u
      : '失败原因：WORKFLOW_CONFIRM_REJECTED · 确认步骤被退回',
  )
  if (bench !== 'ic') await expect(dialog).toContainText('审核人')
  await expect(dialog).toHaveCSS('opacity', '1')
  await page.screenshot({ path: test.info().outputPath(bench + '-rejected.png'), animations: 'disabled' })
  await dialog.getByRole('button', { name: '关闭' }).click()
}

async function switchProject(page: Page, s: WorkflowWebServices) {
  const cookies = await page.context().cookies(s.webBase)
  const cookie = cookies.map((c) => c.name + '=' + c.value).join('; ')
  const other = await createProject(s.apiBase, cookie, s.workspaceId, 'cy', '独立剪辑项目')
  await page.goto(
    s.webBase + '/workbench/cy/projects/' + other.id + '/workflows?workspaceId=' + s.workspaceId,
  )
  await expect(page.getByTestId('workflows-project-name')).toHaveText('独立剪辑项目')
  await expect(page.getByTestId('workflow-history-empty')).toBeVisible()
  await expect(page.getByTestId('workflow-run')).toHaveCount(0)
}

test('SH-005 三台新建、历史、展开详情、退回与恢复', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    await login(page, s)
    for (const bench of ['ic', 'cy', 'jm'] as const) {
      await openWorkflowPage(page, s, bench)
      const definition = page.getByText('编排与依赖', { exact: true })
      await definition.press('Enter')
      await expect(page.getByTestId('workflow-definition-steps')).toBeVisible()
      await definition.press('Space')
      await expect(page.getByTestId('workflow-definition-steps')).toBeHidden()
      const id = await startSampleRun(page)
      await reject(page, s, bench, id)
      await capture(page, bench)
      await expect(page.getByTestId('workflow-run')).toBeFocused()
      await diagnostics(page, bench, id)
      const before = s.simulator.executions.size
      await resumeRun(page, id)
      await expectRunStatus(page, bench === 'ic' ? 'waiting' : 'waiting_confirmation')
      expect(s.simulator.executions.size).toBe(before + Number(bench === 'ic'))
      await inspectRun(page, bench)
    }
    const first = page.getByTestId('workflow-run-item').first()
    const original = await first.getAttribute('data-run-id')
    await startSampleRun(page)
    await page.getByTestId('workflow-run-item').last().press('Enter')
    await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-run-id', original!)
    await expectRunStatus(page, 'waiting_confirmation')
    await expect(page.getByTestId('workflow-run')).toBeFocused()
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('SH-005 运行历史 503 后只重读，不重派任务', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    await login(page, s)
    await openWorkflowPage(page, s, 'cy')
    const id = await startSampleRun(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await retryRead(page, s, id)
    await lostReceipt(page, s)
    await switchProject(page, s)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
