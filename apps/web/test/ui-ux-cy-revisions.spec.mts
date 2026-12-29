import { test as baseTest, expect, type Page } from '@playwright/test'
import {
  assignMemberByEmail,
  createSessionAccount,
  revokeEntitlement,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount, submitLoginForm } from './support/permissions-web-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startEditRevisionWebServices,
  type EditRevisionWebServices,
} from './support/cy-007-edit-revision-web-services.mts'

const test = baseTest.extend<{ revision: EditRevisionWebServices }>({
  revision: async ({ page }, use) => {
    const service = await startEditRevisionWebServices()
    const blocked: string[] = []
    try {
      await blockExternal(page, service.webBase, blocked, [
        service.platformOrigin,
        new URL(service.apiBase).origin,
      ])
      await use(service)
      expect(blocked).toEqual([])
    } finally {
      await service.close()
    }
  },
})

async function capture(page: Page, name: 'missing' | 'preview' | 'editor') {
  const themes = [
    { colorScheme: 'dark', reducedMotion: 'reduce' },
    { colorScheme: 'light', reducedMotion: 'no-preference' },
  ] as const
  for (const theme of themes) {
    await page.emulateMedia(theme)
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.colorScheme)
    if (name === 'preview' && theme.reducedMotion === 'reduce') {
      const link = page.getByRole('link', { name: '改片预览', exact: true })
      await link.hover()
      expect(
        await link.evaluate((el) =>
          el.getAnimations().some((a) => Number(a.effect?.getComputedTiming().endTime ?? 0) > 1),
        ),
      ).toBe(false)
    }
    const widths = name === 'editor' ? [1440, 820, 390] : [390, 768, 820, 1440]
    for (const width of widths) {
      const prefix = [name, width, theme.colorScheme].join('-')
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
      if (name === 'editor') await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: test.info().outputPath(prefix + '.png'),
        animations: 'disabled',
        fullPage: name !== 'editor',
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth), prefix).toBe(width)
      if (name === 'editor') {
        await expect(page.getByTestId('rev-player-video')).toHaveJSProperty('currentTime', 1.235)
        await expect(page.getByTestId('rev-capture-button')).toBeInViewport()
        await expect(page.getByTestId('rev-draft-chip')).toHaveCount(1)
      }
      if (name === 'preview') {
        const card = page.getByTestId('rev-patch-card')
        await expect(card).toHaveAttribute('data-status', 'preview')
        await card.screenshot({
          path: test.info().outputPath(prefix + '-changes.png'),
          animations: 'disabled',
        })
      }
    }
  }
}

