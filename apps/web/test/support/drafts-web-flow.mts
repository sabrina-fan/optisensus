import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import type { WebServices } from './identity-web-services.mts'
import { root } from './identity-fixtures.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'

export const draftsEvidenceDir = resolve(root, '.scratch/delivery/evidence/eng-off')

export async function draftScreenshot(page: Page, name: string): Promise<string> {
  await mkdir(draftsEvidenceDir, { recursive: true })
  const path = resolve(draftsEvidenceDir, name)
  await page.getByTestId('draft-panel').screenshot({ path })
  return path
}

export async function loginAndOpenDrafts(
  page: Page,
  services: WebServices,
  email: string,
  workspaceId: string,
): Promise<void> {
  await loginBrowserAccount(page, services.webBase, email)
  await page.goto(`${services.webBase}/workbench/cy?workspaceId=${encodeURIComponent(workspaceId)}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('draft-panel')).toBeVisible()
  await expect(page.getByTestId('draft-panel')).toHaveAttribute('data-workbench', 'cy')
  await expect(page.getByTestId('draft-create')).toBeVisible()
}

export async function selectDraftProject(page: Page, projectId: string): Promise<void> {
  await page.getByTestId('draft-project-select').selectOption(projectId)
}

export async function expectDraftNotice(
  page: Page,
  tone: 'success' | 'error' | 'info',
  text: string,
): Promise<void> {
  const notice = page.getByTestId('draft-notice')
  await expect(notice).toHaveAttribute('data-tone', tone)
  await expect(notice).toContainText(text)
}

export function draftItem(page: Page, draftId: string): Locator {
  return page.locator(`[data-testid="draft-item"][data-draft-id="${draftId}"]`)
}

export function draftRefByState(page: Page, state: string): Locator {
  return page.locator(`[data-testid="draft-ref"][data-state="${state}"]`)
}

export async function setDraftRefSelection(
  page: Page,
  testId: string,
  desiredAssetIds: readonly string[],
): Promise<void> {
  const options = page.getByTestId(testId)
  const count = await options.count()
  for (let index = 0; index < count; index += 1) {
    const option = options.nth(index)
    const assetId = (await option.getAttribute('data-asset-id')) ?? ''
    const wanted = desiredAssetIds.includes(assetId)
    if ((await option.isChecked()) !== wanted) await option.setChecked(wanted)
  }
}

export async function createDraftViaUi(
  page: Page,
  input: { title: string; text: string; assetIds: readonly string[] },
): Promise<string> {
  await page.getByTestId('draft-title').fill(input.title)
  await page.getByTestId('draft-text').fill(input.text)
  await expect(page.getByTestId('draft-ref-option').first()).toBeVisible()
  await setDraftRefSelection(page, 'draft-ref-option', input.assetIds)
  await page.getByTestId('draft-save').click()
  await expectDraftNotice(page, 'success', '已保存')
  await expect(page.getByTestId('draft-current-title')).toHaveText(input.title)
  const draftId = await page.getByTestId('draft-detail').getAttribute('data-draft-id')
  assert.ok(draftId, '详情应包含草稿标识')
  return draftId
}

export async function saveVersionViaUi(
  page: Page,
  input: { title: string; text: string; assetIds: readonly string[]; expectedVersion: number },
): Promise<void> {
  await page.getByTestId('draft-edit-title').fill(input.title)
  await page.getByTestId('draft-edit-text').fill(input.text)
  await setDraftRefSelection(page, 'draft-edit-ref-option', input.assetIds)
  await page.getByTestId('draft-save-version').click()
  await expectDraftNotice(page, 'success', '已保存版本')
  await expect(page.getByTestId('draft-detail')).toHaveAttribute(
    'data-current-version',
    String(input.expectedVersion),
  )
}

export async function openDraftItem(page: Page, draftId: string): Promise<void> {
  const item = draftItem(page, draftId)
  await expect(item).toBeVisible()
  await item.getByTestId('draft-open').click()
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-draft-id', draftId)
}

export function readGrantRequestCount(services: WebServices): number {
  return services.assets.requests.filter((entry) => entry.pathname.endsWith('/read-grants')).length
}

export function holdEventCount(services: WebServices): number {
  return services.assets.holdEvents.length
}
