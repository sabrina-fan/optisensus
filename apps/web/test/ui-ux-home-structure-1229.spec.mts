import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  acceptInvitation,
  inviteMember,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'

test.use({ timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce' })

async function screens(page: Page, info: TestInfo, name: string) {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 820, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      const metrics = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      }))
      expect(metrics).toEqual({ width: viewport.width, reduced: true })
      await page.screenshot({
        path: info.outputPath(name + '-' + viewport.width + '-' + colorScheme + '.png'),
        fullPage: true,
      })
    }
  }
}

function datedProject(services: WebServices, cookie: string, space: string) {
  return async (bench: 'ic' | 'jm' | 'cy', name: string, day: number) => {
    const { id } = await createProject(services.apiBase, cookie, space, bench, name)
    expect(await services.setProjectDates([id], new Date(Date.UTC(2026, 11, day)))).toBe(1)
    return id
  }
}

test('跨台先续开最近更新的作品，返回后从其他项目直接进入对应剪辑', async ({ page }, info) => {
  const services = await startWebServices()
  try {
    const api = services.apiBase
    const owner = await createSessionAccount(api, 'resume-home@example.test', '林舟')
    const space = await createWorkspace(api, owner.email, '沿岸影像工作室')
    const project = datedProject(services, owner.cookie, space)
    for (const bench of ['ic', 'cy', 'jm'] as const) await grantEntitlement(api, owner.cookie, space, bench)
    await project('ic', '冬季港湾', 2)
    await project('jm', '潮汐观察', 5)
    const older = await project('cy', '海岛漫游与沿岸生态记录'.repeat(4), 1)
    const newest = await project('cy', '海风来信', 9)
    await blockExternal(page, services.webBase, services.blocked)
    const calls: string[] = []
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname
      if (path.startsWith('/api/workbench/') || path.startsWith('/api/ic/canvas/'))
        calls.push(r.method() + ' ' + path)
    })
    await loginBrowserAccount(page, services.webBase, owner.email)
    const home = page.getByTestId('workbench-page')
    await expect(home.getByText('暂无成品图')).toHaveCount(4)
    await screens(page, info, 'home')
    expect(calls.filter((c) => c.endsWith('/canvases'))).toHaveLength(1)
    const covers = calls.filter((c) => c.endsWith('/cover'))
    expect(covers).toHaveLength(4)
    expect(new Set(covers).size).toBe(4)
    const editor = (id: string) => '/workbench/cy/projects/' + id + '/editor?workspaceId=' + space
    const first = home.getByTestId('project-item').first()
    expect.soft(await first.textContent()).toBe('海风来信')
    const resume = home.getByRole('link', { name: /继续创作 · 海风来信/ })
    await expect(resume.locator('time')).toHaveText('2026-12-08')
    await expect(resume).toHaveAttribute('href', editor(newest))
    await resume.press('Enter')
    await expect(page).toHaveURL(services.webBase + editor(newest))
    await page.goBack()
    await expect(resume).toBeFocused()
    await home.getByRole('link', { name: /CY·Studio/ }).press('Enter')
    await expect(page.getByTestId('detail-project-item').first().locator('time')).toContainText(
      '2026年12月8日',
    )
    const more = page.getByText('其他项目（1）')
    await more.press('Enter')
    await page.keyboard.press('Tab')
    const row = page.getByTestId('detail-project-item').last()
    await screens(page, info, 'cy')
    const link = row.getByRole('link', { name: '继续剪辑', exact: true })
    await expect(link).toBeFocused()
    await expect(link).toHaveAttribute('href', editor(older))
    await link.press('Enter')
    await expect(page).toHaveURL(services.webBase + editor(older))
    expect(calls.filter((c) => !c.startsWith('GET '))).toEqual([])
    expect(services.blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('只读续开不依赖封面授权，拒绝、过期和失败均保留项目去向', async ({ page }, info) => {
  const services = await startWebServices()
  try {
    const api = services.apiBase
    const owner = await createSessionAccount(api, 'owner-home@example.test', '林舟')
    const viewer = await createSessionAccount(api, 'viewer-home@example.test', '小雨')
    const space = await createWorkspace(api, owner.email, '沿岸影像工作室')
    await grantEntitlement(api, owner.cookie, space, 'cy')
    const project = datedProject(services, owner.cookie, space)
    const denied = await project('cy', '灯塔', 1)
    const expired = await project('cy', '浅滩', 2)
    const newest = await project('cy', '渔歌', 3)
    await acceptInvitation(
      api,
      viewer.cookie,
      await inviteMember(api, owner.cookie, space, viewer.email, 'viewer'),
    )
    await blockExternal(page, services.webBase, services.blocked)
    const reads: string[] = []
    await page.route('**/deliveries/cover', async (route) => {
      const path = new URL(route.request().url()).pathname
      reads.push(route.request().method())
      if (path.includes(denied)) await route.fulfill({ status: 403, json: {} })
      else if (path.includes(expired))
        await route.fulfill({ json: { status: 'ok', cover: { state: 'expired' } } })
      else await route.fulfill({ status: 503, json: {} })
    })
    await loginBrowserAccount(page, services.webBase, viewer.email)
    const home = page.getByTestId('workbench-page')
    for (const [name, status] of [
      ['灯塔', '预览无权限'],
      ['浅滩', '预览已过期'],
      ['渔歌', '预览不可用'],
    ] as const) {
      await expect(home.getByRole('link', { name: new RegExp('查看作品 · ' + name) })).toContainText(status)
    }
    await screens(page, info, 'viewer')
    expect(reads).toEqual(['GET', 'GET', 'GET'])
    await home.getByRole('link', { name: /CY·Studio/ }).click()
    const row = page.getByTestId('detail-project-item').first()
    await expect(row.getByRole('link', { name: '查看剪辑', exact: true })).toHaveAttribute(
      'href',
      '/workbench/cy/projects/' + newest + '/editor?workspaceId=' + space,
    )
    await expect(page.getByRole('link', { name: '继续剪辑' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '新建项目' })).toHaveCount(0)
    expect(services.blocked).toEqual([])
  } finally {
    await services.close()
  }
})
