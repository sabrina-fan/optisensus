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

export async function checkOriginal(
  page: Page,
  s: { sourceAssetId: string; sourceVersionId: string; imageAssetId: string },
  capture: (page: Page, name: string) => Promise<void>,
) {
  const select = page.getByTestId('preview-asset-select')
  await select.selectOption(s.sourceAssetId)
  const version = page.getByTestId('preview-version-info')
  await version.locator('summary').press('Enter')
  await expect(version.locator('span')).toHaveText(s.sourceVersionId)
  await expect(version.locator('span')).toBeVisible()
  const open = page.getByRole('button', { name: '查看原片' })
  await expect(open).toBeVisible()
  const grant = page.waitForRequest((req) =>
    req.url().endsWith('/' + s.sourceAssetId + '/versions/' + s.sourceVersionId + '/read-grants'),
  )
  await open.press('Enter')
  expect((await grant).postDataJSON()).toEqual({ purpose: 'preview' })
  const video = page.getByTestId('preview-original').locator('video')
  await expect.poll(() => video.evaluate((node) => (node as HTMLVideoElement).videoWidth)).toBeGreaterThan(0)
  await video.evaluate(async (element) => {
    const node = element as HTMLVideoElement
    node.muted = true
    await node.play()
    node.pause()
  })
  await capture(page, 'viewer-original')
  await select.selectOption(s.imageAssetId)
  await expect(video).toHaveCount(0)
  await expect(version.locator('span')).not.toHaveText(s.sourceVersionId)
  const image = page.getByRole('button', { name: '查看原图' })
  await page.route(
    '**/versions/*/read-grants',
    (route) => route.fulfill({ status: 403, json: { message: '无权读取原件' } }),
    { times: 1 },
  )
  await image.click()
  const alert = page.getByTestId('preview-status').getByRole('alert')
  await expect(alert).toContainText('无权读取原件')
  await expect(page.getByTestId('preview-original')).toHaveCount(0)
  await image.click()
  await expect(alert).toHaveCount(0)
  await expect
    .poll(() =>
      page
        .getByTestId('preview-original')
        .locator('img')
        .evaluate((node) => (node as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0)
}
