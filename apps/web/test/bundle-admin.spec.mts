import { expect, test, type Page, type Route } from '@playwright/test'
import { ensurePlatformAdminSession } from './support/platform-admin-web.ts'
import { login } from './support/qa-ica-browser.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'

function gate() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
function postBody(route: Route) {
  const body: unknown = route.request().postDataJSON()
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('请求体结构异常')
  return body as Record<string, unknown>
}
const release = 'a'.repeat(64)
const another = 'b'.repeat(64)
const sample = {
  release,
  source: 'ic',
  version: 3,
  digest: 'c'.repeat(64),
  targetUserId: null,
  counts: { discovered: 3, shared: 1, personal: 0, held: 1, excluded: 1, failed: 0 },
  rows: [
    { key: 'template-1', status: 'shared', reason: null },
    { key: 'portrait-2', status: 'held', reason: 'unbound' },
    { key: 'cache-3', status: 'excluded', reason: 'cache' },
  ],
}
let server: WebServices
test.use({ trace: 'off', serviceWorkers: 'block' })
test.beforeAll(async () => {
  server = await startWebServices()
})
test.afterAll(async () => {
  await server?.close()
})

type Respond = (path: string, route: Route) => Promise<void>
async function open(page: Page, respond: Respond) {
  const origin = server.webBase
  const admin = await ensurePlatformAdminSession(server.apiBase)
  await login(page, origin, admin.cookie)
  await page.context().route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const prefix = '/admin/bundles/api'
    if (url.pathname.startsWith(prefix)) return respond(url.pathname.slice(prefix.length), route)
    return route.continue()
  })
  const response = await page.goto(origin + '/admin/bundles')
  expect(response?.status()).toBe(200)
  return page.getByLabel('批次摘要', { exact: true })
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function check(page: Page) {
  const input = page.getByLabel('批次摘要', { exact: true })
  await input.fill(release)
  await button(page, '预检').click()
}
test('仅预检，未绑定的个人条目暂缓，确认后只发布一次', async ({ page }, info) => {
  let writes = 0
  let valid = false
  let checked = false
  const input = await open(page, async (path, r) => {
    if (path === '') return r.fulfill({ json: { batches: writes ? [{ ...sample, status: 'active' }] : [] } })
    if (path === '/preflight') {
      checked =
        r.request().method() === 'POST' &&
        JSON.stringify(r.request().postDataJSON()) === JSON.stringify({ release })
      return r.fulfill({ json: sample })
    }
    if (path === '/publish') {
      writes++
      const body = postBody(r)
      valid =
        r.request().method() === 'POST' &&
        Object.keys(body).length === 3 &&
        body.release === release &&
        body.digest === sample.digest &&
        body.targetUserId === null
      return r.fulfill({ json: { ...sample, status: 'active', replayed: false } })
    }
    return r.abort()
  })
  await input.fill('A'.repeat(64))
  await expect(button(page, '预检')).toBeDisabled()
  await check(page)
  await expect(page.getByText('portrait-2')).toBeVisible()
  await expect(page.getByRole('heading', { name: '无限画布 · 版本 3' })).toBeVisible()
  await expect(page.getByText(/未绑定.*个人/).filter({ visible: true })).toBeVisible()
  expect(checked).toBe(true)
  await button(page, '发布').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('原件只读')
  await expect(dialog).toContainText('可见')
  await button(page, '取消').click()
  expect(writes).toBe(0)
  await page.screenshot({ path: info.outputPath('preflight.png'), fullPage: true })
  await button(page, '发布').click()
  await button(page, '确认发布').evaluate((el) => {
    if (!(el instanceof HTMLButtonElement)) throw new Error('缺少确认按钮')
    el.click()
    el.click()
  })
  await expect(page.getByRole('status')).toContainText('已发布')
  expect(valid).toBe(true)
  expect(writes).toBe(1)
  await expect(button(page, '发布')).toHaveCount(0)
})

