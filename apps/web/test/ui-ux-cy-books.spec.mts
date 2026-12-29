import {
  assignMemberByEmail,
  createSessionAccount,
  revokeEntitlement,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { startAnimationWebServices } from './support/animation-web-services.mts'
import { openAnimation, createSnapshotOne, renderPreview } from './support/cy-003-animation-flow.mts'
import { expect, test, type Page } from '@playwright/test'
import { corruptPdf } from '../../api/test/support/book-pdf-fixture.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  openStudio,
  startStudioWebServices,
  uploadAudio,
  uploadPdf,
} from './support/cy-011-book-studio-flow.mts'
import { STUDIO_SCRIPT } from '../../api/test/support/book-studio-fixture.mts'

async function capture(page: Page, name: string, anchor?: string) {
  for (const width of [390, 768, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      if (anchor) await page.getByTestId(anchor).evaluate((node) => node.scrollIntoView({ block: 'start' }))
      else await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name + width)
        .toBe(0)
    }
  }
}

async function editDraft(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  await by('book-studio-generate-ideas').click()
  const pick = by('book-studio-select-idea').first()
  await pick.press('Enter')
  await expect(by('book-studio-draft')).toBeVisible()
  await expect.soft(by('book-studio-script-input')).toBeFocused({ timeout: 1500 })
  await by('book-studio-script-input').fill(STUDIO_SCRIPT)
  await by('book-studio-category-select').selectOption('mixed')
  await by('book-studio-save-draft').click()
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '1')
  await uploadAudio(page)
  await expect(by('book-studio-draft')).toHaveAttribute('data-revision', '2')
}

async function shelfLoading(page: Page) {
  let resume!: () => void
  const ready = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route(
    '**/workbenches/cy/books',
    async (route) => {
      await ready
      await route.continue()
    },
    { times: 1 },
  )
  try {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('book-studio-loading')).toBeVisible()
    await capture(page, 'loading')
    await expect
      .soft(page.getByTestId('book-studio-book-select'))
      .not.toContainText('暂无图书', { timeout: 800 })
  } finally {
    resume()
  }
  await expect(page.getByTestId('book-studio-loading')).toHaveCount(0)
}

async function checkNarrowDraft(page: Page) {
  const script = page.getByTestId('book-studio-script-input')
  const text = await script.inputValue()
  const css = await page.addStyleTag({
    content:
      '[data-testid="book-studio-script-input"] {font-family:"Missing-CY-Test", sans-serif !important;}',
  })
  try {
    const long = '画面第 12 页 · 1.50s 预览 MotionFrameEditor2026'.repeat(24)
    await script.fill(long)
    await capture(page, 'fallback', 'book-studio-script-input')
    await expect(script).toHaveValue(long)
    expect(await script.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  } finally {
    await css.evaluate((node) => {
      if (node instanceof Element) node.remove()
    })
    await script.fill(text)
  }
}

async function retryOnce(page: Page) {
  const refresh = page.getByTestId('animation-refresh')
  let count = 0
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const fail = async (route: import('@playwright/test').Route) => {
    count++
    await gate
    await route.fulfill({ status: 503, json: { message: '配方暂不可用' } })
  }
  await page.route('**/animations/recipes', fail)
  try {
    await refresh.click()
    await expect(refresh).toBeDisabled()
    await refresh.evaluate((el) => (el as HTMLButtonElement).click())
    await expect.poll(() => count).toBe(1)
  } finally {
    release()
  }
  await expect(page.getByTestId('animation-error')).toBeVisible()
  await page.unroute('**/animations/recipes', fail)
  expect(count).toBe(1)
}

async function readOnly(page: Page, s: Awaited<ReturnType<typeof startStudioWebServices>>) {
  const viewer = await createSessionAccount(s.apiBase, 'studio-reader@example.test', '图书只读')
  await assignMemberByEmail(s.apiBase, s.workspaceId, viewer.email, 'viewer')
  await login(page, s.webBase, viewer.cookie)
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/cy/books')) writes.push(r.method())
  })
  await page.reload()
  const by = (id: string) => page.getByTestId(id)
  await expect(by('book-studio-readonly-note')).toBeVisible()
  await expect(by('book-studio-pdf-input')).toHaveCount(0)
  for (const id of [
    'creation-submit',
    'creation-batch-add',
    'creation-batch-submit',
    'creation-pair-audios',
    'creation-pair-scripts',
    'creation-pair-inserts',
    'book-studio-approve',
  ]) {
    await expect(by(id)).toBeDisabled()
  }
  await expect(by('book-studio-save-draft')).toHaveCount(0)
  await capture(page, 'readonly-script', 'book-studio-script-panel')
  await capture(page, 'readonly', 'creation-batch')
  await revokeEntitlement(s.apiBase, viewer.cookie, s.workspaceId, 'cy')
  await page.reload()
  await expect(by('book-studio-denied')).toBeVisible()
  await expect(by('book-studio-workspace')).toHaveCount(0)
  await capture(page, 'denied')
  expect(writes).toEqual([])
}

