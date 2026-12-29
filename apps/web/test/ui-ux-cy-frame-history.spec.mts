import { expect, test, type Page } from '@playwright/test'
import { frameJobsPageUrl, openAfterHistory, watchFrameJobs } from './support/frame-jobs-web-fixtures.mts'
import { startFrameWebServices } from './support/frame-jobs-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  removeMember,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  startEditApprovalWebServices,
  type EditApprovalWebServices,
} from './support/cy-006-edit-approval-web-services.mts'

async function inspect(page: Page, name: string, edges: number[] = []) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [390, ...edges, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await page.evaluate(() => window.scrollTo(0, 0))
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await page.screenshot({
        path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
        fullPage: true,
        animations: 'disabled',
      })
    }
  }
}

type ReadOnlyList = {
  name: 'frame-jobs' | 'history'
  url: string
  loading: () => Promise<void>
  error: string
  empty: string
  root: string
  retry: () => Promise<unknown>
}

async function failThenRecover(page: Page, webBase: string, target: ReadOnlyList) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    (url) =>
      url.origin === webBase && url.pathname.startsWith('/api/') && url.pathname.endsWith('/' + target.name),
    async (route) => {
      await gate
      await route.fulfill({ status: 503, json: {} })
    },
    { times: 1 },
  )
  try {
    await page.goto(target.url)
    await target.loading()
    await inspect(page, target.name + '-loading')
  } finally {
    release()
  }
  await expect(page.getByTestId(target.error)).toBeVisible()
  await inspect(page, target.name + '-error')
  await target.retry()
  await expect(page.getByTestId(target.empty)).toBeVisible()
  await expect(page.getByTestId(target.error)).toBeHidden()
  await expect(page.getByTestId(target.root)).toHaveAttribute('data-can-write', 'false')
  await inspect(
    page,
    target.name,
    target.name === 'frame-jobs' ? [600, 601, 720, 721] : [600, 601, 960, 961, 1023, 1024],
  )
}

function watchListRequests(page: Page): string[] {
  const requests: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/') && /\/(frame-jobs|history)(\/|$)/u.test(path))
      requests.push(request.method() + ' ' + path.split('/').at(-1))
  })
  return requests
}

async function loseFirstFrameCreate(page: Page): Promise<void> {
  let lost = false
  await page.route('**/api/cy/frame-jobs/**', async (route) => {
    const request = route.request()
    if (!lost && request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/frame-jobs')) {
      lost = true
      await route.fetch()
      await route.abort('failed')
      return
    }
    await route.continue()
  })
}

async function addSessionCookie(page: Page, cookie: string, url: string) {
  const [first] = cookie.split(';')
  const split = first!.indexOf('=')
  await page.context().addCookies([{ name: first!.slice(0, split), value: first!.slice(split + 1), url }])
}

async function createApprovedHistory(page: Page, s: EditApprovalWebServices) {
  const base =
    s.apiBase +
    '/v1/workbench/workspaces/' +
    s.workspaceId +
    '/workbenches/cy/projects/' +
    s.projectId +
    '/edits'
  const post = async (path: string, data: object) => {
    const response = await page.request.post(base + path, {
      headers: { cookie: s.cookie },
      data,
      maxRedirects: 0,
    })
    expect(response.ok(), await response.text()).toBe(true)
    return ((await response.json()) as { edit: { editId: string } }).edit
  }
  const edit = await post('', { animationSnapshotId: s.snapshotId, proposalId: s.proposalId })
  const path = '/' + edit.editId + '/approvals'
  expect((await post(path, { stage: 'screenshots', version: 1, slot: 'C' })).editId).toBe(edit.editId)
  await post(path, { stage: 'sample', version: 2 })
  await page.goto(
    s.webBase + '/workbench/cy/projects/' + s.projectId + '/history?workspaceId=' + s.workspaceId,
  )
  await expect(page.getByTestId('history-entry')).toHaveCount(1)
  await inspect(page, 'history-active')
}

async function verifyHistoryKeyboard(page: Page) {
  const title = page.getByTestId('history-select-entry')
  const toggle = page.getByRole('button', { name: '版本详情与引用', exact: true })
  await page.setViewportSize({ width: 820, height: 900 })
  await title.press('Enter')
  await expect(page.getByTestId('history-detail-reference-count')).toBeVisible()
  await expect(toggle).toBeFocused()
  await toggle.press('Escape')
  await expect(title).toBeFocused()
  const search = page.getByTestId('history-search-input')
  await search.fill('查无此片')
  await search.press('Enter')
  await expect(page.getByTestId('history-empty')).toBeVisible()
  await page.getByTestId('history-search-reset').click()
}

