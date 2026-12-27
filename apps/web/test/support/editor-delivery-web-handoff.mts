import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { DeliverySourceSeed, DeliveryWebServices } from './editor-delivery-web-services.mts'

type HandoffKind = 'auto-edit' | 'book-draft'

export type HandoffSeed = {
  kind: HandoffKind
  sourceId: string
  sourceTitle: string
  projectName: string
  initialSubtitle: string
  bookId?: string
}

export async function loginDelivery(page: Page, services: DeliveryWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

async function openProjectEditor(
  page: Page,
  services: DeliveryWebServices,
  projectId: string,
): Promise<void> {
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${projectId}/editor?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page.getByTestId('editor-page')).toBeVisible()
  await expect(page.getByTestId('editor-page')).toHaveAttribute('data-project-id', projectId)
  await expect(page.getByTestId('editor-workspace')).toHaveAttribute('data-can-write', 'true')
}

export async function initializeSourceEditor(
  page: Page,
  services: DeliveryWebServices,
  source: DeliverySourceSeed,
  subtitleText: string,
): Promise<void> {
  await openProjectEditor(page, services, source.projectId)
  await expect(page.getByTestId('editor-setup-panel')).toBeVisible()
  await expect(page.getByTestId('editor-source-select')).toHaveValue(source.sourceAssetId)
  await page.getByTestId('editor-init-width').fill('320')
  await page.getByTestId('editor-init-height').fill('568')
  await page.getByTestId('editor-init-fps').fill('24')
  await page.getByTestId('editor-init-frames').fill('48')
  await page.getByTestId('editor-init-subtitle-add').click()
  await page.getByTestId('editor-init-subtitle-from').fill('0')
  await page.getByTestId('editor-init-subtitle-to').fill('12')
  await page.getByTestId('editor-init-subtitle-text').fill(subtitleText)
  await page.getByTestId('editor-init-submit').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-history-count')).toHaveText('1 个修订')
  await expect(page.getByTestId('editor-preview-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 25000,
  })
}

export async function fillHandoffForm(
  page: Page,
  source: DeliverySourceSeed,
  seed: HandoffSeed,
): Promise<void> {
  await page.getByTestId('editor-handoff-kind').selectOption(seed.kind)
  await page.getByTestId('editor-handoff-source-id').fill(seed.sourceId)
  await page.getByTestId('editor-handoff-source-version').fill('1')
  await page.getByTestId('editor-handoff-source-title').fill(seed.sourceTitle)
  await expect(page.getByTestId('editor-handoff-source-asset')).toHaveValue(source.sourceAssetId)
  await page.getByTestId('editor-handoff-source-asset').selectOption(source.sourceAssetId)
  if (seed.bookId !== undefined) {
    await page.getByTestId('editor-handoff-book-id').fill(seed.bookId)
  }
  await page.getByTestId('editor-handoff-project-name').fill(seed.projectName)
  await page.getByTestId('editor-handoff-subtitle').fill(seed.initialSubtitle)
  await page.getByTestId('editor-handoff-width').fill('320')
  await page.getByTestId('editor-handoff-height').fill('568')
  await page.getByTestId('editor-handoff-fps').fill('24')
  await page.getByTestId('editor-handoff-frame-count').fill('48')
}

async function assertHandoffItem(page: Page, seed: HandoffSeed, targetProjectId: string): Promise<void> {
  const items = page.locator('[data-testid="editor-handoff-item"]')
  await expect(items).toHaveCount(1)
  const item = items.first()
  await expect(item).toHaveAttribute('data-kind', seed.kind)
  await expect(item).toHaveAttribute('data-source-id', seed.sourceId)
  await expect(item).toHaveAttribute('data-source-version', '1')
  await expect(item).toHaveAttribute('data-target-project-id', targetProjectId)
  await expect(item).toContainText(seed.sourceTitle)
  if (seed.kind === 'book-draft') {
    await expect(item.getByTestId('editor-handoff-book')).toContainText('6 页')
  } else {
    await expect(item.getByTestId('editor-handoff-book')).toHaveCount(0)
  }
}