async function checkLayoutChoice(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  const revision = await by('book-studio-draft').getAttribute('data-revision')
  const summary = by('book-studio-choice-summary')
  await expect.soft(summary).toContainText('稿件 v' + revision, { timeout: 1000 })
  await expect.soft(summary).toContainText(/深色知识排版.*帧/u, { timeout: 1000 })
  await expect(summary).toContainText(/第 4 页.*7\.00s/u)
  await by('book-studio-choose-layout').first().press('Enter')
  await expect.soft(summary).toContainText('纸感编辑排版', { timeout: 1000 })
  await by('book-studio-choose-layout').nth(1).press('Enter')
  await expect(by('book-studio-choose-layout').nth(1)).toBeFocused()
  return revision
}

test('CY-011/012/015 从选书到改稿、选款和批量，损坏文件不替换当前书稿', async ({ page }) => {
  const s = await startStudioWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, new URL(s.webBase).origin, blocked, s.allowedOrigins)
    await openStudio(page, s)
    const by = (id: string) => page.getByTestId(id)
    await expect(by('book-studio-empty')).toBeVisible()
    await shelfLoading(page)
    await capture(page, 'empty')
    await uploadPdf(page)
    await capture(page, 'shelf')
    await expect.soft(by('book-studio-generate-ideas')).toBeInViewport({ timeout: 1000 })
    await editDraft(page)
    await checkNarrowDraft(page)
    await capture(page, 'draft')
    const script = by('book-studio-script-input')
    await expect.soft(script).toBeInViewport({ timeout: 1000 })
    const text = await script.inputValue()
    await by('book-studio-pdf-input').setInputFiles({
      name: '损坏.pdf',
      mimeType: 'application/pdf',
      buffer: corruptPdf(),
    })
    await expect(by('book-studio-error')).toContainText('损坏')
    await expect(script).toHaveValue(text)
    await capture(page, 'recovery')
    const pages = page.getByText('书页摘录', { exact: true })
    await pages.press('Enter')
    await expect(by('book-studio-page').first()).toBeVisible()
    await pages.press('Enter')
    await expect(pages).toBeFocused()
    await expect(by('book-studio-page').first()).toBeHidden()
    await by('book-studio-lock').click()
    await expect(by('book-studio-locked-summary')).toBeVisible()
    await by('book-studio-generate-layouts').click()
    await expect(by('book-studio-layout')).toHaveCount(3)
    await by('book-studio-choose-layout').nth(1).press('Enter')
    await expect(by('book-studio-final')).toBeDisabled()
    await capture(page, 'layouts', 'book-studio-layout-panel')
    const revision = await checkLayoutChoice(page)
    await by('creation-mode-pick').click()
    const option = by('creation-style-STY-02').locator('input')
    await option.check()
    await capture(page, 'choice', 'book-studio-creation-panel')
    await by('creation-batch-add').click()
    await expect(by('creation-batch-item')).toHaveCount(1)
    await capture(page, 'batch', 'creation-batch')
    await expect.soft(by('creation-batch-item')).toContainText('入队时 v' + revision, { timeout: 1000 })
    await by('creation-batch-remove').click()
    await expect(by('creation-batch-item')).toHaveCount(0)
    await expect(script).toHaveValue(text)
    await readOnly(page, s)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('CY-003 素材和快照渲染在首屏，编辑下一版时保留可播放预览', async ({ page }) => {
  const s = await startAnimationWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, new URL(s.webBase).origin, blocked, [new URL(s.platform.url).origin])
    await openAnimation(page, s)
    const by = (id: string) => page.getByTestId('animation-' + id)
    const image = page.getByRole('figure', { name: '输入素材预览' }).locator('img')
    await expect(image).toBeVisible()
    await capture(page, 'source')
    await expect.soft(image).toBeInViewport({ ratio: 0.9, timeout: 1000 })
    await expect.soft(by('create-snapshot')).toBeInViewport({ timeout: 1000 })
    const { digest } = await createSnapshotOne(page, s)
    await expect(image).toBeVisible()
    await capture(page, 'snapshot')
    const sha = await renderPreview(page)
    await capture(page, 'preview')
    await expect.soft(by('preview-video')).toBeInViewport({ ratio: 0.8, timeout: 1000 })
    await by('frames').fill('4')
    await expect(by('output-summary')).toContainText('4 帧')
    await expect(by('snapshot-detail')).toHaveAttribute('data-snapshot-digest', digest)
    await expect(by('snapshot-timeline')).toContainText('2 帧')
    await expect(by('snapshot-item')).toHaveCount(1)
    await capture(page, 'edit')
    await expect.soft(by('snapshot-timeline')).toBeVisible({ timeout: 1000 })
    await expect.soft(by('snapshot-detail').getByText(/快照素材/u)).toBeVisible({ timeout: 1000 })
    await page.getByRole('button', { name: '折叠快照与渲染' }).press('Enter')
    await expect(by('snapshot-panel')).toBeHidden()
    await expect(by('preview-video')).toBeVisible()
    await page.getByRole('button', { name: '展开快照与渲染' }).press('Enter')
    await expect(by('frames')).toHaveValue('4')
    const details = page.getByText('核对模板与输入快照', { exact: true })
    await details.press('Enter')
    await expect(by('template-freeze')).toBeVisible()
    await details.press('Enter')
    await expect(details).toBeFocused()
    await expect(by('template-freeze')).toBeHidden()
    await retryOnce(page)
    await expect(by('error')).toBeVisible()
    await expect(by('preview-video')).toHaveAttribute('data-output-sha256', sha)
    await capture(page, 'refresh-error')
    await by('refresh').press('Enter')
    await expect(by('notice')).toContainText('已刷新')
    await expect(by('error')).toHaveCount(0)
    await expect(by('frames')).toHaveValue('4')
    await expect(by('snapshot-detail')).toHaveAttribute('data-snapshot-digest', digest)
    await expect(by('preview-video')).toHaveAttribute('data-output-sha256', sha)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('CY-003/004/011 只读空项目不提示创建、保存和导入', async ({ page }) => {
  const s = await startStudioWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, new URL(s.webBase).origin, blocked, s.allowedOrigins)
    const viewer = await createSessionAccount(s.apiBase, 'empty-reader@example.test', '只读查看')
    await assignMemberByEmail(s.apiBase, s.workspaceId, viewer.email, 'viewer')
    await login(page, s.webBase, viewer.cookie)
    const by = (id: string) => page.getByTestId(id)
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.method() !== 'GET' && r.url().includes('/workbenches/cy/'))
        writes.push(new URL(r.url()).pathname.split('/').at(-1)!)
    })
    for (const [tab, ready] of [
      ['books', 'book-studio-empty'],
      ['animation', 'animation-snapshot-empty'],
      ['script-pairing', 'pairing-video-empty'],
    ] as const) {
      await page.goto(
        s.webBase + '/workbench/cy/projects/' + s.projectId + '/' + tab + '?workspaceId=' + s.workspaceId,
      )
      await expect(by(ready)).toBeVisible()
      await expect(by('animation-loading')).toHaveCount(0)
      await capture(page, 'viewer-' + tab)
      const content = await page.getByRole('main').innerText()
      await test.info().attach(tab, { body: content, contentType: 'text/plain' })
      expect.soft(content).toContain('可写成员')
      expect.soft(content).not.toMatch(/请先在模板页|请先在素材页|导入原片后|请先.*保存|创建快照后/u)
      if (tab === 'books') {
        expect.soft(content.match(/书架暂无图书/gu)).toHaveLength(1)
        await expect(by('book-studio-pdf-input')).toHaveCount(0)
      }
      if (tab === 'animation') {
        await expect(by('animation-create-snapshot')).toHaveCount(0)
        await expect(by('animation-refresh')).toBeEnabled()
      }
      if (tab === 'script-pairing') {
        await expect.soft(by('pairing-upload-panel')).toHaveCount(0, { timeout: 1000 })
        await by('pairing-refresh-board').press('Enter')
        await expect(by(ready)).toBeVisible()
      }
    }
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
