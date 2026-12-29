import { test, expect, type Locator, type Page, type Request } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import {
  startNarrationWebServices,
  type NarrationWebServices,
} from './support/jm-001-narration-web-services.mts'
import { createJm015Task, getJm015Task } from './support/jm-015-web-flow.mts'
import { seedGenerationWebProfiles, WEB_GEN_PROFILE } from './support/jm-010-generation-web-flow.mts'
import { submitOperationCount } from './support/jm-011-remake-web-flow.mts'
import {
  createProject,
  removeMember,
  inviteMember,
  acceptInvitation,
} from './support/permissions-web-api.mts'

test.use({ actionTimeout: 8000, hasTouch: true })

async function matrix(page: Page, name: string, action: Locator) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(action).toBeInViewport({ ratio: 1 })
      await action.click({ trial: true })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({
        path: test.info().outputPath(name + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
    }
  }
}

let s: NarrationWebServices
let first: string
let second: string

async function create(name: string) {
  const segments = Array.from({ length: 8 }, (_, i) => ({
    text: name + '第' + (i + 1) + '段，潮水漫过沙滩。',
    duration: 5,
  }))
  const task = await createJm015Task(s, {
    name,
    segments,
    script: segments.map((x) => x.text).join('\n'),
    scene: '海边',
    speed: 4,
    budget: 5000,
    modelProfileKey: WEB_GEN_PROFILE,
    modelParameters: { prompt: '合成', durationSec: 5 },
  })
  return task.id
}

test.beforeAll(async () => {
  s = await startNarrationWebServices({
    batch: 'jmaccess',
    label: 'JM-001-access',
    screenshotDir: '.cache/access',
  })
  seedGenerationWebProfiles(s)
  first = await create('清晨')
  second = await create('黄昏')
})
test.afterAll(async () => s?.close())

function item(page: Page, id: string) {
  return page.locator('[data-testid="narration-task-item"][data-task-id="' + id + '"]')
}
async function enter(page: Page, cookie: string) {
  const blocked: string[] = []
  const writes: string[] = []
  const reads: Record<string, number> = {}
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === 'GET' && path.startsWith('/api/')) {
      const key = path
        .replace(/^.*\/workbenches\/jm\/(?:projects\/[^/]+\/)?/u, '')
        .replace(first, 'A')
        .replace(second, 'B')
      reads[key] = (reads[key] ?? 0) + 1
    }
  })
  await blockExternal(page, s.webBase, blocked, [s.assetsBase])
  await login(page, s.webBase, cookie)
  page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(r.method() + ' ' + new URL(r.url()).pathname)
  })
  await page.goto(s.webBase + '/workbench/jm?projectId=' + s.projectId + '&workspaceId=' + s.workspaceId)
  await expect(item(page, first)).toBeEnabled()
  return (expected: Record<string, number> = {}) => {
    expect(reads).toMatchObject(expected)
    console.log({ reads, blocked, writes, submits: submitOperationCount(s) })
    expect(blocked).toEqual([])
    expect(writes).toEqual([])
    expect(submitOperationCount(s)).toBe(0)
  }
}

async function isolated(page: Page) {
  await expect(page.getByTestId('narration-task-item')).toHaveCount(0)
  await expect(page.getByLabel('分镜 07 台词')).toHaveCount(0)
  await expect(page.getByTestId('jm-cost-summary')).toHaveCount(0)
  await expect(page.getByTestId('narration-task-save')).toHaveCount(0)
}

async function expectRevokedProjectGone(page: Page) {
  await isolated(page)
  await expect(page.getByTestId('narration-workspace')).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: '当前项目', exact: true })).toHaveCount(0)
  await expect(page.getByText('JM-001 口播项目', { exact: true })).toHaveCount(0)
  await expect(page.getByTestId('narration-budget-status')).toHaveCount(0)
  await expect(page.getByTestId('narration-budget-actual-total')).toHaveCount(0)
}