async function review(page: Page) {
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') writes.push(new URL(r.url()).pathname)
  })
  await expect(page.getByTestId('rev-active-target')).toContainText('R1')
  await page.getByTestId('rev-attach-frame-job').first().click()
  await verifyEditorContinuity(page)
  await page.getByTestId('rev-save-annotation-button').click()
  await expect(page.getByTestId('rev-saved-annotation')).toHaveCount(1)
  await page.getByTestId('rev-patch-prompt-input').fill('根据批注优化标题并缩短至 4 帧')
  await page.getByTestId('rev-generate-patch-button').click()
  await expect(page.getByTestId('rev-patch-diff')).toContainText('批注修订二版', { timeout: 30000 })
  await capture(page, 'preview')
  const workspace = page.getByTestId('rev-workspace')
  expect.soft(await workspace.innerText()).not.toMatch(/CY-00[67]|FRAME-03|SH-004|Shell|tpl_|ans_|anr_/u)
  const diagnostics = page.getByTestId('rev-patch-card').getByText('模板与调用记录')
  await expect(diagnostics).toBeVisible()
  await diagnostics.press('Enter')
  expect(await page.getByTestId('rev-patch-card').innerText()).toContain('tpl_')
  await diagnostics.press('Space')
  await page.getByRole('link', { name: '版本历史', exact: true }).click()
  await expect(page.getByTestId('rev-history-panel')).toBeFocused()
  await page.getByRole('link', { name: '改片预览', exact: true }).click()
  await expect(page.getByTestId('rev-patch-panel')).toBeFocused()
  await page.getByTestId('rev-patch-apply-button').click()
  await expect(page.getByTestId('rev-active-target')).toContainText('R2', { timeout: 30000 })
  await expect(page.getByTestId('rev-approval-item').first()).toHaveAttribute('data-status', 'invalidated')
  await page.reload()
  await expect(page.getByTestId('rev-revision-item')).toHaveCount(2)
  await expect(page.getByTestId('rev-saved-annotation')).toHaveCount(1)
  await expect(page.getByTestId('rev-patch-card')).toHaveCount(1)
  expect(writes.filter((path) => path.endsWith('/patches/generate'))).toHaveLength(1)
  expect(writes.filter((path) => path.endsWith('/apply'))).toHaveLength(1)
  expect(writes.filter((path) => path.endsWith('/annotations'))).toHaveLength(1)
  expect(writes).toHaveLength(3)
  await cancelConflict(page)
  expect(writes).toHaveLength(4)
}
test('CY-007 · 从审批进入，批注和改片各提交一次，重开保留版本与审批历史', async ({ page, revision: s }) => {
  await page.goto(s.webBase + '/login')
  await submitLoginForm(page, s.email, s.password)
  await expect(page).toHaveURL(/\/workbench$/u)
  const base = s.webBase + '/workbench/cy/projects/' + s.projectId
  const url = base + '/revisions?workspaceId=' + s.workspaceId
  await page.goto(url)
  await expect(page.getByTestId('back-to-approvals')).toHaveAttribute(
    'href',
    new URL(base).pathname + '/edit-approvals?workspaceId=' + s.workspaceId,
  )
  expect.soft(await page.getByTestId('revisions-missing-edit').innerText()).not.toContain('CY-006')
  await capture(page, 'missing')
  await page.route(
    '**/edits/' + s.editId + '/revisions',
    (route) => route.fulfill({ status: 503, json: { message: '服务暂不可用' } }),
    { times: 1 },
  )
  await page.goto(url + '&editId=' + s.editId + '&studio=1&unused=omit')
  await expect(page.getByTestId('rev-error')).toBeVisible()
  const retry = page.getByRole('button', { name: '重新加载改片', exact: true })
  await expect(retry).toBeVisible()
  await retry.click()
  await verifyRevisionNavigation(page)
  await review(page)
})

