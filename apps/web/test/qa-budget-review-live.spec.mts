import { createApiClient } from '../../api/test/support/identity-http-client.mts'
import * as identity from '../../api/test/support/identity-http-fixtures.mts'
import * as roles from '../../api/test/support/permissions-http-flow.mts'
import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { freePort, startOnPort, type RunningProcess } from '../../../tools/dev/services-harness.mts'
import * as tasks from '../../api/test/support/tasks-http-harness.mts'
import * as reviews from '../../api/test/support/budget-review-http-fixtures.mts'
import { usageClient } from '../../api/test/support/usage-http-harness.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import { root, webDir, webEntry } from './support/identity-fixtures.mts'

const evidence = resolve(root, '.cache/qa-budget-panel-live-1229')
let h: tasks.TaskHarness, sc: tasks.TaskScenario, web: RunningProcess, origin: string
test.use({ trace: 'off' })
test.beforeAll(async () => {
  const port = await freePort()
  origin = 'http://127.0.0.1:' + port
  h = await tasks.startTaskHarness({ extraEnv: { OPTISENSUS_PUBLIC_WEB_URL: origin } })
  sc = await h.scenario('ic')
  web = await startOnPort(port, {
    args: [webEntry],
    cwd: webDir,
    env: () => ({
      ...process.env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      OPTISENSUS_WEB_HOST: '127.0.0.1',
      OPTISENSUS_WEB_PORT: String(port),
      OPTISENSUS_API_BASE_URL: h.base,
      OPTISENSUS_PUBLIC_WEB_URL: origin,
    }),
    health: () => origin + '/api/health',
    label: 'BPA-06 管理待核',
  })
})
test.afterAll(async () => {
  try {
    await web?.stop()
  } finally {
    await h?.close()
  }
})
let blocked: string[]
test.beforeEach(async ({ page }) => {
  blocked = []
  await blockExternal(page, origin, blocked)
})
test.afterEach(() => expect(blocked).toEqual([]))
const panel = (page: Page) => page.getByRole('region', { name: '预算待核' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function admin(page: Page, cookie = sc.group.account.cookie) {
  await login(page, origin, cookie)
  await page.goto(
    origin + '/workbench/admin?workspaceId=' + sc.group.workspaceId + '&workbench=ic&section=usage',
  )
}
async function open(page: Page, model: string, history = false) {
  await button(page, '查看预算待核').click({ timeout: 8000 })
  if (history) await button(page, '查看全部记录').click({ timeout: 5000 })
  await panel(page)
    .getByText(model, { exact: false })
    .locator('../..')
    .getByRole('button', { name: '查看详情' })
    .click({ timeout: 5000 })
  await expect(panel(page)).toContainText('待核原因')
}
async function confirm(page: Page) {
  await page.getByLabel('处理原因').fill('合成核对事由029')
  await page.getByLabel('核实依据').fill('合成凭据编号029')
  await button(page, '核对提交内容').click()
}

test('旧账币种未知须按原始整数结算，不能推断人民币', async ({ page }) => {
  const model = 'legacy_frame'
  const pending = await create(model)
  const current = () => reviews.reviewDetail(h, sc, pending.reviewId)
  expect((await current()).review.reservations.find((r) => r.unit === reviews.FEE)).toMatchObject({
    feeCurrency: null,
    estimatedAmount: 300,
    measuredQuantity: null,
  })
  const traffic = record(page)
  await admin(page)
  const legacy = page.getByTestId('admin-usage-reservation-row').filter({ hasText: '供应商费用' })
  await expect(legacy).toContainText('币种未知')
  await expect(
    page.getByTestId('admin-usage-ledger-row').filter({ hasText: '供应商费用' }).first(),
  ).toContainText('币种未知')
  await open(page, model)
  await expect(panel(page)).toContainText('预估 300')
  await expect(panel(page)).not.toContainText('人民币')
  await button(page, '批准结算').click()
  await panel(page).screenshot({ path: resolve(evidence, 'legacy.png') })
  await matrix(page)
  const fee = page.getByLabel(/批准实扣 · 供应商/u)
  await fee.fill('9007199254740992')
  await page.getByLabel(/批准实扣 · compute_ms/u).fill('1200')
  await confirm(page)
  await expect(panel(page).getByRole('alert')).toContainText('安全整数')
  await fee.fill('450')
  await page.getByLabel(/批准实扣 · compute_ms/u).fill('1200')
  await confirm(page)
  expect(traffic).toEqual(['GET summary', 'GET workbenches', 'GET reviews', 'GET detail'])
  await post(page, '确认批准结算')
  expect(traffic.slice(4)).toEqual(['POST actions', 'GET summary'])
  await expect(page.getByText('批准结算成功。')).toBeVisible()
  expect((await current()).review.status).toBe('settled')
  await balance(pending, [0, 450, 0], [0, 1200, 0])
  await open(page, model, true)
  await expect(panel(page)).toContainText('实扣 450')
  await button(page, '冲正实扣').click()
  await page.getByLabel(/冲正数量 · 供应商/u).fill('100')
  await confirm(page)
  await post(page, '确认冲正实扣')
  await balance(pending, [0, 450, 100], [0, 1200, 0])
})

async function matrix(page: Page) {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(async () => {
        await document.fonts.ready
        window.scrollTo(0, 0)
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      const suffix = width + '-' + colorScheme + '.png'
      await page.screenshot({
        path: resolve(evidence, 'full-' + suffix),
        animations: 'disabled',
        fullPage: true,
      })
      const clip = await panel(page).boundingBox()
      if (!clip) throw Error('未显示待核面板')
      await page.screenshot({ path: resolve(evidence, 'panel-' + suffix), clip, fullPage: true })
    }
  }
}
type Totals = [number, number, number]
async function balance(pending: reviews.PendingReview, fee: Totals, duration: Totals) {
  const execution = h.simulator.executions.get(pending.executionId)!
  expect(h.simulator.submissionsFor(execution.idempotencyKey).length).toBe(1)
  const details = await reviews.reviewDetail(h, sc, pending.reviewId)
  expect(details.reconciliation.consistent).toBe(true)
  const summary = await usageClient(h).summary(sc, '?taskId=' + pending.taskId)
  for (const [unit, totals] of [
    [reviews.FEE, fee],
    [reviews.DURATION, duration],
  ] as const) {
    const [reservedAmount, settledAmount, reversedAmount] = totals
    const rows = summary.ledgerEntries.filter((e) => e.unit === unit)
    const sums = (['reservedDelta', 'settledDelta', 'reversedDelta'] as const).map((field) =>
      rows.reduce((n, r) => n + r[field], 0),
    )
    expect(sums).toEqual(totals)
    const reservation = summary.reservations.find((r) => r.unit === unit)!
    const account = summary.accounts.find((a) => a.id === reservation.accountId)!
    expect(account).toMatchObject({
      reservedAmount,
      settledAmount,
      reversedAmount,
      availableAmount: 5000 - reservedAmount - settledAmount + reversedAmount,
    })
    expect(reservation).toMatchObject({ settledAmount, reversedAmount, measuredQuantity: null })
  }
  console.log(details.review.status, fee, duration, details.actions.length, summary.ledgerEntries.length)
  return details
}
async function post(page: Page, name: string) {
  const done = page.waitForResponse((r) => r.url().endsWith('/actions'), { timeout: 8000 })
  const refresh = page.waitForResponse((r) => r.url().endsWith('/usage/summary'), { timeout: 10000 })
  await button(page, name).evaluate((node) => {
    if (node instanceof HTMLButtonElement) {
      node.click()
      node.click()
    }
  })
  expect((await done).status()).toBe(200)
  expect((await refresh).status()).toBe(200)
  await expect(button(page, '查看预算待核')).toBeVisible()
}
async function create(model: string, cny = false) {
  const u = usageClient(h)
  const client = cny
    ? {
        ...u,
        configure: (target: tasks.TaskScenario, input: Parameters<typeof u.configure>[1]) =>
          u.configure(target, { ...input, cny: { limit: '0.005000', estimate: '0.000300' } }),
      }
    : u
  return reviews.createPendingReview(h, client, sc, { model, taskKind: model, intentKey: model + '-01' })
}

async function loseReceipt(page: Page) {
  const session = await page.context().newCDPSession(page)
  await session.send('Fetch.enable', {
    patterns: [{ urlPattern: origin + '/*/reviews/*/actions', requestStage: 'Response' }],
  })
  return {
    done: new Promise<number | undefined>((resolveLoss, reject) => {
      session.once('Fetch.requestPaused', (event) => {
        session
          .send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'ConnectionReset' })
          .then(() => session.detach())
          .then(() => resolveLoss(event.responseStatusCode), reject)
      })
    }),
  }
}

