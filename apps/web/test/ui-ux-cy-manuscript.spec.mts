import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { assignMemberByEmail, createSessionAccount, removeMember } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startManuscriptWebServices,
  type ManuscriptWebServices,
} from './support/cy-013-manuscript-services.mts'
import { openManuscript } from './support/cy-013-manuscript-flow.mts'

async function inspectWidths(page: Page, info: TestInfo, stage = 'draft') {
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
        path: info.outputPath(stage + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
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

async function openMobileDraft(page: Page, s: ManuscriptWebServices) {
  const blocked: string[] = []
  await blockExternal(page, new URL(s.webBase).origin, blocked, [s.platformOrigin, s.simulatorOrigin])
  await page.setViewportSize({ width: 390, height: 844 })
  await openManuscript(page, s)
  return blocked
}

test('CY-013 原稿校对的项目入口无需横滑，切换宽度与键盘移动保留草稿', async ({ page }, info) => {
  const s = await startManuscriptWebServices()
  try {
    const blocked = await openMobileDraft(page, s)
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
    await expect(page.locator('[data-layout="editor"]')).toHaveCount(1)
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

test('CY-013 保存后展开历史保留未存校订，切换布局不重读，撤权不显示旧稿', async ({ page }, info) => {
  const s = await startManuscriptWebServices()
  try {
    const blocked = await openMobileDraft(page, s)
    await page.getByTestId('manuscript-paste-input').fill('沿河向前走，经过两座桥。')
    await page.getByTestId('manuscript-use-paste').press('Enter')
    await page.getByTestId('manuscript-analyze').press('Enter')
    await expect(page.getByTestId('manuscript-save')).toBeEnabled()
    await page.getByTestId('manuscript-save').press('Enter')
    await expect(page.getByTestId('manuscript-notice')).toContainText('初版修订 0')
    const calls: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/projects/' + s.projectId + '/')) calls.push(r.method() + ' ' + r.url())
    })
    const cue = page.getByTestId('manuscript-cue-text').first()
    await cue.fill('岸边校订，尚未保存。')
    const toggle = page.getByRole('button', { name: '修订历史与详情' })
    await toggle.press('Enter')
    await expect(page.getByTestId('manuscript-history-item')).toHaveAttribute('data-active', 'true')
    await page.getByTestId('manuscript-history-select').press('Escape')
    await expect(toggle).toBeFocused()
    await expect(page.getByTestId('manuscript-history-panel')).toBeHidden()
    await inspectWidths(page, info, 'saved')
    await expect(cue).toHaveValue('岸边校订，尚未保存。')
    await expect(page.getByTestId('manuscript-detail')).toHaveAttribute('data-revision', '0')
    expect(calls).toEqual([])
    const viewer = await createSessionAccount(s.apiBase, 'history-reader@example.test', '历史只读')
    const id = await assignMemberByEmail(s.apiBase, s.workspaceId, viewer.email, 'viewer')
    await login(page, s.webBase, viewer.cookie)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await expect(page.getByTestId('manuscript-detail-paragraph')).toContainText('经过两座桥')
    await expect(page.getByTestId('manuscript-save')).toHaveCount(0)
    await expect(cue).toHaveCount(0)
    await removeMember(s.apiBase, s.cookie, s.workspaceId, id)
    await page.reload()
    await expect(page.getByTestId('manuscript-denied')).toBeVisible()
    await expect(page.getByTestId('manuscript-workspace')).toHaveCount(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
