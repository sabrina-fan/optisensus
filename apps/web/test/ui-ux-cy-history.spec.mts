import { test, expect, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startEditApprovalWebServices,
  type EditApprovalWebServices,
} from './support/cy-006-edit-approval-web-services.mts'

async function approve(page: Page, s: EditApprovalWebServices) {
  const url =
    s.apiBase +
    '/v1/workbench/workspaces/' +
    s.workspaceId +
    '/workbenches/cy/projects/' +
    s.projectId +
    '/edits'
  const post = async (path: string, data: object) => {
    const res = await page.request.post(url + path, {
      headers: { cookie: s.cookie },
      data,
      maxRedirects: 0,
      timeout: 60000,
    })
    expect(res.ok(), await res.text()).toBe(true)
    return ((await res.json()) as { edit: { editId: string; stage: string } }).edit
  }
  const edit = await post('', { animationSnapshotId: s.snapshotId, proposalId: s.proposalId })
  const path = '/' + edit.editId + '/approvals'
  expect((await post(path, { stage: 'screenshots', version: 1, slot: 'C' })).stage).toBe('sample')
  expect((await post(path, { stage: 'sample', version: 2 })).stage).toBe('final')
}

async function capture(page: Page, name: string) {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.screenshot({
        path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
        fullPage: name !== 'dialog',
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    }
  }
}

async function tabs(page: Page) {
  const active = page.getByTestId('history-filter-active')
  const deleted = page.getByTestId('history-filter-deleted')
  await page.getByTestId('history-select-entry').click()
  await expect(page.getByTestId('history-detail-reference-count')).toBeVisible()
  const search = page.getByTestId('history-search-input')
  await search.fill('还未提交')
  await active.press('ArrowRight')
  await expect(deleted).toBeFocused()
  await expect(deleted).toHaveAttribute('aria-selected', 'true')
  await expect(active).toHaveAttribute('tabindex', '-1')
  await expect(search).toHaveValue('')
  await expect(page.getByTestId('history-detail-empty')).toBeVisible()
  await expect(page.getByTestId('history-empty')).toContainText('回收区')
  await deleted.press('Home')
  await expect(active).toBeFocused()
  await active.press('End')
  await expect(deleted).toBeFocused()
  await deleted.press('ArrowLeft')
  await expect(active).toBeFocused()
  await expect(page.getByTestId('history-entry')).toHaveCount(1)
  await search.fill('查无此片')
  await search.press('Enter')
  await expect(page.getByTestId('history-empty')).toBeVisible()
  await expect(search).toBeFocused()
  await page.getByTestId('history-search-reset').click()
  await expect(page.getByTestId('history-entry')).toHaveCount(1)
}
async function recycle(page: Page) {
  const remove = page.getByTestId('history-delete-button')
  const confirm = page.getByTestId('history-delete-confirm')
  await remove.click()
  await capture(page, 'dialog')
  await expect(page.getByTestId('history-delete-cancel')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('history-delete-dialog')).toHaveCount(0)
  await expect(remove).toBeFocused()
  await remove.click()
  await confirm.click()
  await expect(page.getByTestId('history-notice')).toContainText('已移入回收区')
  await expect(page.getByRole('tabpanel')).toBeFocused()
  await page.getByTestId('history-filter-deleted').click()
  await page.getByTestId('history-restore-button').click()
  await expect(page.getByTestId('history-notice')).toContainText('已从回收区恢复')
  await expect(page.getByRole('tabpanel')).toBeFocused()
  await page.getByTestId('history-filter-active').click()
  await page.getByTestId('history-create-download').click()
  await expect(page.getByTestId('history-download-link')).toBeVisible()
}

async function openHistory(page: Page, s: EditApprovalWebServices) {
  await page.goto(s.webBase + '/login')
  await page.getByTestId('login-email').fill(s.email)
  await page.getByTestId('login-password').fill(s.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(
    s.webBase + '/workbench/cy/projects/' + s.projectId + '/history?workspaceId=' + s.workspaceId,
  )
}

test('CY-008 · 版本筛选、回收确认与恢复下载保持焦点和版本一致', async ({ page }) => {
  const s = await startEditApprovalWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked, [new URL(s.platform.url).origin, new URL(s.apiBase).origin])
    await openHistory(page, s)
    await expect(page.getByTestId('history-empty')).toBeVisible()
    await page.getByText('离线草稿与恢复', { exact: true }).click()
    await capture(page, 'empty')
    await approve(page, s)
    await page.reload()
    await expect(page.getByTestId('history-entry')).toHaveCount(1)
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST') writes.push(new URL(r.url()).pathname.split('/').at(-1)!)
    })
    await capture(page, 'active')
    await inspectSource(page)
    await inspectVersion(page)
    await tabs(page)
    await recycle(page)
    expect(writes).toEqual(['recycle', 'restore', 'access'])
    await inspectPreview(page)
    expect(writes).toEqual(['recycle', 'restore', 'access', 'access'])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function inspectPreview(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  const trigger = page.getByTestId('history-create-preview')
  await trigger.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await trigger.press('Enter')
  const video = page.getByTestId('history-preview-video')
  const url = page.getByTestId('history-access-url')
  await expect(video).toBeVisible()
  await expect(video).toBeInViewport({ ratio: 1, timeout: 2000 })
  await expect(url).toBeHidden()
  const disclosure = page.getByText('链接详情', { exact: true })
  await disclosure.press('Enter')
  await expect(url).toHaveText((await video.getAttribute('src'))!)
  await expect(page.getByTestId('history-access-expiry')).toHaveAttribute('data-expires-at', /T/u)
  await disclosure.press('Space')
  await expect(url).toBeHidden()
  await expect(disclosure).toBeFocused()
}

