import assert from 'node:assert/strict'
import { expect, type Page, type Request } from '@playwright/test'
import { uploadAudio, verifyFilmPlaying, type StudioWebServices } from './support/cy-011-book-studio-flow.mts'
import {
  assignMemberByEmail,
  createSessionAccount,
  revokeEntitlement,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { captureScenarios } from './ui-cy-knowledge-visual-capture.mts'
import {
  BASELINE_CAPTURE,
  BOOK_FILES,
  CAPTURE_DIR,
  REAL_SCRIPT,
  READONLY_SCENARIOS,
  RENAMES,
  ASSERT_LAYOUT,
  bookBytes,
  type ImportedBooks,
  type VisualScenarioMeta,
} from './ui-cy-knowledge-visual-support.mts'
import { waitForOriginalPageImage, type SourcePageFixture } from './ui-cy-knowledge-visual-source.mts'

async function patchBookTitle(
  page: Page,
  services: StudioWebServices,
  bookId: string,
  title: string,
): Promise<void> {
  const result = await page.evaluate(
    async ({ workspaceId, bookId, title }) => {
      const path = `/api/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/books/${encodeURIComponent(bookId)}`
      const opened = await fetch(path, { credentials: 'same-origin' })
      const openedBody = (await opened.json()) as { book?: { version?: number } }
      if (!opened.ok || typeof openedBody.book?.version !== 'number') {
        return { ok: false, detail: `读取图书失败 (${opened.status})` }
      }
      const saved = await fetch(path, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: openedBody.book.version, title }),
      })
      return { ok: saved.ok, detail: saved.ok ? '' : await saved.text() }
    },
    { workspaceId: services.workspaceId, bookId, title },
  )
  assert.ok(result.ok, result.detail)
}

export async function importFiveBooks(page: Page, services: StudioWebServices): Promise<ImportedBooks> {
  const files = []
  const ids: string[] = []
  let source: 'optisensus-archive' | 'synthetic-fallback' = 'optisensus-archive'
  let pages = 0
  for (const [index, spec] of BOOK_FILES.entries()) {
    const file = await bookBytes(spec)
    if (index === 0) source = file.source
    else assert.equal(file.source, source, '同一轮五书验收不能混用原件与合成样本')
    pages += file.pages
    files.push({ name: file.fileName, pages: file.pages, sha256: file.sha256 })
    await page.getByTestId('book-studio-pdf-input').setInputFiles({
      name: file.fileName,
      mimeType: 'application/pdf',
      buffer: file.bytes,
    })
    await expect(page.getByTestId('book-studio-book-select').locator('option')).toHaveCount(index + 2, {
      timeout: 30_000,
    })
    await expect(page.getByTestId('book-studio-page')).toHaveCount(file.pages)
    await expect(page.getByTestId('book-studio-error')).toHaveCount(0)
    const bookId = await page.getByTestId('book-studio-book-select').inputValue()
    assert.ok(bookId)
    ids.push(bookId)
  }
  assert.equal(ids.length, 5)
  for (const rename of RENAMES) {
    await patchBookTitle(page, services, ids[rename.index]!, rename.title)
  }
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('book-studio-workspace')).toBeVisible()
  await expect(page.getByTestId('book-studio-loading')).toHaveCount(0)
  const longBookId = ids[3]!
  const longTitle = RENAMES.find((entry) => entry.index === 3)!.title
  await page.getByTestId('book-studio-book-select').selectOption(longBookId)
  await expect(page.getByTestId('book-studio-book-title')).toHaveText(longTitle)
  await expect(page.getByTestId('book-studio-book')).toBeVisible()
  await expect(page.getByTestId('book-studio-book-select').locator('option')).toHaveCount(6)
  if (!BASELINE_CAPTURE) {
    await expect(page.getByTestId('book-studio-overview')).toContainText('未知作者')
    await expect(page.getByTestId('book-studio-overview')).not.toContainText('合成作者')
  }
  return { files, pages, source, ids, longBookId }
}

async function waitForLayoutPreviews(page: Page): Promise<void> {
  const previews = page.getByTestId('book-studio-layout-preview')
  await expect(previews).toHaveCount(3)
  await expect
    .poll(
      () =>
        previews.evaluateAll((nodes) =>
          nodes.every((node) => {
            const image = node as HTMLImageElement
            return image.complete && image.naturalWidth > 0
          }),
        ),
      { timeout: 30_000 },
    )
    .toBe(true)
}

