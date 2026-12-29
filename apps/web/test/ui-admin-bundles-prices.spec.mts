import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startModelWebServices } from './support/sh-004-models-web-services.mts'

async function addSession(page: Page, origin: string, cookie: string) {
  const split = cookie.indexOf('=')
  await page
    .context()
    .addCookies([{ url: origin, name: cookie.slice(0, split), value: cookie.slice(split + 1) }])
}

function pricePosts(requests: readonly { path: string; method: string }[]) {
  return requests.filter(
    (request) => request.path.startsWith('/v1/models/cost/prices') && request.method === 'POST',
  ).length
}

async function createEstimate(page: Page, version: string) {
  await page.getByLabel('单价（元）').fill('0.18')
  await page.getByLabel('价格版本').fill(version)
  await page.getByRole('button', { name: '发布估价' }).click()
  await expect(page.getByRole('row').filter({ hasText: version })).toBeVisible()
}

async function holdPricePost(page: Page, origin: string) {
  let release = () => {}
  let markStarted = () => {}
  const started = new Promise<void>((resolve) => {
    markStarted = resolve
  })
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  let count = 0
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'POST' && url.origin === origin && url.pathname === '/admin/prices') {
      count++
      markStarted()
      await released
      return route.continue()
    }
    return route.fallback()
  })
  return { started, release: () => release(), count: () => count }
}

test('视频估价提交期间锁定版本操作，重复提交只写一次且成功后焦点回到版本列表', async ({ page }) => {
  const services = await startModelWebServices()
  let releaseAction = () => {}
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await addSession(page, services.webBase, services.adminCookie)
    await page.setViewportSize({ width: 390, height: 960 })
    await page.goto(services.webBase + '/admin/prices?profileKey=video-main')
    await createEstimate(page, 'estimate-coast')
    const postsBefore = pricePosts(services.simulator.requests)

    const hold = await holdPricePost(page, services.webBase)
    releaseAction = hold.release

    const row = page.getByRole('row').filter({ hasText: 'estimate-coast' })
    const edit = row.getByRole('button', { name: '更新' })
    const stop = row.getByRole('button', { name: '停用', exact: true })
    const jump = page.getByRole('button', { name: '前往估价表单' })
    await edit.click()
    await expect(page.getByRole('heading', { name: /更新估价/ })).toBeVisible()
    await page.getByLabel('价格版本').fill('race-lock')
    await page.getByLabel('单价（元）').fill('0.23')

    const form = page.locator('form').filter({ has: page.getByLabel('价格版本') })
    const submit = form.getByRole('button', { name: /发布估价|提交中…/ })
    await submit.click()
    await hold.started
    await expect(submit).toBeDisabled()
    await expect(page.getByRole('button', { name: '取消' })).toBeDisabled()
    await expect(edit).toBeDisabled()
    await expect(stop).toBeDisabled()
    await expect(jump).toBeDisabled()

    await form.evaluate((node) => {
      if (!(node instanceof HTMLFormElement)) throw new Error('缺少估价表单')
      node.requestSubmit()
      node.requestSubmit()
    })
    await page.waitForTimeout(100)
    expect(hold.count()).toBe(1)
    expect(pricePosts(services.simulator.requests)).toBe(postsBefore)

    releaseAction()
    await expect(page.getByRole('table')).toContainText('race-lock')
    await expect(page.getByRole('heading', { name: /价格版本/ })).toBeFocused()
    await expect(form.getByRole('status')).toContainText('已保存价格版本 race-lock')
    expect(hold.count()).toBe(1)
    expect(pricePosts(services.simulator.requests)).toBe(postsBefore + 1)
    expect(blocked).toEqual([])
  } finally {
    releaseAction()
    await services.close()
  }
})

test('视频估价提交时撤权，隐藏旧数据与写入口并离开管理页', async ({ page }) => {
  const services = await startModelWebServices()
  let releaseNavigation = () => {}
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await addSession(page, services.webBase, services.adminCookie)
    await page.goto(services.webBase + '/admin/prices?profileKey=video-main')
    await expect(page.getByRole('table')).toBeVisible()
    await page.getByLabel('单价（元）').fill('0.18')
    await page.getByLabel('价格版本').fill('revoked-save')

    let navigationStarted = () => {}
    const navigationStart = new Promise<void>((resolve) => {
      navigationStarted = resolve
    })
    const navigationReleased = new Promise<void>((resolve) => {
      releaseNavigation = resolve
    })
    await page.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (request.method() === 'GET' && url.origin === services.webBase && url.pathname === '/workbench') {
        navigationStarted()
        await navigationReleased
        return route.continue()
      }
      return route.fallback()
    })

    await page.context().clearCookies()
    await addSession(page, services.webBase, services.memberCookie)
    await page.getByRole('button', { name: '发布估价' }).click()

    await expect(page.getByText('请重新登录并确认平台管理权限。', { exact: true })).toBeVisible()
    await expect(page.getByRole('table')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '发布估价' })).toHaveCount(0)
    await navigationStart
    releaseNavigation()
    await expect(page).toHaveURL(services.webBase + '/workbench')
    expect(pricePosts(services.simulator.requests)).toBe(0)
    expect(blocked).toEqual([])
  } finally {
    releaseNavigation()
    await services.close()
  }
})

