import { fileURLToPath } from 'node:url'
import { galleryBasePath } from '../lib/gallery-model.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { openStudio, uploadPdf, startStudioWebServices } from './support/cy-011-book-studio-flow.mts'
import { syntheticVideo } from '../../api/test/support/jm-008-reference-http-media.mts'

test('CY-011 同页上传、开关、重开、清除与重新选择参考视频', async (t) => {
  const services = await startStudioWebServices()
  t.after(() => services.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const blocked: string[] = []
  await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
  await openStudio(page, services)
  await seedStyle(page, services)
  await uploadPdf(page)
  await page.getByTestId('book-studio-generate-ideas').click()
  await page.getByTestId('book-studio-select-idea').first().click()
  const toggle = page.getByRole('button', { name: '视觉参考' })
  await expect(toggle).toBeVisible()
  await toggle.click()
  const upload = page.getByLabel('上传自有视频')
  const select = page.getByLabel('项目参考视频')
  await upload.setInputFiles({
    name: '合成参考.mp4',
    mimeType: 'video/mp4',
    buffer: syntheticVideo({ width: 320, height: 180, seconds: 4, color: 'blue' }),
  })
  await expect(select).toHaveValue(/.+/u, { timeout: 60000 })
  const id = await select.inputValue()
  await toggle.click()
  await expect(select).toBeHidden()
  await page.reload()
  await toggle.click()
  await expect(select).toHaveValue(id)
  await expect(select.locator('option:checked')).toContainText('合成参考')
  const style = page.getByRole('checkbox', { name: '纸感留白' })
  await style.check()
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '2')
  await page.reload()
  await toggle.click()
  await expect(style).toBeChecked()
  await expect(select.locator('option:checked')).toContainText('合成参考')
  await toggle.scrollIntoViewIfNeeded()
  await page.getByTestId('book-visual-reference').screenshot({
    path: fileURLToPath(new URL('../../../.cache/book-studio-check/reference.png', import.meta.url)),
  })
  await select.selectOption('')
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '3')
  await page.reload()
  await toggle.click()
  await expect(select).toHaveValue('')
  await select.selectOption(id)
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '4')
  await page.getByRole('button', { name: '清除全部参考' }).click()
  await expect(style).not.toBeChecked()
  await expect(select).toHaveValue('')
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '5')
  await chooseGallery(page, toggle)
  assert.deepEqual(blocked, [])
})

async function seedStyle(
  page: import('@playwright/test').Page,
  services: import('./support/cy-011-book-studio-flow.mts').StudioWebServices,
) {
  const response = await page.request.post(
    services.webBase + galleryBasePath(services.workspaceId) + '/entries',
    {
      data: {
        entryKey: 'LOCAL-BOOK',
        kind: 'style',
        name: '纸感留白',
        family: 'LOCAL',
        note: '合成风格',
        library: 'local',
        coverSource: 'illustration',
        previewSource: null,
        authorization: { status: 'authorized', scope: '合成测试', licenseId: 'LIC-BOOK', expiresAt: null },
      },
    },
  )
  assert.equal(response.status(), 201)
  const template = await page.request.post(
    services.webBase + galleryBasePath(services.workspaceId) + '/templates',
    { data: { name: '纸书方案', entryId: 'LOCAL-BOOK' } },
  )
  assert.equal(template.status(), 201)
}
async function chooseGallery(
  page: import('@playwright/test').Page,
  toggle: import('@playwright/test').Locator,
) {
  const template = page.getByLabel('图鉴模板与关联')
  await template.selectOption({ label: '模板 · 纸书方案 v1' })
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '6')
  await page.reload()
  await toggle.click()
  await expect(template.locator('option:checked')).toContainText('纸书方案 v1')
  await expect(page.getByText('生效风格 · 纸感留白')).toBeVisible()
  await page.getByTestId('book-visual-reference').screenshot({
    path: fileURLToPath(new URL('../../../.cache/book-studio-check/gallery.png', import.meta.url)),
  })
  await page.getByRole('button', { name: '清除全部参考' }).click()
  await expect(template).toHaveValue('')
}