export async function submitNewHandoff(
  page: Page,
  source: DeliverySourceSeed,
  seed: HandoffSeed,
  options: { rapid?: boolean } = {},
): Promise<string> {
  await fillHandoffForm(page, source, seed)
  if (options.rapid) {
    await page.getByTestId('editor-handoff-submit').evaluate((node) => {
      const button = node as HTMLButtonElement
      button.click()
      button.click()
    })
  } else {
    await page.getByTestId('editor-handoff-submit').click()
  }
  const notice = page.getByTestId('editor-handoff-notice')
  await expect(notice).toBeVisible({ timeout: 30000 })
  await expect(notice).toHaveAttribute('data-reused', 'false')
  await expect(notice).toContainText(`已生成可编辑交接工程「${seed.projectName}」`)
  await expect(notice.getByTestId('editor-handoff-reused')).toHaveCount(0)
  const link = notice.getByTestId('editor-handoff-open-target')
  const targetProjectId = await link.getAttribute('data-project-id')
  assert.ok(targetProjectId, '交接成功提示应包含目标工程编号')
  await assertHandoffItem(page, seed, targetProjectId)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  await expect(page.getByTestId('editor-history-count')).toHaveText('1 个修订')
  await expect(page.getByTestId('editor-handoff-error')).toHaveCount(0)
  return targetProjectId
}

export async function verifyProjectListed(
  page: Page,
  services: DeliveryWebServices,
  targetProjectId: string,
  projectName: string,
): Promise<void> {
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy?${query}`, { waitUntil: 'domcontentloaded' })
  const items = page.locator(`[data-testid="detail-project-item"][data-project-id="${targetProjectId}"]`)
  await expect(items).toHaveCount(1)
  await expect(items.first()).toBeVisible()
  await expect(items.first()).toContainText(projectName)
}

export async function openTargetFromHistory(
  page: Page,
  services: DeliveryWebServices,
  source: DeliverySourceSeed,
  targetProjectId: string,
  targetProjectName: string,
): Promise<void> {
  await openProjectEditor(page, services, source.projectId)
  const link = page.locator(
    `[data-testid="editor-handoff-item"][data-target-project-id="${targetProjectId}"] ` +
      '[data-testid="editor-handoff-item-target-link"]',
  )
  await expect(link).toBeVisible({ timeout: 15000 })
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/projects/${targetProjectId}/editor\\?workspaceId=`, 'u'))
  await expect(page.getByTestId('editor-page')).toHaveAttribute('data-project-id', targetProjectId)
  await expect(page.getByTestId('editor-project-name')).toHaveText(targetProjectName)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-history-count')).toHaveText('1 个修订')
  await expect(page.getByTestId('editor-preview-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 25000,
  })
}

export async function submitRepeatedHandoff(
  page: Page,
  services: DeliveryWebServices,
  source: DeliverySourceSeed,
  seed: HandoffSeed,
  targetProjectId: string,
): Promise<void> {
  await openProjectEditor(page, services, source.projectId)
  await fillHandoffForm(page, source, seed)
  await page.getByTestId('editor-handoff-submit').click()
  const notice = page.getByTestId('editor-handoff-notice')
  await expect(notice).toBeVisible({ timeout: 30000 })
  await expect(notice).toHaveAttribute('data-reused', 'true')
  await expect(notice).toContainText('同版来源已存在交接工程，已复用')
  await expect(notice.getByTestId('editor-handoff-reused')).toHaveText('已复用')
  await expect(notice.getByTestId('editor-handoff-open-target')).toHaveAttribute(
    'data-project-id',
    targetProjectId,
  )
  await expect(page.locator('[data-testid="editor-handoff-item"]')).toHaveCount(1)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  await expect(page.getByTestId('editor-history-count')).toHaveText('1 个修订')
}

export async function openTargetViaReusedLink(
  page: Page,
  targetProjectId: string,
  expectedRevision: number,
  expectedHistoryCount: string,
): Promise<void> {
  const link = page.getByTestId('editor-handoff-open-target')
  await expect(link).toHaveAttribute('data-project-id', targetProjectId)
  await link.click()
  await expect(page.getByTestId('editor-page')).toHaveAttribute('data-project-id', targetProjectId)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute(
    'data-revision',
    String(expectedRevision),
    { timeout: 15000 },
  )
  await expect(page.getByTestId('editor-history-count')).toHaveText(expectedHistoryCount)
  await expect(page.getByTestId('editor-export-count')).toHaveText('共 2 条导出', { timeout: 15000 })
}