async function checkDeniedNavigation(page: Page) {
  const denied = page.getByTestId('workbench-access-denied')
  await expect(denied.getByRole('heading', { name: '无权访问该工作台', exact: true })).toBeVisible()
  const retry = denied.getByRole('button', { name: '重新检查权限', exact: true })
  const overview = denied.getByRole('link', { name: '返回工作空间总览', exact: true })
  await expect(retry).toBeFocused()
  await expect(overview).toHaveAttribute('href', '/workbench')
  await matrix(page, 'denied', retry)
  await page.keyboard.press('Tab')
  await expect(overview).toBeFocused()
  // 中键在新标签验证落点，保留原拒绝页验证反向回焦和手动复核。
  const [home] = await Promise.all([
    page.context().waitForEvent('page', { timeout: 8000 }),
    overview.click({ button: 'middle' }),
  ])
  try {
    await expect(home).toHaveURL(s.webBase + '/workbench')
    await expect(home.getByRole('heading', { name: '创作空间', exact: true })).toBeVisible()
    await expect(home.getByTestId('workbench-user')).toContainText(s.viewerEmail)
    await expect(home.locator('[data-workspace-id="' + s.workspaceId + '"]')).toHaveCount(0)
    await home.screenshot({ path: test.info().outputPath('overview.png') })
  } finally {
    await home.close()
  }
  await expect(overview).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(retry).toBeFocused()
  return retry
}

async function openReadOnlyTask(page: Page) {
  const legacy = await getJm015Task(s, first)
  const legacyKey = [
    'optisensus.jm.editor-draft.v1',
    s.workspaceId,
    s.projectId,
    first,
    legacy.round_key,
  ].join(':')
  await page.evaluate((key) => localStorage.setItem(key, '旧账号残稿'), legacyKey)
  await item(page, first).click()
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), legacyKey)).toBeNull()
  const field = page.getByLabel('分镜 07 台词')
  await expect(field).toBeDisabled()
  await expect(page.getByTestId('jm-cost-summary')).toHaveCount(1)
  await expect(page.getByTestId('narration-budget-status')).toHaveCount(1)
  return field
}

async function navigateWithoutApiCalls(page: Page) {
  const navigationRequests: string[] = []
  const trackNavigation = (request: Request) => {
    const path = new URL(request.url()).pathname
    if (request.method() !== 'GET' || path.startsWith('/api/')) navigationRequests.push(path)
  }
  page.context().on('request', trackNavigation)
  try {
    const retry = await checkDeniedNavigation(page)
    expect(navigationRequests).toEqual([])
    return retry
  } finally {
    page.context().off('request', trackNavigation)
  }
}

function taskReads(round: 1 | 2) {
  return {
    'jm/tasks': round,
    'jm/tasks/A': round,
    'jm/tasks/A/draft': round,
    'jm/tasks/A/budget': round,
    'jm/tasks/B': 1,
    'jm/tasks/B/draft': 1,
  }
}

test('项目撤权后同时收起任务、分镜和费用，手动恢复只读', async ({ page }) => {
  const check = await enter(page, s.viewerCookie)
  const field = await openReadOnlyTask(page)
  await removeMember(s.apiBase, s.ownerCookie, s.workspaceId, s.viewerUserId)
  const task = page.waitForResponse('**/jm/tasks/' + second)
  const draft = page.waitForResponse('**/jm/tasks/' + second + '/draft')
  await item(page, second).click()
  const statuses = [(await task).status(), (await draft).status()]
  expect(statuses).toEqual([403, 403])
  console.log(
    statuses,
    await page.getByTestId('narration-task-item').count(),
    await field.allTextContents(),
    await page.getByTestId('jm-cost-summary').count(),
  )
  await page.screenshot({ path: test.info().outputPath('revoked.png') })
  await expectRevokedProjectGone(page)
  const retry = await navigateWithoutApiCalls(page)
  const invite = await inviteMember(s.apiBase, s.ownerCookie, s.workspaceId, s.viewerEmail, 'viewer')
  await acceptInvitation(s.apiBase, s.viewerCookie, invite)
  await expect(retry).toBeFocused()
  await expectRevokedProjectGone(page)
  check(taskReads(1))
  await page.keyboard.press('Enter')
  await item(page, first).click()
  await expect(field).toBeDisabled()
  await expect(page.getByText('只读查看', { exact: true })).toBeVisible()
  await expect(field).toHaveValue('清晨第7段，潮水漫过沙滩。')
  await expect(page.getByTestId('narration-task-save')).toBeDisabled()
  await expect(page.getByTestId('jm-cost-summary')).toHaveCount(1)
  await expect(page.getByTestId('narration-budget-status')).toHaveCount(1)
  await page.screenshot({ path: test.info().outputPath('restored.png') })
  check(taskReads(2))
})

