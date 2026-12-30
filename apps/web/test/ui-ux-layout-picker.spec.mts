import { expect, test, type Page } from '@playwright/test'
import { mount } from './ui-ux-layout-mount.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  permissionApiRequest,
  removeMember,
} from './support/permissions-web-api.mts'

test.use({ reducedMotion: 'reduce' })

const picker = (page: Page) => page.getByRole('combobox', { name: '当前项目' })

async function capture(page: Page, scene: string) {
  const select = picker(page)
  const setTheme = async (theme: 'light' | 'dark') => {
    if (scene === 'jm') await page.emulateMedia({ colorScheme: theme })
    else await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme)
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  }
  const requests: string[] = []
  page.on('request', (request) => requests.push(new URL(request.url()).pathname))
  await select.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(select).toBeFocused()
  await page.keyboard.press('Escape')
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const theme of ['light', 'dark'] as const) {
      await setTheme(theme)
      await page.evaluate(() => document.fonts.ready)
      await select.scrollIntoViewIfNeeded()
      await expect(select).toBeFocused()
      await expect(select).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      const style = await select.evaluate((element) => {
        const css = getComputedStyle(element)
        return [css.color, css.backgroundColor, css.borderColor, css.width, css.height].join(' / ')
      })
      const surface = await page.evaluate(() => {
        const css = getComputedStyle(document.body)
        return [css.color, css.backgroundColor].join(' / ')
      })
      const name = [scene, width, theme].join('-')
      console.log(name, style, surface, await select.boundingBox())
      if (width === 390 && theme === 'dark') {
        await setTheme('light')
        expect(
          await page.evaluate(() => {
            const css = getComputedStyle(document.body)
            return [css.color, css.backgroundColor].join(' / ')
          }),
        ).not.toBe(surface)
        await setTheme('dark')
      }
      await page.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled' })
    }
  }
  expect(requests).toEqual([])
}

test('长项目名展开后跨主题与宽度保留选择和焦点', async ({ page }) => {
  await mount(page, 'switch')
  await page.getByText('完整项目名').press('Enter')
  await capture(page, 'switch')
  await expect(picker(page)).toHaveValue('p1')
  await expect(page.getByTestId('switch-count')).toHaveText('0 / 0')
})

type RevokeFixture = Pick<Awaited<ReturnType<typeof setupJm>>, 'space' | 'a' | 'b' | 'owner'>

async function seedReadOnlyTasks(api: string, { owner, space, a, b }: RevokeFixture) {
  for (const [project, script] of [
    [a, '山谷来信。'],
    [b, '暮色降临。'],
  ] as const) {
    const url = `/v1/workbench/workspaces/${space}/workbenches/jm/projects/${project.id}/jm/tasks`
    const created = await permissionApiRequest(api, url, {
      method: 'POST',
      cookie: owner.cookie,
      body: { name: script, kind: 'narration', script, budget_cny: { currency: 'CNY', amount: '1.000000' } },
    })
    expect(created.status).toBe(201)
  }
}

async function openReadOnlyTask(page: Page, script: string) {
  await expect(page.getByRole('heading', { name: '选择任务查看作品' })).toBeVisible()
  const field = page.getByTestId('narration-task-script')
  await expect(field).toHaveCount(0)
  await page.getByTestId('narration-task-item').click()
  await expect(field).toHaveValue(script)
  await expect(field).toBeDisabled()
  await expect(page.getByTestId('narration-task-save')).toBeDisabled()
}

