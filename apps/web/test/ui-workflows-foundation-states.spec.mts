import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  createProject,
  createSessionAccount,
  inviteMember,
  permissionApiRequest,
  removeMember,
} from './support/permissions-web-api.mts'
import {
  completeExecution,
  expectBanner,
  expectRunStatus,
  failExecution,
  login,
  openWorkflowPage,
  refreshRun,
  startSampleRun,
} from './support/sh-005-workflow-web-flow.mts'
import {
  startWorkflowWebServices,
  type WorkflowWebServices,
} from './support/sh-005-workflow-web-services.mts'

let services: WorkflowWebServices
const screenshotDir = resolve(root, '.cache/workflows-foundation-1229/screens/after')
const MATRIX_WIDTHS = [390, 820, 1440] as const
const MATRIX_THEMES = ['light', 'dark'] as const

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

async function captureMatrix(page: Page, prefix: string, verify: () => Promise<void>): Promise<void> {
  for (const width of MATRIX_WIDTHS) {
    for (const colorScheme of MATRIX_THEMES) {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' })
      await verify()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: resolve(screenshotDir, `${prefix}-${width}-${colorScheme}.png`),
        fullPage: true,
        animations: 'disabled',
      })
    }
  }
}

async function captureEmptyMatrix(page: Page): Promise<void> {
  await captureMatrix(page, 'workflows-empty', async () => {
    await expect(page.getByTestId('workflow-sample')).toBeVisible()
    await expect(page.getByTestId('workflow-history-empty')).toBeVisible()
    await expect(page.getByTestId('workflow-run-empty')).toBeVisible()
  })
}

async function captureLoadingMatrix(page: Page): Promise<void> {
  let release!: () => void
  let markStarted!: () => void
  const gate = new Promise<void>((resolveGate) => {
    release = resolveGate
  })
  const started = new Promise<void>((resolveStarted) => {
    markStarted = resolveStarted
  })
  await page.route(
    '**/workflows/runs',
    async (route) => {
      markStarted()
      await gate
      await route.continue()
    },
    { times: 1 },
  )
  const reload = page.reload({ waitUntil: 'domcontentloaded' })
  await started
  await captureMatrix(page, 'workflows-loading', async () => {
    await expect(page.getByRole('status').filter({ hasText: '正在加载工作流样例与运行历史' })).toBeVisible()
  })
  release()
  await reload
  await expect(page.getByTestId('workflow-history-empty')).toBeVisible()
}

async function captureFailureMatrix(page: Page): Promise<void> {
  await page.route(
    '**/workflows/runs',
    (route) =>
      route.fulfill({
        status: 503,
        json: { code: 'UNAVAILABLE', message: '工作流读取暂不可用' },
      }),
    { times: 1 },
  )
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('workflow-error')).toBeVisible()
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/workflows')) writes.push(request.url())
  })
  await captureMatrix(page, 'workflows-failure', async () => {
    await expect(page.getByTestId('workflow-error')).toBeVisible()
    await expect(page.getByRole('button', { name: '重新加载工作流' })).toBeVisible()
  })
  await page.getByRole('button', { name: '重新加载工作流' }).click()
  await expect(page.getByTestId('workflow-history-empty')).toBeVisible()
  await expect(page.getByTestId('workflow-run-empty')).toBeFocused()
  expect(writes).toEqual([])
}

test('三宽双主题验证空、加载与失败重试', async ({ page }) => {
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
  await captureEmptyMatrix(page)
  await captureLoadingMatrix(page)
  await captureFailureMatrix(page)
  expect(blocked).toEqual([])
})

test('只读成员与撤权在三宽双主题下保持受限且无写请求', async ({ page }) => {
  const viewerEmail = `workflows-foundation-viewer-${randomUUID().slice(0, 8)}@example.test`
  const viewer = await createSessionAccount(services.apiBase, viewerEmail, '工作流基础只读成员')
  const ownerCookie = await sessionCookie(services.email)
  await inviteMember(services.apiBase, ownerCookie, services.workspaceId, viewerEmail, 'viewer')

  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services, viewer.email)
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/workflows') && request.method() !== 'GET') writes.push(request.url())
  })
  await openWorkflowPage(page, services, 'ic')
  await expect(page.getByTestId('workflows-page')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('workflow-readonly-note')).toBeVisible()
  await expect(page.getByTestId('workflow-start-run')).toBeDisabled()
  await expect(page.getByTestId('workflow-demo-cycle')).toBeDisabled()
  await expect(page.getByTestId('workflow-demo-missing')).toBeDisabled()
  await page.getByTestId('workflow-start-run').evaluate((button: HTMLButtonElement) => {
    button.click()
  })

  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' })
      await expect(page.getByTestId('workflow-readonly-note')).toBeVisible()
      await expect(page.getByTestId('workflow-start-run')).toBeDisabled()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: resolve(screenshotDir, `workflows-readonly-${width}-${colorScheme}.png`),
        fullPage: true,
        animations: 'disabled',
      })
    }
  }
  expect(writes).toEqual([])

  await removeMember(services.apiBase, ownerCookie, services.workspaceId, viewer.userId)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('workflows-denied')).toBeVisible()
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' })
      await expect(page.getByTestId('workflows-denied')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: resolve(screenshotDir, `workflows-revoked-${width}-${colorScheme}.png`),
        fullPage: true,
        animations: 'disabled',
      })
    }
  }
  expect(writes).toEqual([])
  expect(blocked).toEqual([])
})

test('真实画布节点失败态三宽双主题实图', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await login(page, services)
  await openWorkflowPage(page, services, 'ic')
  const runId = await startSampleRun(page)
  await completeExecution(services, 'ic', runId, 'node-source')
  await failExecution(services, 'ic', runId, 'node-style', 'PROVIDER_ERROR')
  await refreshRun(page, runId)
  await expectRunStatus(page, 'failed')
  await expectBanner(page, 'failed')

  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: width === 390 ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: resolve(screenshotDir, `workflows-canvas-failed-${width}-${colorScheme}.png`),
        fullPage: true,
        animations: 'disabled',
      })
    }
  }
  expect(blocked).toEqual([])
})