test('旧账号的任务成功回执不得覆盖新会话', async ({ page }) => {
  const check = await enter(page, s.ownerCookie)
  await page.route(
    '**/jm/tasks/' + first,
    async (route) => {
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      await page.context().clearCookies()
      await login(page, s.webBase, s.viewerCookie)
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await item(page, first).click()
  await expect(page.getByRole('heading', { name: '登录账号已切换' })).toBeVisible()
  await isolated(page)
  const reload = page.getByRole('button', { name: '按当前账号重新加载' })
  await matrix(page, 'changed', reload)
  await reload.tap()
  await item(page, first).click()
  await expect(page.getByLabel('分镜 07 台词')).toBeDisabled()
  check()
})

test('会话失效时停止展示旧稿，提供登录出口', async ({ page }) => {
  const check = await enter(page, s.ownerCookie)
  await item(page, first).click()
  await expect(page.getByLabel('分镜 07 台词')).toBeEditable()
  await item(page, second).focus()
  await expect(item(page, second)).toBeFocused()
  await page.context().clearCookies()
  const denied = page.waitForResponse((r) => r.status() === 401)
  await page.keyboard.press('Enter')
  console.log('401', new URL((await denied).url()).pathname)
  await isolated(page)
  const loginLink = page.getByRole('link', { name: '重新登录' })
  await expect(loginLink).toHaveAttribute('href', '/login')
  await matrix(page, 'expired', loginLink)
  check()
})

test('任务服务 503 保留已打开内容，可手动再选', async ({ page }) => {
  const check = await enter(page, s.ownerCookie)
  await item(page, first).click()
  const field = page.getByLabel('分镜 07 台词')
  await expect(field).toBeEditable()
  await page.route(
    '**/jm/tasks/' + second,
    (r) => r.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }),
    { times: 1 },
  )
  await item(page, second).click()
  await expect(page.getByTestId('narration-notice')).toHaveAttribute('data-tone', 'error')
  await expect(field).toHaveValue(/清晨/)
  await expect(page.getByTestId('narration-task-item')).toHaveCount(2)
  await expect(page.getByTestId('jm-cost-summary')).toHaveCount(1)
  await item(page, second).click()
  await expect(field).toHaveValue(/黄昏/)
  check({ 'jm/tasks/B': 2, 'jm/tasks/B/draft': 2 })
})

test('草稿单独拒绝，迟到的任务回执不得复活内容', async ({ page }) => {
  const check = await enter(page, s.viewerCookie)
  await item(page, first).click()
  await expect(page.getByLabel('分镜 07 台词')).toBeDisabled()
  await page.route('**/jm/tasks/' + second, async (route) => {
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    await isolated(page)
    await route.fulfill({ response })
  })
  await page.route('**/jm/tasks/' + second + '/draft', async (route) => {
    await route.fulfill({ status: 403, json: { code: 'PROJECT_FORBIDDEN' } })
  })
  const done = page.waitForResponse('**/jm/tasks/' + second)
  await item(page, second).click()
  await isolated(page)
  await (await done).finished()
  await expect(page.getByRole('button', { name: '重新检查权限' })).toBeFocused()
  await isolated(page)
  check({ 'jm/tasks/B': 1, 'jm/tasks/B/draft': 1 })
})