async function recycleWithHistoryFocus(page: Page) {
  const remove = page.getByTestId('history-delete-button')
  await remove.click()
  await inspect(page, 'history-dialog')
  await expect(page.getByTestId('history-delete-cancel')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(remove).toBeFocused()
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/history'))
      writes.push(new URL(request.url()).pathname.split('/').at(-1)!)
  })
  await remove.click()
  await page.getByTestId('history-delete-confirm').click()
  await expect(page.getByTestId('history-notice')).toContainText('已移入回收区')
  await page.getByTestId('history-filter-deleted').click()
  await page.getByTestId('history-restore-button').click()
  await expect(page.getByTestId('history-notice')).toContainText('已从回收区恢复')
  return writes
}

test('CY 只读取帧与历史列表失败后各重试一次，撤权后不再读写', async ({ page }) => {
  const s = await startFrameWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    const email = 'cy-reader@example.test'
    const viewer = await createSessionAccount(s.apiBase, email, '只读成员')
    const invite = await inviteMember(s.apiBase, s.account.cookie, s.workspaceId, email, 'viewer')
    await acceptInvitation(s.apiBase, viewer.cookie, invite)
    const project = await s.createProject('取帧版本对照 LongTake0123456789'.repeat(4))
    await loginBrowserAccount(page, s.webBase, email)
    const frame = frameJobsPageUrl(s, project.id)
    const history =
      s.webBase + '/workbench/cy/projects/' + project.id + '/history?workspaceId=' + s.workspaceId
    const requests = watchListRequests(page)
    const by = (id: string) => page.getByTestId(id)
    await failThenRecover(page, s.webBase, {
      name: 'frame-jobs',
      url: frame,
      loading: async () => expect(page.getByText('正在读取取帧记录…')).toBeVisible(),
      error: 'frame-action-error',
      empty: 'frame-history-empty',
      root: 'frame-jobs-page',
      retry: () => page.reload(),
    })
    await failThenRecover(page, s.webBase, {
      name: 'history',
      url: history,
      loading: async () => expect(by('history-loading')).toBeVisible(),
      error: 'history-error',
      empty: 'history-empty',
      root: 'history-workspace',
      retry: () => page.getByRole('button', { name: '重新加载版本' }).press('Enter'),
    })
    await removeMember(s.apiBase, s.account.cookie, s.workspaceId, viewer.userId)
    await page.reload()
    await expect(by('history-denied')).toBeVisible()
    await expect(by('history-workspace')).toHaveCount(0)
    await inspect(page, 'history-denied')
    await page.goto(frame)
    await expect(by('frame-jobs-denied')).toBeVisible()
    await expect(by('frame-recover-input')).toHaveCount(0)
    await inspect(page, 'frame-denied')
    expect(requests).toEqual(['GET frame-jobs', 'GET frame-jobs', 'GET history', 'GET history'])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('CY 历史版本、筛选与回收在 820 保持详情和键盘回焦', async ({ page }) => {
  const s = await startEditApprovalWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked, [new URL(s.platform.url).origin, new URL(s.apiBase).origin])
    await addSessionCookie(page, s.cookie, s.webBase)
    await createApprovedHistory(page, s)
    await verifyHistoryKeyboard(page)
    const writes = await recycleWithHistoryFocus(page)
    expect(writes).toEqual(['recycle', 'restore'])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('CY 原单重放、费用摘要和三宽双主题保持同一任务', async ({ page }) => {
  const s = await startFrameWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await loginBrowserAccount(page, s.webBase, s.account.email)
    const watch = watchFrameJobs(page)
    const project = await s.createProject('取帧原单与费用 LongTake0123456789'.repeat(2))
    await openAfterHistory(page, s, project.id)
    await loseFirstFrameCreate(page)
    await page.getByTestId('frame-attach-submit').click()
    const unknown = page.getByTestId('frame-submit-unknown')
    await expect(unknown).toBeVisible()
    await page.getByTestId('frame-retry-submit').click()
    const notice = page.getByTestId('frame-replayed-notice')
    await expect(notice).toBeVisible()
    await expect(notice).toContainText('原单重放')
    await expect(page.getByTestId('frame-action-notice')).toContainText('找回原单')
    await expect(page.getByTestId('frame-usage-summary')).toBeVisible()
    await expect(page.getByTestId('frame-history-item')).toHaveCount(1)
    await inspect(page, 'frame-replayed')
    await watch.flush()
    expect(watch.createPosts).toHaveLength(2)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
