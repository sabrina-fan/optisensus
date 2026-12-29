import { expect, type Page } from '@playwright/test'
import { test, list, projects } from './support/project-page-site.mts'

const pages = [
  'animation',
  'books',
  'edit-approvals',
  'editor',
  'frame-jobs',
  'history',
  'image-workflows',
  'library',
  'manuscript',
  'narration',
  'popost',
  'preview',
  'reference-proposals',
  'revisions',
  'script-pairing',
  'script-video',
  'video',
]
const params: Record<string, string> = {
  preview: '&assetId=asset&versionId=v2#preview',
  'frame-jobs': '&jobId=task-1&version=v2&studio=1#frame-history',
  revisions: '&editId=edit%3A9&studio=1',
  'edit-approvals': '&editId=edit%3A9&studio=1',
  library: '&bookId=1234567890abcdef',
  popost: '&from=hypit&handoff=demo',
  video: '#video-results',
}
function projectUrl(origin: string, tool: string) {
  const bench = ['script-video', 'image-workflows', 'popost', 'hypit'].includes(tool)
    ? 'ic'
    : tool === 'narration'
      ? 'jm'
      : 'cy'
  const url =
    origin + '/workbench/' + bench + '/projects/film/' + tool + '?workspaceId=space' + (params[tool] ?? '')
  return { url, bench }
}
async function login(page: Page, url: string, value: string) {
  await page.context().addCookies([{ url, name: 'better-auth.session_token', value }])
}
async function capture(page: Page, name: string) {
  const folder = process.env.PROJECT_EVIDENCE === 'before' ? 'before' : 'after'
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await page.screenshot({
        path:
          '../../.cache/ux-matrix-1229/impeccable/p1-' +
          folder +
          '/' +
          name +
          '-' +
          width +
          '-' +
          colorScheme +
          '.png',
        animations: 'disabled',
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  }
}
test('项目授权服务异常时保留原址重试，改片故障不显示无权', async ({ page, site }) => {
  for (const tool of pages) {
    const { url, bench } = projectUrl(site.url, tool)
    await login(page, site.url, bench === 'cy' ? 'down' : 'list-down')
    await page.goto(url)
    if (['revisions', 'frame-jobs', 'narration', 'script-video'].includes(tool)) await capture(page, tool)
    expect.soft(await page.getByRole('main').getByRole('alert').count(), tool).toBe(1)
    expect.soft(await page.getByTestId('project-retry').count(), tool).toBe(1)
    await expect(page.getByTestId('back-to-overview')).toHaveAttribute('href', '/workbench')
  }
})
test('Hypit 保留专有 404 与安全返回，不区分无权和服务异常', async ({ page, site }) => {
  const { url } = projectUrl(site.url, 'hypit')
  for (const session of ['revoked', 'down', 'list-down']) {
    await login(page, site.url, session)
    const response = await page.goto(url)
    expect(response?.status()).toBe(404)
    if (session === 'revoked') await capture(page, 'hypit')
    expect.soft(await page.getByRole('heading', { name: '无法打开视频复刻项目' }).count()).toBe(1)
    expect
      .soft(
        await page
          .getByTestId('back-to-overview')
          .getAttribute('href', { timeout: 600 })
          .catch(() => null),
      )
      .toBe('/workbench')
    await expect(page.getByTestId('hypit-project-name')).toHaveCount(0)
  }
})
test('403 只返回总览，临时失败需重新授权，撤权后不恢复项目', async ({ page, site }) => {
  await login(page, site.url, 'revoked')
  for (const tool of pages) {
    await page.goto(projectUrl(site.url, tool).url)
    await expect(page.getByTestId('project-retry')).toHaveCount(0)
    await expect(page.getByTestId('back-to-overview')).toHaveAttribute('href', '/workbench')
    await expect(page.locator('[data-project-id]')).toHaveCount(0)
  }
  await login(page, site.url, 'list-down')
  await page.goto(projectUrl(site.url, 'revisions').url)
  site.revoke()
  site.requests.length = 0
  await page.getByTestId('project-retry').press('Enter')
  await expect(page.getByTestId('revisions-denied')).toBeVisible()
  expect(site.requests).toEqual([list])
})
test('键盘原址重试保留项目、查询参数和锚点，单次取列表及详情', async ({ page, site }) => {
  for (const tool of pages) {
    const { bench, url } = projectUrl(site.url, tool)
    await login(page, site.url, 'list-down')
    await page.goto(url)
    const retry = page.getByTestId('project-retry')
    await retry.focus()
    await expect(retry).toBeFocused()
    await login(page, site.url, bench)
    site.requests.length = 0
    const loaded = page.waitForEvent('domcontentloaded', { timeout: 10000 })
    await retry.press('Enter')
    await loaded
    await expect(page).toHaveURL(url)
    await expect(page.locator('[data-project-id="film"][data-workspace-id="space"]')).toHaveAttribute(
      'data-can-write',
      'false',
    )
    expect(site.requests, tool).toEqual([list, projects.replace('/cy/', '/' + bench + '/')])
  }
})
test('重试时重新检查登录和改密要求', async ({ page, site }) => {
  for (const [session, path] of [
    ['expired', '/login'],
    ['reset', '/change-password'],
  ] as const) {
    await login(page, site.url, 'down')
    await page.goto(projectUrl(site.url, 'animation').url)
    await login(page, site.url, session)
    const redirect = page.waitForResponse(
      (response) => response.request().isNavigationRequest() && response.status() === 307,
      { timeout: 5000 },
    )
    await page.getByTestId('project-retry').click()
    expect((await redirect).headers().location).toBe(path)
    await expect(page.locator('[data-project-id]')).toHaveCount(0)
  }
})
test('连续按键只重试一次，仍然失败可继续或返回', async ({ page, site }) => {
  await login(page, site.url, 'down')
  const { url } = projectUrl(site.url, 'revisions')
  await page.goto(url)
  const retry = page.getByTestId('project-retry')
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(url, async (route) => {
    await gate
    await route.continue()
  })
  site.requests.length = 0
  let markDisabled!: () => void
  const disabled = new Promise<void>((resolve) => {
    markDisabled = resolve
  })
  await page.exposeFunction('markDisabled', markDisabled)
  await retry.evaluate((button) => {
    const observer = new MutationObserver(() => {
      if (button.matches(':disabled')) {
        observer.disconnect()
        void (window as Window & { markDisabled?: () => Promise<void> }).markDisabled?.()
      }
    })
    observer.observe(button, { attributes: true, attributeFilter: ['disabled'] })
  })
  const pending = page.waitForRequest(url, { timeout: 5000 })
  const loaded = page.waitForEvent('domcontentloaded', { timeout: 10000 })
  try {
    await retry.focus()
    await page.keyboard.press('Enter')
    await pending
    await page.keyboard.press('Enter')
  } finally {
    release()
  }
  await loaded
  await disabled
  await expect(retry).toBeEnabled()
  expect(site.requests).toEqual([list, projects])
  await page.getByTestId('back-to-overview').press('Enter')
  await expect(page).toHaveURL(site.url + '/workbench')
})