test('预算读取拒绝后不保留已打开任务', async ({ page }) => {
  const check = await enter(page, s.viewerCookie)
  await page.route('**/jm/tasks/' + first + '/budget', (route) =>
    route.fulfill({ status: 403, json: { code: 'PROJECT_FORBIDDEN' } }),
  )
  await item(page, first).press('Enter')
  await expect(page.getByRole('button', { name: '重新检查权限' })).toBeFocused()
  await isolated(page)
  check()
})

test('未保存新稿跨项目取消、切回、打开任务后仍按项目恢复', async ({ page }) => {
  const other = await createProject(s.apiBase, s.ownerCookie, s.workspaceId, 'jm', '另一项目')
  const check = await enter(page, s.ownerCookie)
  const picker = page.getByRole('combobox', { name: '当前项目' })
  const script = page.getByTestId('narration-task-script')
  const start = page.getByTestId('narration-task-new')
  await start.press('Enter')
  await expect(script).toBeFocused()
  await script.fill('新稿只在原项目')
  page.once('dialog', (dialog) => dialog.dismiss())
  await picker.selectOption(other.id)
  await expect(picker).toHaveValue(s.projectId)
  await expect(script).toHaveValue('新稿只在原项目')
  page.once('dialog', (dialog) => dialog.accept())
  await picker.selectOption(other.id)
  await expect(page.getByTestId('narration-task-empty')).toBeVisible()
  await expect(script).toHaveValue('')
  await picker.selectOption(s.projectId)
  await expect(script).toHaveValue('新稿只在原项目')
  await item(page, first).press('Enter')
  await expect(page.getByLabel('分镜 07 台词')).toHaveValue(/清晨/)
  await expect(page.getByTestId('jm-cost-summary')).toHaveCount(1)
  await start.press('Enter')
  await expect(script).toHaveValue('新稿只在原项目')
  await expect(script).toBeFocused()
  await expect(page.getByLabel('分镜 07 台词')).toHaveCount(0)
  check()
})

test('切号后拦住待备份草稿，新账号看不到本地修改', async ({ page }) => {
  const check = await enter(page, s.ownerCookie)
  await item(page, first).click()
  const field = page.getByLabel('分镜 07 台词')
  await expect(field).toBeEditable()
  await expect(page.getByTestId('narration-budget-status')).toHaveCount(1)
  await page.context().clearCookies()
  await login(page, s.webBase, s.viewerCookie)
  await field.fill('仅属于上一个账号的本地文案')
  await expect(page.getByRole('heading', { name: '登录账号已切换' })).toBeVisible()
  await isolated(page)
  await page.getByRole('button', { name: '按当前账号重新加载' }).click()
  await item(page, first).click()
  await expect(field).toBeDisabled()
  await expect(field).toHaveValue('清晨第7段，潮水漫过沙滩。')
  check()
})

test('切号后即使任务和草稿都临时不可用，也不能留在旧账号', async ({ page }) => {
  const check = await enter(page, s.ownerCookie)
  await item(page, first).click()
  await expect(page.getByLabel('分镜 07 台词')).toBeEditable()
  await expect(page.getByTestId('narration-budget-status')).toHaveCount(1)
  await page.context().clearCookies()
  await login(page, s.webBase, s.viewerCookie)
  await page.route('**/jm/tasks/' + second + '**', (r) =>
    r.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }),
  )
  await item(page, second).click()
  await expect(page.getByRole('heading', { name: '登录账号已切换' })).toBeVisible()
  await isolated(page)
  check()
})

test('切号后保存不发出写请求，也不派单', async ({ page }) => {
  const check = await enter(page, s.ownerCookie)
  await item(page, first).click()
  await expect(page.getByLabel('分镜 07 台词')).toBeEditable()
  const save = page.getByTestId('narration-task-save')
  await expect(save).toBeEnabled()
  await save.focus()
  await expect(save).toBeFocused()
  await page.context().clearCookies()
  await login(page, s.webBase, s.viewerCookie)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: '登录账号已切换' })).toBeVisible()
  await isolated(page)
  check()
})
