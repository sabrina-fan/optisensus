import { returnToOverviewAfterLogin, submitLoginForm } from './permissions-web-browser.mts'
import { expect, type Page, type Response } from '@playwright/test'
import type { ImageWorkflowWebServices } from './ic-006-image-workflow-web-services.mts'

export type ApiRun = {
  runId: string
  status: string
  templateId: string
  templateVersion: number
  templateSnapshotHash: string
  canvasVersion: number
  progress: {
    total: number
    pending: number
    running: number
    succeeded: number
    failed: number
    cancelled: number
  }
  items: {
    itemId: string
    position: number
    label: string
    prompt: string
    status: string
    variables: Record<string, string>
    invocation: { invocationId: string; status: string } | null
    result: {
      registered: {
        assetId: string
        version: { versionId: string; sha256: string }
      }[]
    } | null
    error: { code: string; message: string } | null
  }[]
}

function pathOf(response: Response): string {
  return new URL(response.url()).pathname
}

function isPostTo(response: Response, suffix: string): boolean {
  return response.request().method() === 'POST' && pathOf(response).endsWith(suffix)
}

async function expectRunDetail(page: Page, run: ApiRun): Promise<void> {
  const detail = page.getByTestId('image-workflow-run-detail')
  await expect(detail).toHaveAttribute('data-run-id', run.runId)
  await expect(detail).toHaveAttribute('data-run-status', run.status)
  await expect(detail).toHaveAttribute('data-template-version', String(run.templateVersion))
  await expect(detail).toHaveAttribute('data-template-snapshot-hash', run.templateSnapshotHash)
  await expect(detail).toHaveAttribute('data-canvas-version', String(run.canvasVersion))
}

export async function login(
  page: Page,
  services: ImageWorkflowWebServices,
  email = services.email,
): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await submitLoginForm(page, email, services.password)
  if (email === services.viewerEmail) await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
}

async function assertImageWorkflowsPage(page: Page, services: ImageWorkflowWebServices): Promise<void> {
  const container = page.getByTestId('image-workflows-page')
  await expect(container).toBeVisible()
  await expect(container).toHaveAttribute('data-workbench', 'ic')
  await expect(container).toHaveAttribute('data-workspace-id', services.workspaceId)
  await expect(container).toHaveAttribute('data-project-id', services.projectId)
  await expect(page.getByTestId('image-workflow-workspace')).toBeVisible()
  await expect(
    page.getByTestId('image-workflow-template-select').or(page.getByTestId('image-workflow-readonly-note')),
  ).toBeVisible()
}

export async function openFromWorkbenchDetail(page: Page, services: ImageWorkflowWebServices): Promise<void> {
  await page.goto(
    `${services.webBase}/workbench/ic?workspaceId=${encodeURIComponent(services.workspaceId)}`,
    { waitUntil: 'networkidle' },
  )
  const link = page.getByTestId('detail-image-workflows-link')
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute(
    'href',
    new RegExp(
      `/workbench/ic/projects/${services.projectId}/image-workflows\\?workspaceId=${services.workspaceId}`,
      'u',
    ),
  )
  await link.click()
  await assertImageWorkflowsPage(page, services)
}

export async function openImageWorkflowsPage(page: Page, services: ImageWorkflowWebServices): Promise<void> {
  await page.goto(
    `${services.webBase}/workbench/ic/projects/${services.projectId}/image-workflows?workspaceId=${encodeURIComponent(services.workspaceId)}`,
    { waitUntil: 'networkidle' },
  )
  await assertImageWorkflowsPage(page, services)
}

async function selectCanvas(page: Page, canvasId: string): Promise<void> {
  const select = page.getByTestId('image-workflow-canvas-select')
  if ((await select.inputValue()) === canvasId) return
  const pending = page.waitForResponse(
    (response) => response.request().method() === 'GET' && pathOf(response).endsWith(`/canvases/${canvasId}`),
  )
  await select.selectOption(canvasId)
  const response = await pending
  expect(response.status(), '打开画布详情').toBe(200)
  await expect(select).toHaveValue(canvasId)
}