test('真实核实回执丢失同键重试，旧页面处置冲突，释放一次', async ({ page }) => {
  const model = 'release_frame'
  const pending = await create(model)
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/actions')) posts.push(r.postData()!)
  })
  await admin(page)
  await open(page, model)
  await button(page, '标记已核实').click()
  await confirm(page)
  const lost = await loseReceipt(page)
  await button(page, '确认标记已核实').click()
  await expect(button(page, '按原记录重试')).toBeVisible()
  expect(await lost.done).toBe(200)
  await post(page, '按原记录重试')
  await expect(page.getByText(/未重复记账/u)).toBeVisible()
  expect(posts).toHaveLength(2)
  expect(posts[0] === posts[1]).toBe(true)
  const reviewed = await balance(pending, [300, 0, 0], [1000, 0, 0])
  expect(reviewed.actions.map((a) => a.action)).toEqual(['review'])
  const stale = await page.context().newPage()
  await stale.goto(page.url())
  for (const tab of [page, stale]) {
    await open(tab, model)
    await button(tab, '释放预占').click()
    await confirm(tab)
  }
  await post(page, '确认释放预占')
  const conflict = stale.waitForResponse((r) => r.url().endsWith('/actions'))
  await button(stale, '确认释放预占').click()
  expect((await conflict).status()).toBe(409)
  await expect(panel(stale)).toContainText('冲突')
  await expect(button(stale, '按原记录重试')).toHaveCount(0)
  await stale.close()
  const released = await balance(pending, [0, 0, 0], [0, 0, 0])
  expect(released.actions.map((a) => a.action)).toEqual(['review', 'release'])
  expect(released.ledgerEntries.filter((e) => e.kind === 'release')).toHaveLength(2)
  expect(posts).toHaveLength(3)
  const log = h.output()
  const audit = log
    .split('\n')
    .filter(
      (line) =>
        line.includes('access.audit') &&
        line.includes('apply_usage_review_action') &&
        line.includes(pending.reviewId),
    )
  expect(audit.length).toBe(3)
  expect(audit.filter((line) => line.includes('"replayed":true'))).toHaveLength(1)
  expect(audit.every((line) => line.includes(sc.group.account.userId))).toBe(true)
  expect(/合成核对事由029|合成凭据编号029|Bearer |session_token=/u.test(log)).toBe(false)
})

