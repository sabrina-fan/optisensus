import {
  createProject,
  createWorkspace,
  grantEntitlement,
  acceptInvitation,
  inviteMember,
  revokeEntitlement,
  listProjects,
} from './support/permissions-web-api.mts'
import { expect, test, type Page } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { prepareGalleryWebData } from './support/gallery-web-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

let services: WebServices
let data: WebPermissionData
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' })

test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
  await prepareGalleryWebData(services, data)
})
test.afterAll(async () => {
  await services?.close()
})
test.beforeEach(async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
})
test.afterEach(() => {
  expect(services.blocked).toEqual([])
})

async function open(page: Page, bench: string, space = data.workspaces.multi) {
  await page.goto(services.webBase + '/workbench/' + bench + '?workspaceId=' + encodeURIComponent(space))
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  await expect(page.getByTestId('delivery-panel')).toHaveCount(0)
  await expect(page.getByTestId('gallery-panel')).toHaveCount(0)
}

async function measure(page: Page, label: string) {
  await page.evaluate(() => document.fonts.ready)
  const metrics = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    sections: [...document.querySelectorAll('[data-testid="workbench-detail"] section')]
      .map((el) => [el.getAttribute('data-testid') ?? el.getAttribute('aria-label'), el.clientHeight])
      .slice(0, 10),
  }))
  console.log(label, JSON.stringify(metrics))
  if (label.endsWith('-390'))
    await page.screenshot({ path: test.info().outputPath(label + '-viewport.png'), animations: 'disabled' })
  await page.screenshot({
    path: test.info().outputPath(label + '.png'),
    fullPage: true,
    animations: 'disabled',
  })
  expect(metrics.width).toBe(metrics.viewport)
  return metrics.height
}
test('三台正式入口在窄屏首屏可达，管理工具不挤占创作区', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  for (const bench of ['cy', 'ic', 'jm']) {
    await open(page, bench)
    const height = await measure(page, bench + '-390')
    expect.soft(height).toBeLessThan(1688)
    const links =
      bench === 'cy'
        ? page.getByRole('navigation', { name: '创作模块' }).getByRole('link')
        : page.getByTestId(bench === 'ic' ? 'ic-start' : 'jm-start-project')
    await expect(links).toHaveCount(bench === 'cy' ? 3 : 1)
    for (const link of await links.all()) await expect(link).toBeInViewport({ ratio: 1 })
  }
})

test('多项目切换模块保留工作空间、工程与正式取帧路径，键盘可展开项目和工具并归焦', async ({ page }) => {
  const space = data.workspaces.cy
  const owner = data.accounts.cy
  const other = await createProject(services.apiBase, owner.cookie, space, 'cy', '海风与松林')
  const first = data.projects.cy
  await loginBrowserAccount(page, services.webBase, owner.email)
  await open(page, 'cy', space)
  const modules = page.getByRole('navigation', { name: '创作模块' })
  const selector = page.getByRole('combobox', { name: '当前项目' })
  await expect(selector).toHaveValue(other.id)
  const studio = page.getByRole('region', { name: 'CY 创作工作台' })
  const menu = page.getByText(/其他项目（1）/)
  const older = page.locator('[data-testid="detail-project-item"][data-project-id="' + first.id + '"]')
  await expect(older).toBeHidden()
  await menu.press('Enter')
  await expect(older).toBeVisible()
  await older.getByTestId('detail-workflow-link').press('Tab')
  const more = older.getByText('更多创作')
  await expect(more).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(older.getByRole('link', { name: '工程剪辑' })).toBeFocused()
  await selector.selectOption(first.id)
  const prefix = '/workbench/cy/projects/' + first.id + '/'
  for (const [i, path] of ['editor', 'animation', 'books'].entries()) {
    await expect(modules.getByRole('link').nth(i)).toHaveAttribute(
      'href',
      prefix + path + '?workspaceId=' + space,
    )
  }
  const frame = prefix + 'frame-jobs?workspaceId=' + space + '&studio=1'
  await expect(studio.getByRole('link', { name: '取帧任务' })).toHaveAttribute('href', frame)
  await expect(older.getByTestId('detail-frame-jobs-link')).toHaveAttribute('href', frame)
  await expect(older.getByRole('link', { name: '参考片研究' })).toHaveAttribute(
    'href',
    prefix + 'reference-proposals?workspaceId=' + space,
  )
  await expect(page.getByRole('button', { name: '风格图鉴', exact: true })).toHaveCount(0)
  await expect(page.getByTestId('delivery-panel')).toHaveCount(0)
  await expect(selector).toHaveValue(first.id)
})