export async function bindConfigNodeInUi(
  page: Page,
  fixture: {
    templateId: string
    templateName: string
    canvasId: string
    nodeId: string
  },
): Promise<{ bindingId: string; templateVersion: number; snapshotHash: string; canvasVersion: number }> {
  await page.getByTestId('image-workflow-template-select').selectOption(fixture.templateId)
  await selectCanvas(page, fixture.canvasId)
  await expect(page.getByTestId('image-workflow-node-select')).toHaveValue(fixture.nodeId)
  const pending = page.waitForResponse((response) => isPostTo(response, '/image-workflows/bindings'))
  await page.getByTestId('image-workflow-bind-button').click()
  const response = await pending
  expect(response.status(), '绑定配置节点').toBe(201)
  const body = (await response.json()) as {
    binding: {
      bindingId: string
      templateVersion: number
      templateSnapshotHash: string
      canvasVersion: number
    }
  }
  const binding = body.binding
  await expect(
    page.locator(`[data-testid="image-workflow-binding-item"][data-binding-id="${binding.bindingId}"]`),
  ).toBeVisible()
  await expect(page.getByTestId('image-workflow-composer-binding')).toContainText(fixture.templateName)
  return {
    bindingId: binding.bindingId,
    templateVersion: binding.templateVersion,
    snapshotHash: binding.templateSnapshotHash,
    canvasVersion: binding.canvasVersion,
  }
}

export async function expectBindConfigError(
  page: Page,
  fixture: { templateId: string; canvasId: string; nodeId: string },
): Promise<{ code: string; message: string }> {
  await page.getByTestId('image-workflow-template-select').selectOption(fixture.templateId)
  await selectCanvas(page, fixture.canvasId)
  await expect(page.getByTestId('image-workflow-node-select')).toHaveValue(fixture.nodeId)
  const pending = page.waitForResponse((response) => isPostTo(response, '/image-workflows/bindings'))
  await page.getByTestId('image-workflow-bind-button').click()
  const response = await pending
  expect(response.status(), '非法配置绑定错误状态').toBe(422)
  const body = (await response.json()) as { code: string; message: string }
  const banner = page.getByTestId('image-workflow-error')
  await expect(banner).toHaveAttribute('data-error-code', body.code)
  await expect(banner).toContainText(body.code)
  await expect(banner).toContainText(body.message)
  return body
}

export async function fillRunItem(
  page: Page,
  index: number,
  label: string,
  variables: Record<string, string>,
): Promise<void> {
  await page.getByTestId(`image-workflow-item-label-${index}`).fill(label)
  for (const [key, value] of Object.entries(variables)) {
    await page.getByTestId(`image-workflow-item-var-${index}-${key}`).fill(value)
  }
}

export async function submitRunAndWait(page: Page, expectedStatus = 202): Promise<ApiRun> {
  const pending = page.waitForResponse((response) => isPostTo(response, '/image-workflows/runs'))
  await page.getByTestId('image-workflow-run-button').click()
  const response = await pending
  expect(response.status(), '批量运行提交状态').toBe(expectedStatus)
  const body = (await response.json()) as { run: ApiRun }
  await expectRunDetail(page, body.run)
  return body.run
}

export async function refreshRunAndWait(page: Page, runId: string): Promise<ApiRun> {
  const pending = page.waitForResponse((response) =>
    isPostTo(response, `/image-workflows/runs/${runId}/refresh`),
  )
  await page.getByTestId('image-workflow-refresh-button').click()
  const response = await pending
  expect(response.status(), '刷新查单状态').toBe(200)
  const body = (await response.json()) as { run: ApiRun }
  await expectRunDetail(page, body.run)
  return body.run
}

export async function checkItemAndWait(page: Page, runId: string, itemId: string): Promise<ApiRun> {
  const pending = page.waitForResponse((response) =>
    isPostTo(response, `/image-workflows/runs/${runId}/items/${itemId}/check`),
  )
  await page.locator(`[data-testid="image-workflow-item-check-button"][data-item-id="${itemId}"]`).click()
  const response = await pending
  expect(response.status(), '单项查单状态').toBe(200)
  const body = (await response.json()) as { run: ApiRun }
  await expectRunDetail(page, body.run)
  return body.run
}

export async function cancelItemAndWait(page: Page, runId: string, itemId: string): Promise<ApiRun> {
  const pending = page.waitForResponse((response) =>
    isPostTo(response, `/image-workflows/runs/${runId}/items/${itemId}/cancel`),
  )
  await page.locator(`[data-testid="image-workflow-item-cancel-button"][data-item-id="${itemId}"]`).click()
  const response = await pending
  expect(response.status(), '单项取消状态').toBe(200)
  const body = (await response.json()) as { run: ApiRun }
  await expectRunDetail(page, body.run)
  return body.run
}

export async function reloadImageWorkflowsPage(
  page: Page,
  services: ImageWorkflowWebServices,
): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' })
  await assertImageWorkflowsPage(page, services)
}