test('普通成员直达视频估价跳转工作台且不读取价格', async ({ page }) => {
  const services = await startModelWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await addSession(page, services.webBase, services.memberCookie)
    await page.goto(services.webBase + '/admin/prices?profileKey=video-main')
    await expect(page).toHaveURL(services.webBase + '/workbench')
    expect(services.simulator.requests.filter((r) => r.path.startsWith('/v1/models/cost/prices'))).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('停用估价必须确认新版本，取消不写入且原估算保持启用', async ({ page }) => {
  const services = await startModelWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await addSession(page, services.webBase, services.adminCookie)
    await page.goto(services.webBase + '/admin/prices?profileKey=video-main')
    await createEstimate(page, 'estimate-coast')
    const posts = pricePosts(services.simulator.requests)

    const row = page.getByRole('row').filter({ hasText: 'estimate-coast' })
    await row.getByRole('button', { name: '停用', exact: true }).click()
    await expect(page.getByRole('heading', { name: /停用估价/ })).toBeVisible()
    await expect(page.getByLabel('单价（元）')).not.toBeEditable()
    await page.getByLabel('价格版本').fill('estimate-off')
    await page.getByRole('button', { name: '取消' }).click()
    await expect(page.getByRole('row').filter({ hasText: 'estimate-off' })).toHaveCount(0)
    expect(pricePosts(services.simulator.requests)).toBe(posts)

    await row.getByRole('button', { name: '停用', exact: true }).click()
    await page.getByLabel('价格版本').fill('estimate-off')
    await page.getByRole('button', { name: '确认停用' }).click()
    const stopped = page.getByRole('row').filter({ hasText: 'estimate-off' })
    await expect(stopped).toContainText('已停用')
    await expect(page.getByRole('row').filter({ hasText: 'estimate-coast' })).toContainText('已启用')
    expect(pricePosts(services.simulator.requests)).toBe(posts + 1)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('估价冲突与上游失败保留草稿，失败不自动重试且可再次确认', async ({ page }) => {
  const services = await startModelWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await addSession(page, services.webBase, services.adminCookie)
    await page.goto(services.webBase + '/admin/prices?profileKey=video-main')

    await page.getByLabel('单价（元）').fill('0.18')
    await page.getByLabel('每份单位数').fill('2')
    await page.getByLabel('价格版本').fill('provider-1')
    await page.getByRole('button', { name: '发布估价' }).click()
    await expect(page.locator('form').getByRole('alert')).toContainText('冲突')
    await expect(page.getByLabel('每份单位数')).toHaveValue('2')
    await expect(page.getByLabel('单价（元）')).toHaveValue('0.18')
    await expect(page.getByLabel('价格版本')).toHaveValue('provider-1')
    await expect(page.getByRole('row').filter({ hasText: 'provider-1' })).toHaveCount(1)

    services.simulator.failNext(503, 'SYNTHETIC_PRICE_FAILURE')
    await page.getByLabel('价格版本').fill('retry-after-failure')
    const beforeFailure = pricePosts(services.simulator.requests)
    await page.getByRole('button', { name: '发布估价' }).click()
    await expect(page.locator('form').getByRole('alert')).toContainText('未能确认保存结果')
    await expect(page.getByLabel('价格版本')).toHaveValue('retry-after-failure')
    await expect(page.getByRole('row').filter({ hasText: 'retry-after-failure' })).toHaveCount(0)
    expect(pricePosts(services.simulator.requests)).toBe(beforeFailure + 1)

    await page.getByRole('button', { name: '发布估价' }).click()
    await expect(page.getByRole('row').filter({ hasText: 'retry-after-failure' })).toBeVisible()
    await expect(page.locator('form').getByRole('status')).toContainText('已保存价格版本 retry-after-failure')
    expect(pricePosts(services.simulator.requests)).toBe(beforeFailure + 2)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('长价格版本在三宽双主题下不造成页面或版本区块横滚', async ({ page }, info) => {
  const services = await startModelWebServices()
  const version = 'long-' + 'a'.repeat(123)
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await addSession(page, services.webBase, services.adminCookie)
    await page.setViewportSize({ width: 390, height: 960 })
    await page.goto(services.webBase + '/admin/prices?profileKey=video-main')
    await createEstimate(page, version)
    const row = page.getByRole('row').filter({ hasText: version })
    const table = page.getByRole('table')

    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 960 })
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        await expect(row).toBeVisible()
        await expect(row.getByRole('button', { name: '更新' })).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        expect(await table.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
        await page.screenshot({
          path: info.outputPath(`long-${width}-${colorScheme}.png`),
          fullPage: true,
        })
      }
    }
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})
