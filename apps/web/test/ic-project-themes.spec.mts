import { expect, test, type Locator, type Page } from '@playwright/test'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { readable } from './support/qa-business-visual.mts'

async function checkLayout(page: Page, area: Locator, heading: Locator, theme: 'light' | 'dark') {
  const control = area.locator('button:enabled:visible,select:enabled:visible,input:enabled:visible').first()
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await heading.scrollIntoViewIfNeeded()
    await readable(heading, theme)
    const overflow = await area.evaluate((el) => ({
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      panels: [...el.querySelectorAll('li,section,fieldset')]
        .filter((node) => node.scrollWidth > node.clientWidth + 1)
        .map((node) => node.tagName),
    }))
    expect.soft(overflow, theme + ' ' + width).toEqual({ page: 0, panels: [] })
    await control.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(control).toBeFocused()
    await expect(control).toBeInViewport({ ratio: 1 })
    await expect(control).toHaveCSS('outline-style', 'solid')
    expect(
      await control.evaluate((el) => parseFloat(getComputedStyle(el).outlineWidth)),
    ).toBeGreaterThanOrEqual(2)
  }
}

test('IC 项目页在浅深主题和窄屏下保持文字可读、键盘焦点可见', async ({ page }) => {
  const services = await startWebServices()
  try {
    const email = 'ic-theme@example.test'
    const owner = await createSessionAccount(services.apiBase, email, '合成用户')
    const wid = await createWorkspace(services.apiBase, email, '合成工作空间')
    await grantEntitlement(services.apiBase, owner.cookie, wid, 'ic')
    const project = await createProject(services.apiBase, owner.cookie, wid, 'ic', '合成创作项目')
    const blocked: string[] = []
    await blockExternal(page, new URL(services.webBase).origin, blocked, [
      services.platformUrl,
      services.assets.url,
    ])
    await loginBrowserAccount(page, services.webBase, email)
    const projectPath = (name: string) =>
      `/workbench/ic/projects/${project.id}/${name}?workspaceId=${encodeURIComponent(wid)}`
    for (const theme of ['dark', 'light'] as const) {
      await page.evaluate((value) => localStorage.setItem('optisensus.theme', value), theme)
      async function open(path: string) {
        await page.goto(services.webBase + path, { waitUntil: 'networkidle' })
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      }
      await open(projectPath('popost'))
      const popost = page.getByTestId('popost-workspace')
      const blockedEngine = popost.locator('[data-testid="popost-engine-item"][data-approved=false]')
      await checkLayout(page, popost, blockedEngine.locator('strong').first(), theme)
      await open(projectPath('hypit'))
      const studio = page.locator('fieldset').filter({ has: page.locator('#hypit-source-title') })
      await checkLayout(page, studio, studio.locator('#hypit-source-title'), theme)
      const analyze = studio.getByRole('button', { name: '生成复刻方案' })
      await expect(analyze).toHaveCSS('opacity', '1')
      await readable(analyze, theme)
      await open('/ic-007/image')
      const image = page.getByTestId('image-creation-workbench')
      await expect(page.getByTestId('image-project-select')).toHaveValue(project.id)
      await checkLayout(page, image, image.locator('h1'), theme)
      await open('/ic-015/remake')
      const remake = page.getByTestId('remake-workbench')
      await expect(page.getByTestId('remake-project-select')).toHaveValue(project.id)
      await checkLayout(page, remake, remake.locator('h1'), theme)
    }
    expect(blocked).toHaveLength(0)
  } finally {
    await services.close()
  }
})
