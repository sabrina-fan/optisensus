import { expect, type Page } from '@playwright/test'
import { draftScreenshot, loginAndOpenDrafts } from './drafts-web-flow.mts'
import type { DraftWebContext } from './drafts-web-fixtures.mts'

export async function verifyViewerReadOnly(page: Page, context: DraftWebContext): Promise<void> {
  const { services, drafts } = context
  await loginAndOpenDrafts(page, services, drafts.viewerEmail, drafts.workspaceId, drafts.mainProjectId)
  await expect(page.getByTestId('draft-readonly-note')).toBeVisible()
  await expect(page.getByTestId('draft-title')).toBeDisabled()
  await expect(page.getByTestId('draft-text')).toBeDisabled()
  await expect(page.getByTestId('draft-save')).toBeDisabled()
  const detail = page.getByTestId('draft-detail')
  if ((await detail.count()) === 0) {
    const item = page.getByTestId('draft-item').first()
    await expect(item).toBeVisible()
    await item.getByTestId('draft-open').click()
  }
  await expect(detail).toBeVisible()
  await expect(page.getByTestId('draft-version').first()).toBeVisible()
  await expect(page.getByTestId('draft-edit-title')).toBeDisabled()
  await expect(page.getByTestId('draft-edit-text')).toBeDisabled()
  await expect(page.getByTestId('draft-save-version')).toBeDisabled()
  await expect(page.getByTestId('draft-reauthorize')).toBeDisabled()
  await expect(page.getByTestId('draft-reconcile')).toBeDisabled()
  await expect(page.getByTestId('draft-publish')).toBeDisabled()
  await expect(page.getByTestId('draft-render')).toBeDisabled()
  await draftScreenshot(page, 'viewer-readonly.png')
}