test('明确人民币六位小数，明确零计数，冲正不越额', async ({ page }) => {
  const model = 'cny_frame'
  const pending = await create(model, true)
  await admin(page)
  await open(page, model)
  await expect(panel(page)).toContainText('0.000300 元')
  await expect(page.getByTestId('admin-usage-cny-limit')).toHaveText('0.005000 元')
  await button(page, '批准结算').click()
  const fee = page.getByLabel(/批准实扣 · 供应商/u)
  await expect(fee).toHaveValue('')
  await fee.fill('0.000450')
  await page.getByLabel(/批准实扣 · compute_ms/u).fill('0')
  await confirm(page)
  await post(page, '确认批准结算')
  await balance(pending, [0, 450, 0], [0, 0, 0])
  await open(page, model, true)
  await expect(panel(page)).toContainText('实扣 0.000450 元')
  await button(page, '冲正实扣').click()
  await page.getByLabel(/冲正数量 · 供应商/u).fill('0.000100')
  await confirm(page)
  await post(page, '确认冲正实扣')
  await balance(pending, [0, 450, 100], [0, 0, 0])
  await expect(page.getByTestId('admin-usage-cny-available')).toHaveText('0.004650 元')
  await open(page, model, true)
  await button(page, '冲正实扣').click()
  await page.getByLabel(/冲正数量 · 供应商/u).fill('0.000351')
  await confirm(page)
  const conflict = page.waitForResponse((r) => r.url().endsWith('/actions'))
  await button(page, '确认冲正实扣').click()
  expect((await conflict).status()).toBe(409)
  expect((await balance(pending, [0, 450, 100], [0, 0, 0])).actions).toHaveLength(2)
})

function permissions(): roles.PermissionContext {
  return {
    client: createApiClient(h.base),
    authUrl: h.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: h.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identity.identityConfig, environment: 'test' },
    probes: [],
    output: () => h.output(),
    adminToken: identity.adminToken,
    sessionSecret: identity.sessionSecret,
    privatePem: identity.privatePem,
  }
}