async function cancelConflict(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByTestId('rev-target-revision-select').selectOption('1:3')
  await page.getByTestId('rev-attach-frame-job').first().click()
  const save = page.getByTestId('rev-save-annotation-button')
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/annotations')),
    save.click(),
  ])
  expect(response.status()).toBe(409)
  const conflict = page.getByTestId('rev-conflict-dialog')
  await expect(conflict).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('conflict.png') })
  await expect(conflict.getByRole('button', { name: '取消' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(conflict).toHaveCount(0)
  await expect(save).toBeFocused()
  await expect(page.getByTestId('rev-draft-chip')).toHaveCount(1)
  await expect(page.getByTestId('rev-active-target')).toContainText('R2')
}

async function verifyRevisionNavigation(page: Page) {
  const nav = page.getByRole('navigation', { name: '项目导航' })
  const current = nav.locator('[aria-current="page"]')
  await expect(current).toHaveText('版本改片')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(current).toBeInViewport({ ratio: 0.99 })
  const approval = nav.getByRole('link', { name: '截图与样片审批' })
  await expect
    .soft(approval)
    .toHaveAttribute('href', (await page.getByTestId('back-to-edit-approvals').getAttribute('href'))!, {
      timeout: 700,
    })
  await approval.focus()
  await page.keyboard.press('Tab')
  await expect(current).toBeFocused()
  await expect(current).toBeInViewport({ ratio: 0.99 })
  await page.screenshot({ path: test.info().outputPath('nav.png') })
  await page.keyboard.press('Shift+Tab')
  await expect(approval).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('#cy-annotate')).toBeVisible()
  const url = page.url()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(url + '#cy-annotate')
  await expect(page.locator('#cy-annotate')).toBeFocused()
}

async function verifyEditorContinuity(page: Page) {
  const work = page.getByTestId('rev-workspace')
  const video = work.getByTestId('rev-player-video')
  await video.evaluate(async (node: HTMLVideoElement) => {
    await node.play()
    node.pause()
    const ready = new Promise<void>((resolve) =>
      node.addEventListener('seeked', () => resolve(), { once: true }),
    )
    node.currentTime = 1.235
    await ready
  })
  const player = await video.elementHandle()
  const text = work.getByTestId('rev-annotation-input')
  const draft = await text.inputValue()
  const reads: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/revisions') || request.resourceType() === 'media') reads.push(request.url())
  })
  const steps = work.getByRole('navigation', { name: '改片步骤' })
  const history = steps.getByRole('link', { name: '版本历史' })
  await expect(video).toBeVisible()
  await capture(page, 'editor')
  await expect(text).toHaveValue(draft)
  expect(await video.evaluate((node, original) => node === original, player)).toBe(true)
  await expect(work.getByRole('region', { name: '改片方案' })).toBeVisible()
  await history.press('Enter')
  await expect(work.getByTestId('rev-history-panel')).toBeFocused()
  await page.keyboard.press('Escape')
  const toggle = work.getByRole('button', { name: '修订与审批记录' })
  await expect(toggle).toBeFocused()
  await expect(work.getByTestId('rev-history-panel')).toBeHidden()
  await history.press('Enter')
  await expect(work.getByTestId('rev-history-panel')).toBeFocused()
  await steps.getByRole('link', { name: '取帧批注' }).press('Enter')
  await expect(work.getByTestId('rev-annotations-panel')).toBeFocused()
  await expect(text).toHaveValue(draft)
  expect(reads).toEqual([])
}

test('CY-007 · 驳回保留原版，只读不能改片，撤权重开不再读取作品', async ({ page, revision: s }) => {
  const query = new URLSearchParams({ workspaceId: s.workspaceId, editId: s.editId })
  const url = `${s.webBase}/workbench/cy/projects/${s.projectId}/revisions?${query}`
  await loginBrowserAccount(page, s.webBase, s.email)
  await page.goto(url)
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/edits/'))
      writes.push(new URL(request.url()).pathname.split('/').at(-1)!)
  })
  await page.getByTestId('rev-patch-prompt-input').fill('根据批注优化标题并缩短至 4 帧')
  await page.getByTestId('rev-generate-patch-button').press('Enter')
  await page.getByTestId('rev-patch-note-input').fill('保留原版标题')
  await page.getByTestId('rev-patch-reject-button').press('Enter')
  await expect(page.getByTestId('rev-patch-card')).toHaveAttribute('data-status', 'rejected')
  await expect(page.getByTestId('rev-revision-item')).toHaveCount(1)
  expect(writes).toEqual(['generate', 'reject'])
  const viewer = await createSessionAccount(s.apiBase, 'revision-viewer@example.test', '改片查看者')
  await assignMemberByEmail(s.apiBase, s.workspaceId, viewer.email, 'viewer')
  await loginBrowserAccount(page, s.webBase, viewer.email)
  await page.goto(url)
  await expect(page.getByTestId('rev-workspace')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('rev-patch-card')).toContainText('保留原版标题')
  for (const id of [
    'capture-button',
    'attach-frame-job',
    'save-annotation-button',
    'replace-upload',
    'generate-patch-button',
    'undo-button',
  ]) {
    await expect(page.getByTestId('rev-' + id)).toBeDisabled()
  }
  await page.screenshot({ path: test.info().outputPath('viewer.png'), fullPage: true })
  await revokeEntitlement(s.apiBase, viewer.cookie, s.workspaceId, 'cy')
  const reads: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/edits/')) reads.push(r.url())
  })
  await page.reload()
  await expect(page.getByTestId('revisions-denied')).toBeVisible()
  await expect(page.getByTestId('rev-workspace')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('revoked.png') })
  expect(reads).toEqual([])
  expect(writes).toEqual(['generate', 'reject'])
})