async function assertSavedDraftReopened(
  page: Page,
  longBookId: string,
  longTitle: string,
  firstDraftId: string,
): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('book-studio-workspace')).toBeVisible()
  await expect(page.getByTestId('book-studio-loading')).toHaveCount(0)
  await page.getByTestId('book-studio-book-select').selectOption(longBookId)
  await expect(page.getByTestId('book-studio-book-title')).toHaveText(longTitle)
  await expect(page.getByTestId('book-studio-draft-tab')).toHaveCount(2)
  await page.locator(`[data-testid="book-studio-draft-tab"][data-draft-id="${firstDraftId}"]`).click()
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-draft-id', firstDraftId)
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('book-studio-script-input')).toHaveValue(REAL_SCRIPT)
}

export async function createFilmDraft(page: Page, longBookId: string, longTitle: string) {
  await page.getByTestId('book-studio-generate-ideas').click()
  const ideas = page.getByTestId('book-studio-idea')
  await expect.poll(() => ideas.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(3)
  await ideas.first().getByTestId('book-studio-select-idea').click()
  const draft = page.getByTestId('book-studio-draft')
  await expect(draft).toBeVisible()
  const firstDraftId = await draft.getAttribute('data-draft-id')
  assert.ok(firstDraftId)
  await page.getByTestId('book-studio-script-input').fill(REAL_SCRIPT)
  await page.getByTestId('book-studio-category-select').selectOption('pages')
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '1')
  await uploadAudio(page)
  await expect(draft).toHaveAttribute('data-revision', '2')
  await page.getByTestId('book-studio-lock').click()
  await expect(page.getByTestId('book-studio-locked-summary')).toHaveAttribute('data-frames', '252')
  const captions = page.getByTestId('book-studio-caption')
  await expect(captions).toHaveCount(5)
  await expect(captions.first()).toContainText('从公园入口出发')
  await expect(captions.last()).toContainText('选择安全的路面')
  await page.getByTestId('book-studio-generate-layouts').click()
  await expect(page.getByTestId('book-studio-layout')).toHaveCount(3)
  await waitForLayoutPreviews(page)
  const darkLayout = page.locator('[data-testid="book-studio-layout"][data-option="1"]')
  await darkLayout.getByTestId('book-studio-choose-layout').click()
  await expect(darkLayout).toHaveAttribute('data-selected', 'true')
  await page.getByTestId('book-studio-approve').click()
  await expect(page.getByTestId('book-studio-approved')).toHaveAttribute('data-option', '1')
  await page.getByTestId('book-studio-final').click()
  const film = page.getByTestId('book-studio-export')
  await expect(film).toHaveCount(1, { timeout: 180_000 })
  await verifyFilmPlaying(film, '2', '1')

  await ideas.nth(1).getByTestId('book-studio-select-idea').click()
  await expect(draft).toHaveAttribute('data-revision', '0')
  const secondDraftId = await draft.getAttribute('data-draft-id')
  assert.ok(secondDraftId && secondDraftId !== firstDraftId)
  await page.getByTestId('book-studio-script-input').fill(REAL_SCRIPT)
  await page.getByTestId('book-studio-save-draft').click()
  await expect(draft).toHaveAttribute('data-revision', '1')
  await expect(page.getByTestId('book-studio-draft-tab')).toHaveCount(2)
  await page.locator(`[data-testid="book-studio-draft-tab"][data-draft-id="${firstDraftId}"]`).click()
  await expect(draft).toHaveAttribute('data-draft-id', firstDraftId)
  await expect(draft).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('book-studio-script-input')).toHaveValue(REAL_SCRIPT)
  await assertSavedDraftReopened(page, longBookId, longTitle, firstDraftId)
  return { firstDraftId, secondDraftId }
}

export async function buildQueueAndCost(page: Page) {
  const writes: string[] = []
  const watch = (request: Request) => {
    if (request.method() === 'GET') return
    const path = new URL(request.url()).pathname
    if (path.includes('/books/')) writes.push(`${request.method()} ${path}`)
  }
  await page.getByTestId('creation-form').waitFor()
  await page.getByTestId('creation-mode-pick').click()
  await page.getByTestId('creation-style-STY-02').locator('input').check()
  await page.getByTestId('creation-batch-add').click()
  await expect(page.getByTestId('creation-batch-item')).toHaveCount(1)
  await page.getByTestId('creation-mode-smart').click()
  await page.getByTestId('creation-batch-add').click()
  await expect(page.getByTestId('creation-batch-item')).toHaveCount(2)

  page.on('request', watch)
  await page.getByTestId('creation-mode-free').click()
  await expect(page.getByTestId('creation-free-model-info')).toContainText('synthetic-book-free')
  await page.getByTestId('creation-free-model').selectOption('free-default')
  await expect(page.getByTestId('creation-free-billing')).toContainText('定价规则 v1')
  await page.getByTestId('creation-batch-add').click()
  await expect(page.getByTestId('creation-batch-item')).toHaveCount(3)
  await expect(page.getByTestId('creation-batch-count')).toHaveText('队列 3/30')
  page.off('request', watch)
  assert.deepEqual(writes, [], '切换模式、查看费用和入队不应产生额外写入或派单')
  return writes.length
}