test('另一空间没有待核数据，切换时取消确认且不写入', async ({ page }) => {
  const ctx = permissions()
  const { account } = sc.group
  const other = await roles.createWorkspace(ctx, '另一个合成空间', account.email)
  await roles.grantEntitlement(ctx, account.cookie, other, 'ic')
  const pending = await create('switch_frame')
  const traffic = record(page)
  await admin(page)
  await open(page, 'switch_frame')
  await button(page, '释放预占').click()
  await confirm(page)
  await button(page, '取消').click()
  await button(page, '释放预占').click()
  await confirm(page)
  await page.locator('[data-testid="admin-workbench-link"][data-workspace-id="' + other + '"]').click()
  await expect(page.getByTestId('admin-workspace')).toHaveText('另一个合成空间')
  await expect(page.getByTestId('admin-usage-counts')).toContainText('预算账户 0')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.getByText(/合成凭据编号029/u)).toHaveCount(0)
  expect(traffic.filter((s) => s.startsWith('POST'))).toEqual([])
  expect((await balance(pending, [300, 0, 0], [1000, 0, 0])).actions).toHaveLength(0)
})

test('管理员打开后降为只读，真实拒绝并清理。普通成员和只读角色不能进入', async ({ page }) => {
  const ctx = permissions()
  const { account, workspaceId } = sc.group
  const viewer = await roles.createActiveAccount(ctx, 'reviewer-029@example.test', '合成复核员')
  await roles.inviteMember(ctx, account.cookie, workspaceId, viewer.email, 'admin')
  const pending = await create('role_frame')
  await admin(page, viewer.cookie)
  await open(page, 'role_frame')
  await button(page, '释放预占').click()
  await confirm(page)
  await roles.updateMemberRole(ctx, account.cookie, workspaceId, viewer.userId, 'viewer')
  const response = page.waitForResponse((r) => r.url().endsWith('/actions'))
  await button(page, '确认释放预占').click()
  expect((await response).status()).toBe(403)
  await expect(page.getByTestId('admin-section-panel-usage').getByRole('alert')).toContainText('权限')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.getByTestId('admin-usage-counts')).toHaveCount(0)
  const traffic = record(page)
  for (const role of ['viewer', 'member']) {
    await roles.updateMemberRole(ctx, account.cookie, workspaceId, viewer.userId, role)
    await page.reload()
    await expect(page.getByTestId('admin-console-denied')).toBeVisible()
  }
  expect(traffic).toEqual([])
  expect((await balance(pending, [300, 0, 0], [1000, 0, 0])).actions).toHaveLength(0)
})

function record(page: Page) {
  const traffic: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.includes('/usage/') || path === '/api/workbench/workbenches')
      traffic.push(r.method() + ' ' + path.slice(path.lastIndexOf('/') + 1).replace(/^brev_.+$/u, 'detail'))
  })
  return traffic
}

test('缺依据、币种精度溢出和敏感依据均不入账', async ({ page }) => {
  const pending = await create('audit_frame', true)
  const traffic = record(page)
  await admin(page)
  await open(page, 'audit_frame')
  await button(page, '批准结算').click()
  const fee = page.getByLabel(/批准实扣 · 供应商/u)
  await page.getByLabel(/批准实扣 · compute_ms/u).fill('1')
  for (const invalid of ['0.0000001', '9007199254.740992']) {
    await fee.fill(invalid)
    await confirm(page)
    await expect(panel(page).getByRole('alert')).toContainText('安全整数')
  }
  await fee.fill('0.000000')
  await page.getByLabel('核实依据').fill('   ')
  await button(page, '核对提交内容').click()
  await expect(button(page, '确认批准结算')).toHaveCount(0)
  expect(traffic).toEqual(['GET summary', 'GET workbenches', 'GET reviews', 'GET detail'])
  await page.getByLabel('核实依据').fill('token=synthetic-audit-029')
  await button(page, '核对提交内容').click()
  const response = page.waitForResponse((r) => r.url().endsWith('/actions'))
  await button(page, '确认批准结算').click()
  expect((await response).status()).toBe(400)
  await expect(panel(page)).toContainText('拒绝')
  expect((await balance(pending, [300, 0, 0], [1000, 0, 0])).actions).toHaveLength(0)
  expect(h.output().includes('synthetic-audit-029')).toBe(false)
})
