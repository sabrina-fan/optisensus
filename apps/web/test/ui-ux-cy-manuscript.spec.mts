import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { assignMemberByEmail, createSessionAccount } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startManuscriptWebServices } from './support/cy-013-manuscript-services.mts'
import { openManuscript } from './support/cy-013-manuscript-flow.mts'

async function inspectWidths(page: Page, info: TestInfo) {
  const nav = page.getByRole('navigation', { name: '项目导航' })
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: info.outputPath('draft-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      const hidden = await nav.evaluate((el) => {
        const box = el.getBoundingClientRect()
        return Array.from(el.querySelectorAll('a'))
          .filter((a) => {
            const r = a.getBoundingClientRect()
            return r.left < box.left - 1 || r.right > box.right + 1 || r.bottom > innerHeight
          })
          .map((a) => a.textContent)
      })

      expect.soft(hidden, width + '-' + colorScheme).toEqual([])
      await expect.soft(page.getByTestId('manuscript-paragraph').first()).toBeInViewport({ timeout: 500 })
    }
  }
}

test('CY-013 原稿校对的项目入口无需横滑，切换宽度与键盘移动保留草稿', async ({ page }, info) => {
  const s = await startManuscriptWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, new URL(s.webBase).origin, blocked, [s.platformOrigin, s.simulatorOrigin])
    await page.setViewportSize({ width: 390, height: 844 })
    await openManuscript(page, s)
    const paste = page.getByTestId('manuscript-paste-input')
    const text = '河面上映出第一缕晨光。\n\n岸边的鸟群从芦苇间起飞。'
    await paste.fill(text)
    await page.getByTestId('manuscript-use-paste').press('Enter')
    const paragraphs = page.getByTestId('manuscript-paragraph')
    await expect(paragraphs).toHaveCount(2)
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.method() !== 'GET' && r.url().includes('/manuscript')) writes.push(r.method())
    })
    const nav = page.getByRole('navigation', { name: '项目导航' })
    const links = nav.getByRole('link')
    await expect(links).toHaveCount(11)
    await expect(nav.locator('[aria-current="page"]')).toHaveText('原稿校对')
    await inspectWidths(page, info)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByTestId('back-to-workbench').focus()
    for (const link of await links.all()) {
      await page.keyboard.press('Tab')
      await expect(link).toBeFocused()
      await expect(link).toBeInViewport({ ratio: 0.99 })
    }
    await page.keyboard.press('Shift+Tab')
    await expect(links.nth(9)).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(links.nth(8)).toBeFocused()
    await expect(paragraphs.first()).toContainText('第一缕晨光')
    await expect(paragraphs.last()).toContainText('芦苇间起飞')
    const viewer = await createSessionAccount(s.apiBase, 'manuscript-reader@example.test', '原稿只读')
    await assignMemberByEmail(s.apiBase, s.workspaceId, viewer.email, 'viewer')
    await login(page, s.webBase, viewer.cookie)
    await page.reload()
    await expect(page.getByTestId('manuscript-readonly-panel')).toBeVisible()
    await expect(page.getByTestId('manuscript-import-panel')).toHaveCount(0)
    await expect(links).toHaveCount(11)
    await expect(links.first()).toBeInViewport({ ratio: 0.99 })
    await expect(links.last()).toBeInViewport({ ratio: 0.99 })
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