test('失败条目可以筛选，禁止发布；编辑摘要后清空预检', async ({ page }) => {
  const failed = {
    ...sample,
    source: 'cy',
    counts: { ...sample.counts, shared: 0, failed: 1 },
    rows: [{ key: 'clip-1', status: 'failed', reason: 'missing_media' }, ...sample.rows.slice(1)],
  }
  const input = await open(page, (path, r) => r.fulfill({ json: path === '' ? { batches: [] } : failed }))
  await check(page)
  await expect(page.getByRole('main').getByRole('alert')).toContainText('无法发布')
  await expect(button(page, '发布')).toHaveCount(0)
  await page.getByLabel('审核去向').selectOption('failed')
  await expect(page.getByText('缺少媒体')).toBeVisible()
  await expect(page.getByText('portrait-2')).toHaveCount(0)
  await input.fill(another)
  await expect(page.getByRole('table')).toHaveCount(0)
})
test('过期预检迟到不能覆盖新批次，绑定账号随原摘要一起提交', async ({ page }) => {
  const started = gate()
  const resume = gate()
  const second = {
    ...sample,
    release: another,
    source: 'jm',
    targetUserId: 'account-42',
    digest: 'd'.repeat(64),
    counts: { ...sample.counts, personal: 1, held: 0 },
    rows: [sample.rows[0], { key: 'voice-1', status: 'personal', reason: null }, sample.rows[2]],
  }
  let valid = false
  const input = await open(page, async (path, r) => {
    if (path === '') return r.fulfill({ json: { batches: [{ ...second, status: 'active' }] } })
    const body = postBody(r)
    if (path === '/preflight' && body.release === release) {
      started.resolve()
      await resume.promise
      return r.fulfill({ json: sample })
    }
    if (path === '/preflight') return r.fulfill({ json: second })
    if (path === '/publish') {
      valid =
        body.release === another && body.targetUserId === second.targetUserId && body.digest === second.digest
      return r.fulfill({ json: { ...second, status: 'active', replayed: true } })
    }
    return r.abort()
  })
  await check(page)
  await started.promise
  await input.fill(another)
  await button(page, '预检').click()
  await expect(page.getByText('voice-1')).toBeVisible()
  const late = page.waitForResponse((r) => r.url().endsWith('/preflight'))
  resume.resolve()
  await (await late).finished()
  await button(page, '发布').click()
  await expect(page.getByRole('dialog')).toContainText('account-42')
  await button(page, '确认发布').click()
  await expect(page.getByRole('status')).toContainText('未重复写入')
  expect(valid).toBe(true)
})
test('平台权限拒绝时不显示批次入口和上游原文', async ({ page }) => {
  await open(page, (_path, r) => r.fulfill({ status: 403, json: { message: 'synthetic-upstream-value' } }))
  await expect(page.getByRole('main').getByRole('alert')).toContainText('平台管理员')
  await expect(page.getByLabel('批次摘要')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('synthetic-upstream-value')
})
test('发布冲突后不得沿用上次预检，禁止重复写入', async ({ page }) => {
  let attempts = 0
  await open(page, (path, r) => {
    if (path === '') return r.fulfill({ json: { batches: [] } })
    if (path === '/preflight') return r.fulfill({ json: sample })
    attempts++
    return r.fulfill({ status: 409, json: { message: 'synthetic-upstream-value' } })
  })
  await check(page)
  await button(page, '发布').click()
  await button(page, '确认发布').click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('重新预检')
  await button(page, '刷新记录').click()
  await expect(page.getByText('暂无发布记录')).toBeVisible()
  await expect(button(page, '发布')).toHaveCount(0)
  expect(attempts).toBe(1)
})
test('只在生效批次详情二次确认撤回，已撤回记录可查不可再撤', async ({ page }, info) => {
  let removed = 0
  let valid = false
  await open(page, (path, r) => {
    const record = { ...sample, source: 'tutorial', status: removed ? 'withdrawn' : 'active' }
    const { version, source, counts, status } = record
    if (path === '') return r.fulfill({ json: { batches: [{ release, version, source, counts, status }] } })
    if (path === '/' + release) return r.fulfill({ json: record })
    if (path === '/' + release + '/withdraw') {
      removed++
      valid = r.request().method() === 'POST' && r.request().postData() === '{}'
      return r.fulfill({ status: 204 })
    }
    return r.abort()
  })
  await button(page, '查看详情').click()
  await expect(page.getByRole('heading', { name: '教程跟练包 · 版本 3', exact: true })).toBeVisible()
  await expect(button(page, '发布')).toHaveCount(0)
  await button(page, '撤回').click()
  await expect(page.getByRole('dialog')).toContainText('停止新取用')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(removed).toBe(0)
  await button(page, '撤回').click()
  await page.screenshot({ path: info.outputPath('withdraw.png') })
  await button(page, '确认撤回').evaluate((el) => {
    if (!(el instanceof HTMLButtonElement)) throw new Error('缺少确认按钮')
    el.click()
    el.click()
  })
  await expect(page.getByRole('status')).toHaveText('已撤回')
  await button(page, '查看详情').click()
  await expect(page.getByRole('table')).toBeVisible()
  await expect(button(page, '撤回')).toHaveCount(0)
  expect(valid).toBe(true)
  expect(removed).toBe(1)
})
test('预检返回其他批次时拒绝展示和发布', async ({ page }) => {
  await open(page, (path, r) =>
    r.fulfill({ json: path === '' ? { batches: [] } : { ...sample, release: another } }),
  )
  await check(page)
  await expect(page.getByRole('main').getByRole('alert')).toContainText('无法核对')
  await expect(page.getByRole('table')).toHaveCount(0)
  await expect(button(page, '发布')).toHaveCount(0)
})

test('撤回后记录仍生效时不报告成功，必须先核对', async ({ page }) => {
  const active = { ...sample, status: 'active' }
  let attempts = 0
  await open(page, (path, r) => {
    if (path === '') return r.fulfill({ json: { batches: [active] } })
    if (path === '/' + release) return r.fulfill({ json: active })
    attempts++
    return r.fulfill({ status: 204 })
  })
  await button(page, '查看详情').click()
  await button(page, '撤回').click()
  await button(page, '确认撤回').click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('结果未确认')
  await expect(button(page, '撤回')).toHaveCount(0)
  expect(attempts).toBe(1)
})
test('发布失联后不自动重试，刷新记录恢复核对', async ({ page }) => {
  let attempts = 0
  await open(page, (path, r) => {
    if (path === '')
      return r.fulfill({ json: { batches: attempts ? [{ ...sample, status: 'active' }] : [] } })
    if (path === '/preflight') return r.fulfill({ json: sample })
    attempts++
    return r.abort('connectionreset')
  })
  await check(page)
  await button(page, '发布').click()
  await button(page, '确认发布').click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('结果未确认')
  await expect(button(page, '发布')).toHaveCount(0)
  await button(page, '刷新记录').click()
  await expect(page.getByRole('heading', { name: /版本 3 · 已发布/ })).toBeVisible()
  expect(attempts).toBe(1)
})
test('分页与筛选不改变批次失败总数，汇总失败时不能发布', async ({ page }) => {
  const rows = Array.from({ length: 31 }, (_, i) => ({
    key: 'entry-' + i,
    status: i === 30 ? 'held' : 'shared',
    reason: null,
  }))
  const batch = {
    ...sample,
    rows,
    counts: { discovered: 31, shared: 30, personal: 0, held: 1, excluded: 0, failed: 1 },
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, (path, r) => r.fulfill({ json: path === '' ? { batches: [] } : batch }))
  await check(page)
  await button(page, '下一页').click()
  await expect(page.getByText('entry-30', { exact: true })).toBeVisible()
  await page.getByLabel('审核去向').selectOption('shared')
  await expect(page.getByText('entry-0', { exact: true })).toBeVisible()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('无法发布')
  await expect(button(page, '发布')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('未登录访问专页跳转登录，不能读取批次', async ({ page }) => {
  const origin = server.webBase
  let calls = 0
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname.startsWith('/admin/bundles/api')) {
      calls++
      return route.abort()
    }
    return route.continue()
  })
  await page.goto(origin + '/admin/bundles')
  await expect(page).toHaveURL(origin + '/login')
  expect(calls).toBe(0)
})

test('打开详情时授权已撤销，隐藏旧列表且不允许撤回', async ({ page }) => {
  const record = { ...sample, status: 'active' }
  await open(page, (path, r) =>
    path === '' ? r.fulfill({ json: { batches: [record] } }) : r.fulfill({ status: 403, json: {} }),
  )
  await button(page, '查看详情').click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('平台管理员')
  await expect(button(page, '撤回')).toHaveCount(0)
  await expect(page.getByText(release)).toHaveCount(0)
  await expect(page.getByLabel('批次摘要')).toHaveCount(0)
})

test('资料发布沿用工作台导航与主题，切换宽度不重发，键盘取消后回焦', async ({ page }, info) => {
  const calls: string[] = []
  const active = { ...sample, status: 'active' }
  await open(page, (path, r) => {
    calls.push(path)
    if (path === '')
      return r.fulfill({
        json: { batches: [active, { ...sample, release: another, version: 2, status: 'withdrawn' }] },
      })
    if (path === '/' + release) return r.fulfill({ json: active })
    if (path === '/preflight')
      return r.fulfill({
        json: { ...sample, rows: [{ ...sample.rows[0], key: 'clip-' + another }, ...sample.rows.slice(1)] },
      })
    return r.abort()
  })
  await check(page)
  await expect(button(page, '发布')).toBeVisible()
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(page.getByRole('columnheader', { name: '原因' })).toBeInViewport({ ratio: 1 })
      await expect(button(page, '退出登录')).toBeVisible()
      await page.screenshot({ path: info.outputPath(width + '-' + colorScheme + '.png'), fullPage: true })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  }
  await expect(page.getByRole('link', { name: '返回平台管理' })).toHaveAttribute('href', '/admin/roles')
  await expect(page.getByRole('heading', { name: '无限画布 · 版本 3', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(button(page, '发布')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(button(page, '取消')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button(page, '发布')).toBeFocused()
  await button(page, '查看详情').first().press('Enter')
  await expect(button(page, '撤回')).toBeInViewport()
  expect(calls).toEqual(['', '/preflight', '/' + release])
})

test('读取失败可用键盘刷新，核对中禁止重复请求，历史版本只读', async ({ page }, info) => {
  let reads = 0
  const ready = gate()
  const resume = gate()
  const record = { ...sample, status: 'superseded' }
  await open(page, async (path, r) => {
    reads++
    if (reads === 1) return r.fulfill({ status: 503, json: {} })
    if (path === '/' + release) return r.fulfill({ json: record })
    ready.resolve()
    await resume.promise
    return r.fulfill({ json: { batches: [record] } })
  })
  await expect(page.getByRole('main').getByRole('alert')).toContainText('重试')
  await page.screenshot({ path: info.outputPath('retry.png') })
  const refresh = button(page, '刷新记录')
  await refresh.press('Enter')
  await ready.promise
  try {
    await expect(refresh).toBeDisabled()
    await expect(page.getByRole('status')).toContainText('正在核对')
    await page.keyboard.press('Enter')
  } finally {
    resume.resolve()
  }
  await button(page, '查看详情').press('Enter')
  await expect(page.getByRole('table')).toBeVisible()
  await expect(button(page, '撤回')).toHaveCount(0)
  await expect(button(page, '发布')).toHaveCount(0)
  expect(reads).toBe(3)
})
