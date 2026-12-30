import { renderPdfPage } from '../../api/src/books/pdf.ts'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Locator, type Page, type Response } from '@playwright/test'
import {
  CAPTURE_DIR,
  REAL_PAGE_PROXY,
  SOURCE_PAGE_IMAGE,
  syntheticWalkPdf,
  sha256,
  type ImportedBooks,
} from './ui-cy-knowledge-visual-support.mts'

type SourcePageFixture = {
  mode: 'ok' | 'deny-once'
  bytes: Buffer
  sha256: string
  requests: { method: string; url: string }[]
}

async function installSourcePageFixture(page: Page, data: ImportedBooks): Promise<SourcePageFixture> {
  const { longBookId } = data
  const bytes =
    data.source === 'synthetic-fallback'
      ? (await renderPdfPage(syntheticWalkPdf(), 4, 'page')).bytes
      : await readFile(SOURCE_PAGE_IMAGE)
  const fixture: SourcePageFixture = {
    mode: 'ok',
    bytes,
    sha256: sha256(bytes),
    requests: [],
  }
  await page.route('**/api/workbench/workspaces/*/workbenches/cy/books/*/pages/*/image*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    fixture.requests.push({ method: request.method(), url: request.url() })
    if (!url.pathname.endsWith(`/books/${longBookId}/pages/4/image`)) {
      await route.continue()
      return
    }
    if (fixture.mode === 'deny-once') {
      fixture.mode = 'ok'
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        headers: { 'cache-control': 'no-store' },
        body: JSON.stringify({
          code: 'BOOK_PAGE_IMAGE_DENIED',
          message: '当前账号无权查看该页原图',
        }),
      })
      return
    }
    if (REAL_PAGE_PROXY) {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'image/jpeg',
      headers: { 'cache-control': 'no-store' },
      body: fixture.bytes,
    })
  })
  return fixture
}

async function selectLongBookFirstDraft(
  page: Page,
  longBookId: string,
  longTitle: string,
  firstDraftId: string,
): Promise<void> {
  const select = page.getByTestId('book-studio-book-select')
  if ((await select.inputValue()) !== longBookId) {
    await select.selectOption(longBookId)
    await expect(page.getByTestId('book-studio-book-title')).toHaveText(longTitle)
  }
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toBeVisible()
  if ((await draft.getAttribute('data-draft-id')) !== firstDraftId) {
    await page.locator(`[data-testid="book-studio-draft-tab"][data-draft-id="${firstDraftId}"]`).click()
  }
  await expect(draft).toHaveAttribute('data-draft-id', firstDraftId)
  await expect(draft).toHaveAttribute('data-revision', '2')
}

async function waitForOriginalPageImage(page: Page): Promise<void> {
  const image = page.getByTestId('book-studio-source-page-image')
  await expect(image).toBeVisible()
  await expect
    .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
}

type OriginalPageAuditInput = {
  page: Page
  fixture: SourcePageFixture
  data: ImportedBooks
  firstDraftId: string
  secondDraftId: string
  longTitle: string
}

type OriginalPageLifecycleInput = {
  page: Page
  fixture: SourcePageFixture
  data: ImportedBooks
  trigger: Locator
  firstDraftId: string
  secondDraftId: string
  longTitle: string
}