async function inspectSource(page: Page) {
  const entry = page.getByTestId('history-entry')
  const summary = entry.locator('summary').filter({ hasText: '来源与摘要' })
  const digest = entry.getByTestId('history-source-digest')
  const requests: string[] = []
  const track = (request: import('@playwright/test').Request) => {
    if (request.url().includes('/history')) requests.push(request.url())
  }
  page.on('request', track)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(digest).toHaveCount(0)
  await summary.press('Enter')
  await expect(digest).toHaveText(/^[0-9a-f]{64}$/iu)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await entry.getByRole('button', { name: '复制原片摘要' }).press('Enter')
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(await digest.textContent())
  await summary.press('Space')
  await expect(summary).toBeFocused()
  await expect(digest).toHaveCount(0)
  page.off('request', track)
  expect(requests).toEqual([])
}

async function inspectVersion(page: Page) {
  const title = page.getByTestId('history-select-entry')
  const toggle = page.getByRole('button', { name: '版本详情与引用', exact: true })
  const detail = page.getByTestId('history-detail-panel')
  const search = page.getByTestId('history-search-input')
  const url = page.url()
  const calls: string[] = []
  const track = (request: import('@playwright/test').Request) => {
    const path = new URL(request.url()).pathname
    if (path.includes('/history')) calls.push(request.method() + ' ' + path)
  }
  page.on('request', track)
  await page.setViewportSize({ width: 390, height: 844 })
  await search.fill('未提交的筛选')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(detail).toBeHidden()
  await title.press('Enter')
  await expect(page.getByTestId('history-detail-reference-count')).toBeVisible()
  await expect(toggle).toBeFocused()
  await expect(detail).toBeInViewport()
  await toggle.press('Escape')
  await expect(title).toBeFocused()
  await expect(title).toHaveAttribute('data-selected', 'true')
  await page.setViewportSize({ width: 820, height: 960 })
  await expect(detail).toBeHidden()
  await toggle.press('Space')
  await expect(detail).toBeVisible()
  await toggle.press('Escape')
  await expect(title).toBeFocused()
  await expect(detail).toBeHidden()
  await page.setViewportSize({ width: 1440, height: 960 })
  await expect(toggle).toBeHidden()
  await expect(detail).toBeVisible()
  await expect(title).toBeFocused()
  await expect(search).toHaveValue('未提交的筛选')
  await expect(page).toHaveURL(url)
  page.off('request', track)
  expect(calls).toEqual([expect.stringMatching(/^GET .*\/history\/[^/]+$/u)])
  await page.setViewportSize({ width: 390, height: 844 })
}

async function inspectPendingDetail(
  page: Page,
  url: string,
  outcome: 'close' | 'error' | 'empty' | 'active',
) {
  const title = page.getByTestId('history-select-entry')
  const toggle = page.getByRole('button', { name: '版本详情与引用', exact: true })
  const panel = page.getByTestId('history-detail-panel')
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    url,
    async (route) => {
      await gate
      if (outcome === 'error') {
        await route.fulfill({ status: 503, json: { code: 'HISTORY_OFFLINE', message: '历史服务暂不可用' } })
      } else await route.continue()
    },
    { times: 1 },
  )
  try {
    await title.press('Enter')
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('history-detail-loading')).toBeVisible()
    await expect(panel).toBeFocused()
    if (outcome === 'close') {
      await page.keyboard.press('Escape')
      await expect(title).toBeFocused()
      await expect(panel).toBeHidden()
    }
  } finally {
    release()
  }
  if (outcome === 'error') {
    await expect(page.getByTestId('history-error')).toContainText('HISTORY_OFFLINE')
  } else {
    await expect(page.getByTestId('history-detail-reference-count')).toHaveText(
      outcome === 'active' ? '1' : '0',
    )
  }
  if (outcome === 'close') {
    await expect(title).toBeFocused()
    await expect(panel).toBeHidden()
    return
  }
  if (outcome === 'active') await expect(page.getByRole('button', { name: '释放引用' })).toBeFocused()
  else await expect(panel).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(title).toBeFocused()
  await expect(panel).toBeHidden()
}

test('CY-008 · 详情请求未返回时 Tab 进入面板，Escape 回到版本且迟到响应不抢焦点', async ({ page }) => {
  const s = await startEditApprovalWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked, [new URL(s.platform.url).origin, new URL(s.apiBase).origin])
    await approve(page, s)
    await page.setViewportSize({ width: 390, height: 844 })
    await openHistory(page, s)
    const entry = page.getByTestId('history-entry')
    const id = await entry.getAttribute('data-history-id')
    const path =
      '/workbench/workspaces/' + s.workspaceId + '/workbenches/cy/projects/' + s.projectId + '/history/' + id
    const url = s.webBase + '/api' + path
    const calls: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/history') || r.method() !== 'GET') calls.push(r.method() + ' ' + r.url())
    })
    for (const result of ['close', 'empty', 'error'] as const) await inspectPendingDetail(page, url, result)
    const response = await page.request.post(s.apiBase + '/v1' + path + '/references', {
      headers: { cookie: s.cookie },
      data: { holderId: 'history-ref-holder' },
      maxRedirects: 0,
    })
    expect(response.status()).toBe(201)
    await inspectPendingDetail(page, url, 'active')
    const toggle = page.getByRole('button', { name: '版本详情与引用', exact: true })
    await toggle.press('Space')
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: '释放引用' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('history-select-entry')).toBeFocused()
    expect(calls).toEqual(Array(4).fill('GET ' + url))
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