export async function createFailedFreeRun(page: Page): Promise<number> {
  await page.getByTestId('creation-mode-free').click()
  await page.getByTestId('creation-free-model').selectOption('free-evil')
  await expect(page.getByTestId('creation-free-billing')).toContainText('synthetic-book-free-evil')
  await page.getByTestId('creation-free-brief').fill('尝试读取宿主文件与任意模块')
  await page.getByTestId('creation-submit').click()
  const pending = page.locator(
    '[data-testid="creation-run"][data-mode="free"][data-kind="single"][data-status="awaiting-confirmation"]',
  )
  await expect(pending).toHaveCount(1, { timeout: 30_000 })
  const runId = await pending.getAttribute('data-run-id')
  assert.ok(runId)
  const run = page.locator(`[data-testid="creation-run"][data-run-id="${runId}"]`)
  const confirmPosts: string[] = []
  const watch = (request: Request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/confirm')) {
      confirmPosts.push(request.url())
    }
  }
  page.on('request', watch)
  const confirm = run.getByTestId('creation-pending-confirm')
  await expect(confirm).toBeDisabled()
  await confirm.click({ force: true })
  const confirmPostsWhileDisabled = confirmPosts.length
  assert.equal(confirmPostsWhileDisabled, 0, '未勾选模型与计费确认时不得发出确认请求')
  await run.getByTestId('creation-pending-confirm-checkbox').check()
  await confirm.click()
  await expect(run).toHaveAttribute('data-status', 'failed', { timeout: 60_000 })
  await expect(run.getByTestId('creation-run-failure')).toContainText('失败代码')
  page.off('request', watch)
  await page.getByTestId('creation-mode-free').click()
  await page.getByTestId('creation-free-model').selectOption('free-default')
  await expect(page.getByTestId('creation-free-billing')).toContainText('synthetic-book-free')
  return confirmPostsWhileDisabled
}

export async function submitBatchOnce(page: Page): Promise<number> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
  await page.getByTestId('creation-mode-smart').click()
  await page.getByTestId('creation-batch-clear').click()
  await expect(page.getByTestId('creation-batch-item')).toHaveCount(0)
  await page.getByTestId('creation-batch-add').click()
  await expect(page.getByTestId('creation-batch-item')).toHaveCount(1)
  const batchPosts: string[] = []
  const watchBatch = (request: Request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/creation/batch')) {
      batchPosts.push(request.url())
    }
  }
  page.on('request', watchBatch)
  await page.getByTestId('creation-batch-submit').evaluate((node) => {
    const button = node as HTMLButtonElement
    button.click()
    button.click()
  })
  await expect(page.getByTestId('creation-batch-summary')).toBeVisible({ timeout: 180_000 })
  await expect.poll(() => batchPosts.length).toBe(1)
  page.off('request', watchBatch)
  assert.equal(batchPosts.length, 1, '重复点击批量提交只能派发一次')
  return batchPosts.length
}

export async function assertNarrowOwnerFlow(page: Page, longTitle: string): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.evaluate(() => window.scrollTo(0, 0))
  const overview = page.getByTestId('book-studio-overview')
  await expect(overview).toBeVisible()
  await expect(overview).toContainText(longTitle)
  await expect(overview).toContainText('下一步')
  await expect(overview).not.toContainText('当前制作')
  const nextStep = page.getByTestId('book-studio-next-step')
  await expect(nextStep).toBeVisible()
  await expect(nextStep).toBeInViewport({ ratio: 1 })
  await expect(nextStep).toHaveAttribute('href', /^#/u)
  await expect(page.getByTestId('book-studio-script-input')).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('book-studio-quick-preview').locator('img')).toBeInViewport({ ratio: 1 })
  const quickPreviewTrigger = page.getByTestId('book-studio-quick-preview').getByRole('button')
  await quickPreviewTrigger.focus()
  await page.keyboard.press('Enter')
  const lightbox = page.getByTestId('book-studio-layout-lightbox')
  await expect(lightbox).toBeVisible()
  await expect(page.getByTestId('book-studio-layout-lightbox-close')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(lightbox).toHaveCount(0)
  await expect(quickPreviewTrigger).toBeFocused()
  const titleFits = await page
    .getByTestId('book-studio-book-title')
    .evaluate((node) => node.scrollWidth <= node.clientWidth + 1)
  expect(titleFits).toBe(true)
  await expect(page.getByTestId('creation-overview')).toBeVisible()
  await expect(page.getByTestId('creation-overview')).toContainText('队列 3/30')
  await expect(page.getByTestId('creation-cost-summary')).toContainText('计费')
  await expect(page.getByTestId('creation-cost-summary')).toContainText('定价规则')
  await expect(page.getByTestId('book-studio-draft-tab')).toHaveCount(2)
}