async function recordRealPageResponse(page: Page, response: Response) {
  assert.equal(response.status(), 200, '同源原页代理必须返回 200 JPEG')
  assert.match(response.headers()['content-type'] ?? '', /^image\/jpeg/iu)
  assert.equal(response.headers()['x-page-number'], '4')
  assert.equal(response.headers()['x-page-variant'], 'page')
  const proxyBytes = await response.body()
  assert.ok(proxyBytes.length > 1000, '同源代理应返回非空 JPEG')
  assert.deepEqual([...proxyBytes.subarray(0, 2)], [0xff, 0xd8], '同源代理响应必须是 JPEG 起始标记')
  assert.deepEqual([...proxyBytes.subarray(-2)], [0xff, 0xd9], '同源代理响应必须是完整 JPEG')
  const realProxyRenderedSize = await page.getByTestId('book-studio-source-page-image').evaluate((node) => {
    const image = node as HTMLImageElement
    return { width: image.naturalWidth, height: image.naturalHeight }
  })
  assert.ok(realProxyRenderedSize.width > 0 && realProxyRenderedSize.height > realProxyRenderedSize.width)
  const ratio = realProxyRenderedSize.width / realProxyRenderedSize.height
  assert.ok(ratio > 0.68 && ratio < 0.82, `原页应为纵向书页，实际比例 ${ratio.toFixed(3)}`)
  if (CAPTURE_DIR) {
    await mkdir(CAPTURE_DIR, { recursive: true })
    await writeFile(resolve(CAPTURE_DIR, 'real-source-page-4.jpg'), proxyBytes)
  }
  return { realProxyRenderedSha256: sha256(proxyBytes), realProxyRenderedSize }
}

async function openOriginalPageSample(page: Page, fixture: SourcePageFixture, data: ImportedBooks) {
  const beforeOpenRequests = fixture.requests.length
  assert.equal(beforeOpenRequests, 0, '未打开原页前不得预加载页面图片')
  const trigger = page.getByTestId('book-studio-open-source-page')
  await expect(trigger).toHaveCount(1)
  await expect(trigger).toHaveAttribute('data-page', '4')

  const firstPageResponse = REAL_PAGE_PROXY
    ? page.waitForResponse(
        (response) =>
          response.request().method() === 'GET' &&
          new URL(response.url()).pathname.endsWith(`/books/${data.longBookId}/pages/4/image`),
      )
    : null
  await trigger.click()
  await expect(page.getByTestId('book-studio-source-page-back')).toBeFocused()
  await expect(page.getByTestId('book-studio-source-page')).toContainText('从公园入口出发')
  await waitForOriginalPageImage(page)
  let proxyInfo: Awaited<ReturnType<typeof recordRealPageResponse>> | undefined
  if (firstPageResponse) {
    proxyInfo = await recordRealPageResponse(page, await firstPageResponse)
  }
  assert.equal(fixture.requests.length, 1)
  const firstRequest = new URL(fixture.requests[0]!.url)
  assert.equal(fixture.requests[0]!.method, 'GET')
  assert.ok(firstRequest.pathname.endsWith(`/books/${data.longBookId}/pages/4/image`))
  assert.equal(firstRequest.search, '', '同源图片代理只接受无查询参数的规范路径')
  await expect(page.getByTestId('book-studio-source-page')).toHaveAttribute('data-version', /^\d+$/u)
  return { trigger, beforeOpenRequests, proxyInfo }
}

async function verifyOriginalPageLifecycle(input: OriginalPageLifecycleInput) {
  const { page, fixture, data, trigger, firstDraftId, secondDraftId, longTitle } = input
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('book-studio-source-page-image')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  const afterCloseImages = await page.getByTestId('book-studio-source-page-image').count()
  assert.equal(fixture.requests.length, 1, '关闭原页后不得自动重载')

  await trigger.click()
  await waitForOriginalPageImage(page)
  await page.locator(`[data-testid="book-studio-draft-tab"][data-draft-id="${secondDraftId}"]`).click()
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-draft-id', secondDraftId)
  await expect(page.getByTestId('book-studio-source-page-image')).toHaveCount(0)
  assert.equal(fixture.requests.length, 2, '切换稿件不应为已关闭的原页追加请求')
  await page.locator(`[data-testid="book-studio-draft-tab"][data-draft-id="${firstDraftId}"]`).click()
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-draft-id', firstDraftId)
  await expect(page.getByTestId('book-studio-source-page-image')).toHaveCount(0)
  assert.equal(fixture.requests.length, 2, '切回稿件后原页仍保持关闭')
  const afterDraftSwitchImages = await page.getByTestId('book-studio-source-page-image').count()

  await trigger.click()
  await waitForOriginalPageImage(page)
  await page.getByTestId('book-studio-book-select').selectOption(data.ids[0]!)
  await expect(page.getByTestId('book-studio-book-title')).not.toHaveText(longTitle)
  await expect(page.getByTestId('book-studio-source-page-image')).toHaveCount(0)
  assert.equal(fixture.requests.length, 3, '切换图书不得留下或继续加载上一册原页')
  const afterBookSwitchImages = await page.getByTestId('book-studio-source-page-image').count()
  await selectLongBookFirstDraft(page, data.longBookId, longTitle, firstDraftId)
  return { afterCloseImages, afterDraftSwitchImages, afterBookSwitchImages }
}

