import { expect, type Page } from '@playwright/test'

export async function checkEmptyViewer(
  page: Page,
  empty: string,
  capture: (page: Page, name: string) => Promise<void>,
) {
  await page.goto(empty)
  await expect(page.getByTestId('editor-readonly-uninitialized')).toBeVisible()
  await capture(page, 'viewer-empty')
  await expect.soft(page.getByRole('link', { name: '查看素材库' })).toBeVisible()
  await page.goto(empty.replace('/editor?', '/preview?'))
  await expect(page.getByTestId('preview-empty')).toBeVisible()
  await capture(page, 'viewer-empty-preview')
  await expect.soft(page.getByTestId('preview-workspace')).not.toContainText('上传')
  await expect.soft(page.getByRole('link', { name: '查看素材库' })).toBeVisible()
  await page.getByRole('link', { name: '查看素材库' }).press('Enter')
  await expect(page.getByTestId('library-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('library-project-name')).toHaveText('审阅空工程')
  await page.goBack()
  await expect(page.getByTestId('preview-empty')).toBeVisible()
}
