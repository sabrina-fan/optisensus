import { rm } from 'node:fs/promises'
import { expect, test, type Page, type Request } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { loginAndOpenLibrary } from './support/cy-002-library-web-flow.mts'
import {
  createCy002Fixtures,
  uploadInitialFolder,
  verifyAutoSelection,
  verifyReselectionAndPartialUpload,
  verifySingleFileReuse,
} from './support/cy-002-library-scenarios.mts'
import {
  cy002Screenshot,
  startCy002WebServices,
  type Cy002WebServices,
} from './support/cy-002-library-web-services.mts'
import { jobCard } from './support/cy-002-library-web-flow.mts'

let services: Cy002WebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startCy002WebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('CY-002 网页选择文件与文件夹、重选比对按需上传并复现自动选镜', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const fixture = await createCy002Fixtures()
  try {
    await loginAndOpenLibrary(page, services)
    await selectionLayout(page)
    await verifySingleFileReuse(page, services, fixture)
    await uploadInitialFolder(page, services, fixture)
    await fillFromFolder(page, fixture.mainBook)
    await verifyReselectionAndPartialUpload(page, services, fixture)
    await cy002Screenshot(page, '01-library-reselect-compare.png')
    const pendingJob = await verifyAutoSelection(page, fixture)
    await cy002Screenshot(page, '02-library-auto-selection.png')
    await jobCard(page, pendingJob).getByTestId('job-cancel').click()
    await expect(jobCard(page, pendingJob)).toHaveAttribute('data-status', 'cancelled')
    expect(blocked).toEqual([])
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

async function selectionLayout(page: Page) {
  const toggle = page.getByRole('button', { name: '选镜条件与任务', exact: true })
  const field = page.getByTestId('selection-book-id')
  const folder = page.getByTestId('library-folder-input')
  const requests: string[] = []
  const track = (r: Request) => {
    if (r.url().includes('/api/')) requests.push(r.method() + ' ' + new URL(r.url()).pathname)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await field.fill('0123456789abcdef')
  await folder.evaluate((node) => (node.dataset.instance = 'same'))
  page.on('request', track)
  await field.press('Escape')
  await expect(toggle).toBeFocused()
  await expect(field).toBeHidden()
  await page.getByRole('link', { name: '自动选镜', exact: true }).press('Enter')
  await expect(page).toHaveURL(/#auto-select$/u)
  await expect(field).toHaveValue('0123456789abcdef')
  await expect(field).toBeInViewport()
  await page.setViewportSize({ width: 820, height: 960 })
  await toggle.press('Space')
  await expect(field).toBeHidden()
  await page.setViewportSize({ width: 1440, height: 960 })
  await expect(toggle).toBeHidden()
  await expect(field).toHaveValue('0123456789abcdef')
  await expect(folder).toHaveAttribute('data-instance', 'same')
  page.off('request', track)
  expect(requests).toEqual([])
}

async function fillFromFolder(page: Page, book: string) {
  const field = page.getByTestId('selection-book-id')
  const writes: string[] = []
  const track = (r: Request) => {
    if (r.method() !== 'GET') writes.push(r.url())
  }
  page.on('request', track)
  await page.setViewportSize({ width: 820, height: 960 })
  await expect(field).toBeVisible()
  await field.press('Escape')
  await expect(field).toBeHidden()
  await page.getByRole('button', { name: '填入选镜条件' }).first().press('Enter')
  await expect(field).toHaveValue(book)
  await expect(field).toBeFocused()
  await page.setViewportSize({ width: 1440, height: 960 })
  await expect(field).toBeFocused()
  await expect(page.getByTestId('library-folder-input')).toHaveAttribute('data-instance', 'same')
  await expect(page.getByTestId('compare-row')).toHaveCount(3)
  page.off('request', track)
  expect(writes).toEqual([])
}
