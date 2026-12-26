import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import type { WebServices } from './identity-web-services.mts'

const galleryEvidenceDir = resolve(root, '.scratch/delivery/evidence/cy-009')

export function entryCard(page: Page, entryId: string): Locator {
  return page.locator(`[data-testid="gallery-entry"][data-entry-id="${entryId}"]`)
}

export function templateCard(page: Page, templateId: string): Locator {
  return page.locator(`[data-testid="gallery-template"][data-template-id="${templateId}"]`)
}

export function clipCard(page: Page, clipId: string): Locator {
  return page.locator(`[data-testid="gallery-clip"][data-clip-id="${clipId}"]`)
}

export function taskRow(page: Page, taskId: string): Locator {
  return page.locator(`[data-testid="gallery-task"][data-task-id="${taskId}"]`)
}

export function taskDetail(page: Page): Locator {
  return page.getByTestId('gallery-task-detail')
}

export async function galleryScreenshot(page: Page, name: string): Promise<string> {
  await mkdir(galleryEvidenceDir, { recursive: true })
  const path = resolve(galleryEvidenceDir, name)
  await page.getByTestId('gallery-panel').screenshot({ path })
  return path
}

export async function loginAndOpenGallery(
  page: Page,
  services: WebServices,
  email: string,
  workspaceId: string,
): Promise<void> {
  await loginBrowserAccount(page, services.webBase, email)
  await page.goto(`${services.webBase}/workbench/cy?workspaceId=${encodeURIComponent(workspaceId)}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('gallery-panel')).toBeVisible()
  await expect(page.getByTestId('gallery-panel')).toHaveAttribute('data-workbench', 'cy')
  await expect(page.getByTestId('gallery-entry')).toHaveCount(7)
}

export async function createTemplateViaUi(page: Page, name: string, entryId: string): Promise<string> {
  await page.getByTestId('gallery-template-name').fill(name)
  await page.getByTestId('gallery-template-entry').selectOption(entryId)
  await page.getByTestId('gallery-template-create').click()
  const card = page.getByTestId('gallery-template').filter({ hasText: name })
  await expect(card).toBeVisible()
  const templateId = await card.getAttribute('data-template-id')
  assert.ok(templateId, '模板卡片应包含模板标识')
  return templateId
}

export type BindingDraft = {
  kind: 'gallery-reference' | 'gallery-style' | 'history-footage' | 'none'
  sourceId?: string
}

export async function setTaskForm(page: Page, title: string, items: readonly BindingDraft[]): Promise<void> {
  await page.getByTestId('gallery-task-title').fill(title)
  for (const [index, item] of items.entries()) {
    await page.getByTestId(`gallery-task-item-kind-${index}`).selectOption(item.kind)
    if (item.sourceId !== undefined) {
      await page.getByTestId(`gallery-task-item-source-${index}`).selectOption(item.sourceId)
    }
  }
}

export async function expectNotice(
  page: Page,
  tone: 'success' | 'error' | 'info',
  text: string,
): Promise<void> {
  const notice = page.locator(`[data-testid="gallery-notice"][data-tone="${tone}"]`).filter({ hasText: text })
  await expect(notice).toHaveAttribute('data-tone', tone)
  await expect(notice).toContainText(text)
}

export async function createTaskViaUi(
  page: Page,
  title: string,
  items: readonly BindingDraft[],
): Promise<string> {
  await setTaskForm(page, title, items)
  await page.getByTestId('gallery-task-create').click()
  await expect(page.getByTestId('gallery-task-detail')).toBeVisible()
  const taskId = await page.getByTestId('gallery-task-detail').getAttribute('data-task-id')
  assert.ok(taskId, '任务详情应包含任务标识')
  return taskId
}

export async function openTaskViaUi(page: Page, taskId: string): Promise<void> {
  const card = taskRow(page, taskId)
  await card.getByTestId('gallery-task-open').click()
  await expect(page.getByTestId('gallery-task-detail')).toHaveAttribute('data-task-id', taskId)
}

export async function assertDetailItem(
  page: Page,
  key: string,
  kind: string,
  sourceId: string,
  text: string,
): Promise<void> {
  const item = page.locator(
    `[data-testid="gallery-task-detail-item"][data-item-key="${key}"][data-binding-kind="${kind}"][data-source-id="${sourceId}"]`,
  )
  await expect(item).toContainText(text)
}