async function verifyOriginalPageDeniedRetry(page: Page, fixture: SourcePageFixture, trigger: Locator) {
  fixture.mode = 'deny-once'
  await trigger.click()
  const error = page.getByTestId('book-studio-source-page-error')
  await expect(error).toContainText('BOOK_PAGE_IMAGE_DENIED')
  await expect(error).toContainText('当前账号无权查看该页原图')
  await expect(page.getByTestId('book-studio-source-page-image')).toHaveCount(0)
  const deniedRequestCount = fixture.requests.length
  await page.waitForTimeout(350)
  assert.equal(fixture.requests.length, deniedRequestCount, '失败后不得自动重试')
  await page.getByTestId('book-studio-source-page-retry').click()
  await waitForOriginalPageImage(page)
  assert.equal(fixture.requests.length, deniedRequestCount + 1, '手动重试只允许再发起一次请求')
  await expect(error).toHaveCount(0)
  const manualRetryImages = await page.getByTestId('book-studio-source-page-image').count()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('book-studio-source-page-image')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  return { manualRetryImages }
}

async function auditOriginalPageViewer(input: OriginalPageAuditInput) {
  const { page, fixture, data, firstDraftId, secondDraftId, longTitle } = input
  const opened = await openOriginalPageSample(page, fixture, data)
  const lifecycle = await verifyOriginalPageLifecycle({
    page,
    fixture,
    data,
    trigger: opened.trigger,
    firstDraftId,
    secondDraftId,
    longTitle,
  })
  const denied = await verifyOriginalPageDeniedRetry(page, fixture, opened.trigger)
  const requestPaths = fixture.requests.map((entry) => {
    const url = new URL(entry.url)
    return `${url.pathname}${url.search}`
  })
  const base = {
    beforeOpenRequests: opened.beforeOpenRequests,
    requestPaths,
    ...lifecycle,
    deniedCodeShown: true,
    deniedMessageShown: true,
    afterDeniedImages: 0,
    ...denied,
  }
  return opened.proxyInfo ? { ...base, ...opened.proxyInfo } : base
}

async function auditLayoutPreviewLightbox(page: Page) {
  const openers = page.getByTestId('book-studio-open-layout-preview')
  await expect(openers).toHaveCount(3)
  await openers.first().focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByTestId('book-studio-layout-lightbox')
  await expect(dialog).toBeVisible()
  await expect(page.getByTestId('book-studio-layout-lightbox-close')).toBeFocused()
  await expect(dialog).toContainText('纸感编辑排版')
  const image = page.getByTestId('book-studio-layout-lightbox-image')
  await expect(image).toBeVisible()
  await expect
    .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
  await page.keyboard.press('ArrowRight')
  await expect(dialog).toContainText('深色知识排版')
  await expect(dialog).toContainText('方案 2 / 3')
  await expect
    .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(openers.first()).toBeFocused()
  return {
    comparisonCount: 3,
    keyboardOpen: true,
    arrowSwitch: true,
    escapeReturnFocus: true,
  }
}
export {
  auditLayoutPreviewLightbox,
  auditOriginalPageViewer,
  installSourcePageFixture,
  waitForOriginalPageImage,
}
export type { SourcePageFixture }
