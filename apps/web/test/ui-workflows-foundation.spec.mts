import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login, openWorkflowPage, startSampleRun } from './support/sh-005-workflow-web-flow.mts'
import {
  startWorkflowWebServices,
  type WorkflowWebServices,
} from './support/sh-005-workflow-web-services.mts'

let services: WorkflowWebServices

test.beforeAll(async () => {
  services = await startWorkflowWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('迟到运行回执不覆盖用户已切换的运行选择', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  await openWorkflowPage(page, services, 'ic')

  const olderRunId = await startSampleRun(page)
  const newerRunId = await startSampleRun(page)
  const run = page.getByTestId('workflow-run')
  const olderItem = page.locator(`[data-testid="workflow-run-item"][data-run-id="${olderRunId}"]`)
  const newerItem = page.locator(`[data-testid="workflow-run-item"][data-run-id="${newerRunId}"]`)

  await olderItem.click()
  await expect(run).toHaveAttribute('data-run-id', olderRunId)

  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  let markStarted!: () => void
  const started = new Promise<void>((resolve) => {
    markStarted = resolve
  })
  const advance = new RegExp(`/runs/${olderRunId}/advance$`, 'u')
  await page.route(advance, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    markStarted()
    await pending
    await route.continue()
  })

  await page.getByTestId('workflow-refresh-run').click()
  await started
  await newerItem.click()
  await expect(run).toHaveAttribute('data-run-id', newerRunId)

  const settled = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/runs/${olderRunId}/advance`),
  )
  release()
  await settled

  await expect(run).toHaveAttribute('data-run-id', newerRunId)
  await expect(newerItem).toHaveAttribute('aria-pressed', 'true')
  await expect(olderItem).toHaveAttribute('aria-pressed', 'false')
  expect(blocked).toEqual([])
})

test('重复点击启动和刷新各只派单一次', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  await openWorkflowPage(page, services, 'cy')

  const creates: string[] = []
  const runs: string[] = []
  const advances: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'POST' || !request.url().includes('/workflows')) return
    const path = new URL(request.url()).pathname
    if (path.endsWith('/workflows')) creates.push(path)
    else if (path.endsWith('/runs')) runs.push(path)
    else if (path.endsWith('/advance')) advances.push(path)
  })

  const executionsBefore = services.simulator.executions.size
  const created = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      /\/workflows\/[^/]+\/runs$/u.test(new URL(response.url()).pathname),
  )
  await page.getByTestId('workflow-start-run').evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
  const response = await created
  expect(response.status()).toBe(201)
  const { run } = (await response.json()) as { run: { runId: string } }
  await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-run-id', run.runId)
  await page.waitForTimeout(250)
  expect(creates).toHaveLength(1)
  expect(runs).toHaveLength(1)
  expect(services.simulator.executions.size).toBe(executionsBefore + 1)

  const executionsBeforeAdvance = services.simulator.executions.size
  const advanced = page.waitForResponse(
    (result) =>
      result.request().method() === 'POST' &&
      new URL(result.url()).pathname.endsWith(`/runs/${run.runId}/advance`),
  )
  const refresh = page.getByTestId('workflow-refresh-run')
  await refresh.evaluate((button: HTMLButtonElement) => {
    button.click()
    button.click()
  })
  expect((await advanced).status()).toBe(200)
  await expect(refresh).toBeEnabled()
  await page.waitForTimeout(250)
  expect(advances).toHaveLength(1)
  expect(services.simulator.executions.size).toBe(executionsBeforeAdvance)
  expect(blocked).toEqual([])
})

test('读取失败只重试 GET，403 清空旧数据且重载不补派任务', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  await openWorkflowPage(page, services, 'cy')
  if ((await page.getByTestId('workflow-run').count()) === 0) await startSampleRun(page)

  const first = page.getByTestId('workflow-run-item').first()
  await first.click()
  const selectedId = await first.getAttribute('data-run-id')
  expect(selectedId).toBeTruthy()

  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'GET' || !request.url().includes('/workflows')) return
    writes.push(request.method() + ' ' + new URL(request.url()).pathname)
  })
  const executionsBefore = services.simulator.executions.size

  await page.route(
    '**/workflows/runs',
    (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }),
    { times: 1 },
  )
  await page.reload()
  await expect(page.getByTestId('workflow-error')).toBeVisible()
  await expect(page.getByTestId('workflow-run')).toHaveCount(0)
  await page.getByRole('button', { name: '重新加载工作流' }).click()
  await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-run-id', selectedId!)
  await expect(page.getByTestId('workflow-run')).toBeFocused()
  expect(writes).toEqual([])
  expect(services.simulator.executions.size).toBe(executionsBefore)

  const executionsBeforeDenied = services.simulator.executions.size
  const writesBeforeDenied = writes.length
  await page.route(
    '**/runs/*/advance',
    (route) => route.fulfill({ status: 403, json: { message: '无权访问项目' } }),
    { times: 1 },
  )
  await page.getByTestId('workflow-refresh-run').click()
  await expect(page.getByTestId('workflow-error')).toBeVisible()
  await expect(page.getByTestId('workflow-run')).toHaveCount(0)
  await expect(page.getByTestId('workflow-run-item')).toHaveCount(0)
  await expect(page.getByTestId('workflow-sample')).toHaveCount(0)
  expect(writes).toHaveLength(writesBeforeDenied + 1)
  expect(services.simulator.executions.size).toBe(executionsBeforeDenied)

  await page.getByRole('button', { name: '重新加载工作流' }).click()
  await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-run-id', selectedId!)
  await expect(page.getByTestId('workflow-run')).toBeFocused()
  expect(writes).toHaveLength(writesBeforeDenied + 1)
  expect(services.simulator.executions.size).toBe(executionsBeforeDenied)
  expect(blocked).toEqual([])
})

type PreservedState = {
  readonly targetId: string
  readonly definitionDetails: Locator
  readonly advancedDetails: Locator
  readonly focusControl: Locator
}

async function preparePreservedState(page: Page): Promise<PreservedState> {
  await openWorkflowPage(page, services, 'jm')
  while ((await page.getByTestId('workflow-run-item').count()) < 2) await startSampleRun(page)
  const target = page.getByTestId('workflow-run-item').last()
  const targetId = await target.getAttribute('data-run-id')
  expect(targetId).toBeTruthy()
  await target.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-run-id', targetId!)
  await expect(page.getByTestId('workflow-run')).toBeFocused()
  const definition = page.getByText('编排与依赖', { exact: true })
  await definition.click()
  const definitionDetails = definition.locator('..')
  await expect(definitionDetails).toHaveAttribute('open', '')
  const advanced = page.getByText('高级验证', { exact: true })
  await advanced.click()
  const advancedDetails = advanced.locator('..')
  await expect(advancedDetails).toHaveAttribute('open', '')
  const detail = page.getByRole('button', { name: /查看.*详情/u }).first()
  await detail.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(detail).toBeFocused()
  const focusControl = page.getByTestId('workflow-refresh-run')
  await focusControl.focus()
  await page.evaluate(() => window.scrollTo(0, 120))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  return { targetId: targetId!, definitionDetails, advancedDetails, focusControl }
}

async function verifyPreservedState(page: Page, state: PreservedState): Promise<void> {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(page.getByTestId('workflow-run')).toHaveAttribute('data-run-id', state.targetId)
      await expect(
        page.locator(`[data-testid="workflow-run-item"][data-run-id="${state.targetId}"]`),
      ).toHaveAttribute('aria-pressed', 'true')
      await expect(state.definitionDetails).toHaveAttribute('open', '')
      await expect(state.advancedDetails).toHaveAttribute('open', '')
      await expect(state.focusControl).toBeFocused()
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}

async function captureNormalScreenshots(page: Page): Promise<void> {
  const screenshotDir = resolve(root, '.cache/workflows-foundation-1229/screens/after')
  await mkdir(screenshotDir, { recursive: true })
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' })
      await page.screenshot({
        path: resolve(screenshotDir, `workflows-normal-${width}-${colorScheme}.png`),
        fullPage: true,
        animations: 'disabled',
      })
    }
  }
}

test('切宽度与主题保持选择、展开项、焦点和滚动且不新增请求', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  const state = await preparePreservedState(page)
  const workflowRequests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/workflows')) workflowRequests.push(request.url())
  })
  await verifyPreservedState(page, state)
  expect(workflowRequests).toEqual([])
  await captureNormalScreenshots(page)
  expect(blocked).toEqual([])
})