test('单台空项目创建一次，返回后可重开，查看者无新建操作，撤权后无项目', async ({ page }) => {
  const { apiBase, webBase } = services
  const owner = data.accounts.invitee
  const space = await createWorkspace(apiBase, owner.email, '声景工作室')
  await grantEntitlement(apiBase, owner.cookie, space, 'jm')
  await loginBrowserAccount(page, webBase, owner.email)
  await open(page, 'jm', space)
  await expect(page.getByTestId('detail-project-empty')).toBeVisible()
  const create = page.getByRole('button', { name: '新建项目' })
  await expect(create).toBeInViewport()
  await create.press('Enter')
  await page.keyboard.press('Escape')
  await expect(create).toBeFocused()
  await create.click()
  await page.getByLabel('项目名称').fill('山中来信')
  await page.getByRole('button', { name: '创建并打开' }).click()
  await expect(page.getByTestId('narration-project-name')).toHaveText('山中来信')
  const { projects } = await listProjects(apiBase, owner.cookie, space, 'jm')
  expect(projects).toHaveLength(1)
  const href = '/workbench/jm/projects/' + projects[0]!.id + '/narration?workspaceId=' + space
  await expect(page).toHaveURL(webBase + href)
  await page.goBack()
  await expect(page.getByTestId('jm-start-project')).toHaveAttribute('href', href)
  const viewer = data.accounts.jm
  await acceptInvitation(
    apiBase,
    viewer.cookie,
    await inviteMember(apiBase, owner.cookie, space, viewer.email, 'viewer'),
  )
  await loginBrowserAccount(page, webBase, viewer.email)
  await open(page, 'jm', space)
  await expect(create).toHaveCount(0)
  await expect(page.getByTestId('jm-start-project')).toContainText('只读查看')
  await expect(page.getByTestId('detail-jm-narration-link')).toHaveAttribute('href', href)
  await revokeEntitlement(apiBase, owner.cookie, space, 'jm')
  await page.reload()
  await expect(page.getByTestId('workbench-denied')).toBeVisible()
  await expect(page.getByText('山中来信')).toHaveCount(0)
})

test('桌面和平板双主题下保留三台各自的开始入口和工作空间', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  for (const bench of ['cy', 'ic', 'jm']) {
    await open(page, bench)
    for (const [width, height] of [
      [1440, 900],
      [768, 1024],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height })
      for (const colorScheme of ['dark', 'light'] as const) {
        await page.emulateMedia({ colorScheme })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        await measure(page, bench + '-' + width + '-' + colorScheme)
      }
    }
    const start = page.getByTestId('workbench-detail')
    for (const link of await start.locator('a[href*="workspaceId="]').all()) {
      const url = new URL((await link.getAttribute('href'))!, services.webBase)
      expect(url.searchParams.get('workspaceId')).toBe(data.workspaces.multi)
    }
  }
})

test('重复回车与双击只导航一次，画布链接仍可正常打开', async ({ page }) => {
  const space = data.workspaces.ic
  await loginBrowserAccount(page, services.webBase, data.accounts.ic.email)
  await open(page, 'ic', space)
  const link = page.getByTestId('ic-start')
  const href = '/ic-001/canvas?workspaceId=' + space
  await expect(link).toHaveAttribute('href', href)
  await link.focus()
  const repeated = await link.evaluate((node) => {
    const key = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, cancelable: true, bubbles: true })
    const click = new MouseEvent('click', { detail: 2, cancelable: true, bubbles: true })
    return [node.dispatchEvent(key), node.dispatchEvent(click)]
  })
  expect(repeated).toEqual([false, false])
  const destinations: string[] = []
  page.on('request', (request) => {
    if (request.isNavigationRequest()) destinations.push(request.url())
  })
  await link.press('Enter')
  await expect(page).toHaveURL(services.webBase + href)
  expect(destinations).toEqual([services.webBase + href])
})

test('UI-UX-ALL 长项目名在字体回退和切换宽度后仍指向同一工程，设置可键盘收起', async ({ page }, info) => {
  const { apiBase, webBase } = services
  const owner = data.accounts.cy
  const space = data.workspaces.cy
  const name = '沿岸片头 24fps · ' + 'Coast2026'.repeat(18)
  const project = await createProject(apiBase, owner.cookie, space, 'cy', name)
  await loginBrowserAccount(page, webBase, owner.email)
  await open(page, 'cy', space)
  const selector = page.getByRole('combobox', { name: '当前项目' })
  await selector.selectOption(project.id)
  await page.addStyleTag({
    content: '[data-testid="workbench-detail"] * {font-family:"Missing UI", sans-serif !important}',
  })
  const row = page.getByTestId('detail-project-item').filter({ hasText: name })
  await expect(row).toBeVisible()
  for (const width of [320, 390, 820, 1440]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 })
    await expect(selector).toHaveValue(project.id)
    await expect(page.getByRole('link', { name: '进入剪辑' })).toHaveAttribute(
      'href',
      '/workbench/cy/projects/' + project.id + '/editor?workspaceId=' + space,
    )
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: info.outputPath('long-' + width + '.png'), fullPage: true })
  }
  const settings = page.getByText('工作空间与设置', { exact: true })
  await settings.press('Enter')
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('detail-model-settings-link')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Space')
  await expect(settings).toBeFocused()
  await expect(page.getByTestId('detail-model-settings-link')).toBeHidden()
})