type ReadonlyFlowInput = {
  page: Page
  services: StudioWebServices
  data: ImportedBooks
  longTitle: string
  firstDraftId: string
  sourcePageFixture: SourcePageFixture | null
  captured: VisualScenarioMeta[]
}

type ReadonlySession = {
  viewer: Awaited<ReturnType<typeof createSessionAccount>>
  readonlyWrites: string[]
  watchReadonly: (request: Request) => void
  readonlyOpenImages: number
}

async function openReadonlySession(input: ReadonlyFlowInput): Promise<ReadonlySession> {
  const { page, services, data, longTitle, firstDraftId, sourcePageFixture, captured } = input
  const viewer = await createSessionAccount(
    services.apiBase,
    'cy-knowledge-visual-viewer@example.test',
    'CY 知识视频只读成员',
  )
  await assignMemberByEmail(services.apiBase, services.workspaceId, viewer.email, 'viewer')
  await page.context().clearCookies()
  await login(page, services.webBase, viewer.cookie)
  const readonlyWrites: string[] = []
  const watchReadonly = (request: Request) => {
    if (request.method() !== 'GET' && request.url().includes('/books/')) readonlyWrites.push(request.url())
  }
  page.on('request', watchReadonly)
  await page.goto(
    `${services.webBase}/workbench/cy/projects/${services.projectId}/books?workspaceId=${services.workspaceId}`,
    { waitUntil: 'domcontentloaded' },
  )
  await expect(page.getByTestId('book-studio-workspace')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('book-studio-loading')).toHaveCount(0)
  await page.getByTestId('book-studio-book-select').selectOption(data.longBookId)
  await expect(page.getByTestId('book-studio-book-title')).toHaveText(longTitle)
  await expect(page.getByTestId('book-studio-readonly-note')).toBeVisible()
  await expect(page.getByTestId('book-studio-pdf-input')).toHaveCount(0)
  await expect(page.getByTestId('book-studio-save-draft')).toHaveCount(0)
  await expect(page.getByTestId('creation-submit')).toBeDisabled()
  await expect(page.getByTestId('creation-batch-add')).toBeDisabled()
  await expect(page.getByTestId('book-studio-approve')).toBeDisabled()
  await page.locator(`[data-testid="book-studio-draft-tab"][data-draft-id="${firstDraftId}"]`).click()
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-draft-id', firstDraftId)
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '2')
  let readonlyOpenImages = 0
  if (sourcePageFixture) {
    const requestsBeforeReadonlyOpen = sourcePageFixture.requests.length
    const readonlyTrigger = page.getByTestId('book-studio-open-source-page')
    await expect(readonlyTrigger).toHaveCount(1)
    await expect(readonlyTrigger).toHaveAttribute('data-page', '4')
    await readonlyTrigger.click()
    await waitForOriginalPageImage(page)
    readonlyOpenImages = await page.getByTestId('book-studio-source-page-image').count()
    assert.equal(sourcePageFixture.requests.length, requestsBeforeReadonlyOpen + 1)
  }
  if (CAPTURE_DIR) {
    await captureScenarios(page, READONLY_SCENARIOS.slice(0, 2), CAPTURE_DIR, ASSERT_LAYOUT, captured)
  }
  assert.deepEqual(readonlyWrites, [])
  return { viewer, readonlyWrites, watchReadonly, readonlyOpenImages }
}

type RevokeReadonlyInput = {
  page: Page
  services: StudioWebServices
  session: ReadonlySession
  captured: VisualScenarioMeta[]
}

async function revokeReadonlySession(input: RevokeReadonlyInput): Promise<number> {
  const { page, services, session, captured } = input
  await revokeEntitlement(services.apiBase, session.viewer.cookie, services.workspaceId, 'cy')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('book-studio-denied')).toBeVisible()
  await expect(page.getByTestId('book-studio-workspace')).toHaveCount(0)
  await expect(page.getByTestId('book-studio-source-page-image')).toHaveCount(0)
  const afterRevokeImages = await page.getByTestId('book-studio-source-page-image').count()
  if (CAPTURE_DIR) {
    await captureScenarios(page, READONLY_SCENARIOS.slice(2), CAPTURE_DIR, false, captured)
  }
  page.off('request', session.watchReadonly)
  return afterRevokeImages
}

export async function auditReadonlyAndRevocation(input: ReadonlyFlowInput) {
  const session = await openReadonlySession(input)
  const afterRevokeImages = await revokeReadonlySession({
    page: input.page,
    services: input.services,
    session,
    captured: input.captured,
  })
  return {
    readonlyWrites: session.readonlyWrites.length,
    readonlyOpenImages: session.readonlyOpenImages,
    afterRevokeImages,
  }
}