async function assertReadOnly(page: Page, api: string, { owner, space, a, b }: RevokeFixture) {
  const viewer = await createSessionAccount(api, 'reader@example.test', '只读成员')
  await acceptInvitation(
    api,
    viewer.cookie,
    await inviteMember(api, owner.cookie, space, viewer.email, 'viewer'),
  )
  const web = new URL(page.url()).origin
  const url = (id: string) =>
    web + '/workbench/jm?workspaceId=' + space + '&projectId=' + id + '&view=work&tag=a&tag=b#scene'
  await loginBrowserAccount(page, web, viewer.email)
  const readOnlyWrites: string[] = []
  const onReadOnlyRequest = (request: import('@playwright/test').Request) => {
    if (!['GET', 'HEAD'].includes(request.method()))
      readOnlyWrites.push(request.method() + ' ' + new URL(request.url()).pathname)
  }
  page.on('request', onReadOnlyRequest)
  await page.goto(url(a.id))
  const field = page.getByTestId('narration-task-script')
  await expect(page.getByRole('heading', { name: '项目里还没有任务' })).toBeVisible()
  await expect(field).toHaveCount(0)
  await expect(page.getByRole('button', { name: '新建项目' })).toHaveCount(0)
  await seedReadOnlyTasks(api, { owner, space, a, b })
  await page.reload()
  await openReadOnlyTask(page, '山谷来信。')
  await picker(page).selectOption(b.id)
  await expect(page).toHaveURL(url(b.id))
  await openReadOnlyTask(page, '暮色降临。')
  await removeMember(api, owner.cookie, space, viewer.userId)
  await page.reload()
  await expect(picker(page)).toHaveCount(0)
  await expect(field).toHaveCount(0)
  expect(readOnlyWrites).toEqual([])
  page.off('request', onReadOnlyRequest)
}

async function setupJm(api: string) {
  const owner = await createSessionAccount(api, 'picker@example.test', '创作成员')
  const space = await createWorkspace(api, owner.email, '潮汐工作室')
  await grantEntitlement(api, owner.cookie, space, 'jm')
  const longName = '持续更新的山谷来信 · SeasideStudio2026Edition 第三幕'
  const a = await createProject(api, owner.cookie, space, 'jm', longName)
  const b = await createProject(api, owner.cookie, space, 'jm', '暮色')
  return {
    owner,
    space,
    longName,
    a,
    b,
    url: (web: string, id: string) =>
      web + '/workbench/jm?workspaceId=' + space + '&projectId=' + id + '&view=work&tag=a&tag=b#scene',
  }
}

test('JM 项目切换保留查询和锚点，取消回焦，只读与撤权不写入', async ({ page }) => {
  const services = await startWebServices()
  try {
    const { apiBase: api, webBase: web, blocked } = services
    await blockExternal(page, web, blocked)
    const { owner, space, longName, a, b, url } = await setupJm(api)
    await loginBrowserAccount(page, web, owner.email)
    await page.goto(url(web, a.id), { waitUntil: 'networkidle' })
    await expect(page.getByTestId('narration-task-script')).toBeVisible()
    const select = picker(page)
    await expect(select).toHaveAttribute('title', longName)
    const writes: string[] = []
    const onSwitchRequest = (request: import('@playwright/test').Request) => {
      if (!['GET', 'HEAD'].includes(request.method()))
        writes.push(request.method() + ' ' + new URL(request.url()).pathname)
    }
    page.on('request', onSwitchRequest)
    await capture(page, 'jm')
    expect(writes).toEqual([])
    const field = page.getByTestId('narration-task-script')
    await field.fill('山谷来信')
    await select.focus()
    page.once('dialog', (dialog) => dialog.dismiss())
    await select.selectOption(b.id)
    await expect(select).toBeFocused()
    await expect(select).toHaveValue(a.id)
    await expect(field).toHaveValue('山谷来信')
    await expect(page).toHaveURL(url(web, a.id))
    page.once('dialog', (dialog) => dialog.accept())
    await select.selectOption(b.id)
    await expect(page).toHaveURL(url(web, b.id))
    await expect(select).toHaveValue(b.id)
    expect(writes).toEqual([])
    page.off('request', onSwitchRequest)
    await assertReadOnly(page, api, { owner, space, a, b })
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
