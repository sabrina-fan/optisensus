import { test, expect, type Page } from '@playwright/test'
import { submitLoginForm } from './support/permissions-web-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditRevisionWebServices } from './support/cy-007-edit-revision-web-services.mts'

async function capture(page: Page, name: 'missing' | 'preview') {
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
    for (const width of [390, 768, 1440]) {
      const prefix = [name, width, theme.colorScheme].join('-')
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
      await page.screenshot({
        path: test.info().outputPath(prefix + '.png'),
        animations: 'disabled',
        fullPage: true,
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth), prefix).toBe(width)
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
test('CY-007 · 从审批进入，批注和改片各提交一次，重开保留版本与审批历史', async ({ page }) => {
  const s = await startEditRevisionWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked, [s.platformOrigin, new URL(s.apiBase).origin])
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
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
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
