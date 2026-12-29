import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { freePort, startOnPort } from '../../../tools/dev/services-harness.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { root, webDir, webEntry } from './support/identity-fixtures.mts'
import { withUpstream } from './support/route-upstream.mts'

test.use({ trace: 'off', viewport: { width: 1440, height: 900 } })

type Reply = { status?: number; json?: unknown; body?: string; contentType?: string }
type MockRequest = { method: string; path: string; body: string }
type MockKind = 'assets' | 'assetDetail' | 'taskCreate' | 'reconcile' | 'usage'
type Handler = (request: MockRequest) => Reply | Promise<Reply>
type MockApi = { requests: MockRequest[]; set: (kind: MockKind, value: Reply | Handler) => void }

const evidenceDir = process.env.INTEGRATION_FOUNDATION_EVIDENCE
  ? resolve(root, process.env.INTEGRATION_FOUNDATION_EVIDENCE)
  : resolve(root, '.cache/integration-foundation-1229/after')
mkdirSync(evidenceDir, { recursive: true })

const user = { id: 'user-synth-1', name: '合成用户', email: 'synth@example.test' }
const workspacesPayload = {
  status: 'ok',
  workspaces: [
    {
      id: 'ws-synth',
      name: '合成空间',
      workbenches: [
        {
          workbench: 'ic',
          label: 'IC 工作台',
          role: 'member',
          entitlementId: 'ent-ic',
          canConfigure: false,
          canManageMembers: false,
          canWrite: true,
          projects: [
            {
              id: 'project-one',
              name: '合成项目一',
              updatedAt: '2026-12-29T00:00:00Z',
              version: 1,
              canWrite: true,
            },
          ],
        },
      ],
    },
  ],
}
const entry = '/workbench/integration?workspaceId=ws-synth&workbench=ic&projectId=project-one'
const version = {
  versionId: 'av-synth-1',
  fileName: '合成样片.png',
  versionNumber: 1,
  byteSize: 24,
  contentType: 'image/png',
  sha256: 'a'.repeat(64),
  createdAt: '2026-12-29T00:00:00Z',
}
const asset = {
  id: 'asset-synth-1',
  projectId: 'project-one',
  name: '合成样片',
  category: 'image',
  purpose: 'reference',
  status: 'active',
  versionCount: 1,
  currentVersion: version,
  canWrite: true,
}
function taskOf(status: string, progress: number, executionId: string | null, usageId: string | null) {
  return {
    status: 'ok',
    task: {
      id: 'tsk-synth-1',
      status,
      progress,
      executionId,
      usageId,
      source: { objectVersion: 'obj-av-synth-1' },
      writePolicy: { contentType: 'image/png', maxBytes: 65536 },
    },
  }
}
const taskAccepted = taskOf('accepted', 0, null, null)
const taskSucceeded = taskOf('succeeded', 100, 'exec-synth-1', 'usage-synth-1')
const totals = {
  limitAmount: 1_000_000,
  reservedAmount: 300,
  settledAmount: 360,
  reversedAmount: 100,
  availableAmount: 999_640,
}
function ledgerOf(id: string, kind: string, values: [number, number, number]) {
  return {
    id,
    unit: 'provider_fee_micros',
    kind,
    taskId: 'tsk-synth-1',
    reservationId: 'res-1',
    reason: null,
    reservedDelta: values[0],
    settledDelta: values[1],
    reversedDelta: values[2],
  }
}
const settledUsage = {
  status: 'ok',
  totals,
  counts: { accounts: 1, reservations: 1, ledgerEntries: 3 },
  accounts: [{ id: 'fee', unit: 'provider_fee_micros', feeCurrency: 'CNY', ...totals }],
  reservations: [
    {
      id: 'res-1',
      unit: 'provider_fee_micros',
      status: 'settled',
      estimatedAmount: 300,
      settledAmount: 360,
      reversedAmount: 100,
      measuredQuantity: 100,
      executionId: 'exec-synth-1',
      usageId: 'usage-synth-1',
    },
  ],
  ledgerEntries: [
    ledgerOf('ledger-reserve', 'reserve', [300, 0, 0]),
    ledgerOf('ledger-settle', 'settle', [-300, 360, 0]),
    ledgerOf('ledger-reverse', 'reverse', [0, -60, 100]),
  ],
}

const routePatterns: readonly [MockKind, RegExp][] = [
  ['assets', /^GET \/workspaces\/[^/]+\/workbenches\/[^/]+\/projects\/[^/]+\/assets$/u],
  ['assetDetail', /^GET \/workspaces\/[^/]+\/workbenches\/[^/]+\/projects\/[^/]+\/assets\/[^/]+$/u],
  ['taskCreate', /^POST \/workspaces\/[^/]+\/workbenches\/[^/]+\/projects\/[^/]+\/tasks$/u],
  ['reconcile', /^POST \/workspaces\/[^/]+\/workbenches\/[^/]+\/projects\/[^/]+\/tasks\/[^/]+\/reconcile$/u],
  ['usage', /^GET \/workspaces\/[^/]+\/workbenches\/[^/]+\/usage\/summary$/u],
]
function kindOf(request: MockRequest) {
  return routePatterns.find(([, pattern]) => pattern.test(`${request.method} ${request.path}`))?.[0]
}

function defaultHandlers(): Record<MockKind, Reply | Handler> {
  return {
    assets: { json: { status: 'ok', assets: [asset] } },
    assetDetail: { json: { status: 'ok', asset: { ...asset, versions: [version], reference: null } } },
    taskCreate: { status: 201, json: taskAccepted },
    reconcile: { json: taskSucceeded },
    usage: { json: settledUsage },
  }
}

async function installMockApi(page: Page): Promise<MockApi> {
  const requests: MockRequest[] = []
  const handlers = defaultHandlers()
  await page.route('**/api/workbench/**', async (route) => {
    const request = route.request()
    const entryPoint = {
      method: request.method(),
      path: new URL(request.url()).pathname.replace(/^\/api\/workbench/u, ''),
      body: request.postData() ?? '',
    }
    requests.push(entryPoint)
    const kind = kindOf(entryPoint)
    const handler = kind ? handlers[kind] : undefined
    const reply: Reply =
      typeof handler === 'function'
        ? await handler(entryPoint)
        : (handler ?? { status: 404, json: { message: `未配置合成路由：${entryPoint.path}` } })
    const body = reply.json === undefined ? (reply.body ?? '') : JSON.stringify(reply.json)
    await route
      .fulfill({
        status: reply.status ?? 200,
        contentType: reply.contentType ?? 'application/json; charset=utf-8',
        body,
      })
      .catch(() => undefined)
  })
  return {
    requests,
    set(kind, value) {
      handlers[kind] = typeof value === 'function' ? value : () => value
    },
  }
}

function upstreamReply(status: number, payload: unknown) {
  return { status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
}

async function withIntegration(
  page: Page,
  run: (context: { origin: string; api: MockApi }) => Promise<void>,
) {
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const blocked: string[] = []
  await withUpstream(
    (observation) => {
      const path = new URL(observation.url ?? '/', 'http://127.0.0.1').pathname
      if (path === '/v1/workbench') return upstreamReply(200, { status: 'ok', user })
      if (path === '/v1/workbench/workbenches') return upstreamReply(200, workspacesPayload)
      if (path === '/api/auth/get-session')
        return upstreamReply(200, { user: { email: user.email, mustChangePassword: true } })
      return upstreamReply(404, { message: `未配置上游：${path}` })
    },
    async (apiBase) => {
      await blockExternal(page, origin, blocked)
      const api = await installMockApi(page)
      await page
        .context()
        .addCookies([{ name: 'better-auth.session_token', value: 'synthetic-session', url: origin }])
      const web = await startOnPort(port, {
        args: [webEntry],
        cwd: webDir,
        env: () => ({
          ...process.env,
          NODE_ENV: 'production',
          NEXT_TELEMETRY_DISABLED: '1',
          OPTISENSUS_WEB_PORT: String(port),
          OPTISENSUS_API_BASE_URL: apiBase,
          OPTISENSUS_PUBLIC_WEB_URL: origin,
        }),
        health: () => `${origin}/api/health`,
        label: 'UI integration foundation ui',
      })
      try {
        await run({ origin, api })
        expect(blocked).toEqual([])
      } finally {
        await web.stop()
      }
    },
  )
}

async function enter(control: Locator) {
  await control.focus()
  await expect(control).toBeFocused()
  await control.press('Enter')
}

function requestsEnding(api: MockApi, suffix: string, method?: string) {
  return api.requests.filter(
    (entryPoint) =>
      entryPoint.path.endsWith(suffix) && (method === undefined || entryPoint.method === method),
  )
}

async function captureMatrix(page: Page, name: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect(overflow, `${name}-${width}-${colorScheme}`).toBeLessThanOrEqual(0)
      await page.screenshot({
        path: resolve(evidenceDir, `${name}-${width}-${colorScheme}.png`),
        fullPage: true,
        animations: 'disabled',
      })
    }
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1440, height: 900 })
}

async function mockClipboard(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          document.body.dataset.copied = value
        },
      },
    })
  })
}

test('正常主路径键盘、技术详情复制、三宽明暗矩阵不增加请求且不访问 books', async ({ page }) => {
  await withIntegration(page, async ({ origin, api }) => {
    await page.goto(origin + entry)
    const versionSummary = page.getByTestId('integration-version-v1').locator('summary')
    await enter(versionSummary)
    await expect(page.getByTestId('integration-version-v1').locator('code')).toHaveText('a'.repeat(64))
    await versionSummary.press('Space')
    await expect(versionSummary).toBeFocused()

    await enter(page.getByTestId('integration-create-task'))
    const result = page.getByTestId('integration-result')
    await expect(result).toHaveAttribute('data-status', 'succeeded')
    await expect(result).toHaveAttribute('data-ledger-count', '3')
    await expect(page.locator('[data-testid="integration-reservation"][data-status="settled"]')).toHaveCount(
      1,
    )
    await expect(page.getByTestId('integration-ledger-row')).toHaveCount(3)
    await expect(page.getByTestId('integration-total-cny-settled')).toHaveText('0.000360 元')
    expect(api.requests.filter((request) => request.method === 'POST')).toHaveLength(2)
    expect(requestsEnding(api, '/usage/summary')).toHaveLength(1)

    const details = page.locator('summary').filter({ hasText: '技术详情' })
    await expect(page.getByTestId('integration-task-id')).toBeHidden()
    await enter(details)
    await expect(page.getByTestId('integration-task-id')).toHaveText('tsk-synth-1')
    await mockClipboard(page)
    await page.keyboard.press('Tab')
    const copy = page.getByRole('button', { name: '复制技术详情' })
    await expect(copy).toBeFocused()
    await copy.press('Enter')
    await expect(page.getByText('已复制技术详情')).toBeVisible()
    const copied = await page.locator('body').getAttribute('data-copied')
    expect(copied).toContain('tsk-synth-1')
    expect(copied).toContain('a'.repeat(64))
    expect(copied).toContain('0.000360')
    await page.keyboard.press('Shift+Tab')
    await expect(details).toBeFocused()
    await details.press('Space')
    await expect(page.getByTestId('integration-task-id')).toBeHidden()
    await expect(details).toBeFocused()

    await page.screenshot({ path: resolve(evidenceDir, 'after-settled.png'), fullPage: true })
    const requestsBeforeMatrix = api.requests.length
    await captureMatrix(page, 'normal')
    expect(api.requests).toHaveLength(requestsBeforeMatrix)
    expect(api.requests.some((request) => request.path.includes('/books'))).toBe(false)

    const requestsBeforeEmpty = api.requests.length
    await page.goto(origin + entry.replace('project-one', 'missing'))
    await expect(page.getByTestId('integration-empty')).toContainText(
      '无法打开指定的工作空间、工作台或项目。',
    )
    await captureMatrix(page, 'empty-page')
    expect(api.requests).toHaveLength(requestsBeforeEmpty)
  })
})

test('撤权清空任务、账本与样片，重试恢复后只读且记录矩阵请求不增加', async ({ page }) => {
  await withIntegration(page, async ({ origin, api }) => {
    await page.goto(origin + entry)
    await enter(page.getByTestId('integration-create-task'))
    await expect(page.getByTestId('integration-result')).toHaveAttribute('data-ledger-count', '3')
    api.set('reconcile', {
      status: 403,
      json: { code: 'FORBIDDEN', message: '当前账号已被撤销联调权限' },
    })
    await enter(page.getByTestId('integration-reconcile'))
    const blocked = page.getByTestId('integration-blocked')
    await expect(blocked).toHaveAttribute('data-error-kind', 'forbidden')
    await expect(blocked).toContainText('当前账号已被撤销联调权限')
    await expect(page.getByTestId('integration-asset')).toHaveCount(0)
    await expect(page.getByTestId('integration-result')).toHaveCount(0)
    await expect(page.getByTestId('integration-ledger')).toHaveCount(0)
    await expect(page.getByTestId('back-to-workbench')).toHaveAttribute('href', '/workbench')
    const requestsBefore = api.requests.length
    const postsBefore = requestsEnding(api, '/tasks', 'POST').length
    await captureMatrix(page, 'blocked-forbidden')
    expect(api.requests).toHaveLength(requestsBefore)

    await enter(page.getByTestId('integration-retry'))
    await expect(page.getByTestId('integration-asset')).toHaveAttribute('data-asset-id', 'asset-synth-1')
    await expect(page.getByTestId('integration-asset-section')).toBeFocused()
    await expect(page.getByTestId('integration-result')).toHaveAttribute('data-task-id', '')
    await expect(page.getByTestId('integration-ledger-count')).toHaveText('0')
    expect(requestsEnding(api, '/tasks', 'POST')).toHaveLength(postsBefore)
    expect(api.requests.slice(requestsBefore).every((request) => request.method === 'GET')).toBe(true)
  })
})

test('客户端 401、改密拒绝与来源拒绝按不同边界跳转或报错', async ({ page }) => {
  await withIntegration(page, async ({ origin, api }) => {
    api.set('assets', { status: 401, json: { message: '未登录' } })
    await page.goto(origin + entry)
    await expect(page).toHaveURL(origin + '/login')
    api.set('assets', { status: 403, json: { code: 'PASSWORD_CHANGE_REQUIRED', message: '请先修改密码' } })
    await page.goto(origin + entry)
    await expect(page).toHaveURL(origin + '/change-password')
    await expect(page.getByTestId('change-password-page')).toBeVisible()

    api.set('assets', { json: { status: 'ok', assets: [asset] } })
    api.set('taskCreate', {
      status: 403,
      json: { code: 'WORKBENCH_ORIGIN_FORBIDDEN', message: '请求来源不受信任' },
    })
    await page.goto(origin + entry)
    await enter(page.getByTestId('integration-create-task'))
    await expect(page.getByTestId('integration-error')).toHaveAttribute('data-error-kind', 'rejected')
    await expect(page.getByTestId('integration-error')).toContainText('请求来源不受信任')
    await expect(page.getByTestId('integration-blocked')).toHaveCount(0)
  })
})

test('只读项目禁用创建与对账且不提交写请求', async ({ page }) => {
  const project = workspacesPayload.workspaces[0]!.workbenches[0]!.projects[0]!
  project.canWrite = false
  try {
    await withIntegration(page, async ({ origin, api }) => {
      await page.goto(origin + entry)
      await expect(page.getByTestId('integration-asset')).toBeVisible()
      await expect(page.getByTestId('integration-create-task')).toBeDisabled()
      await expect(page.getByTestId('integration-reconcile')).toBeDisabled()
      expect(api.requests.filter((request) => request.method === 'POST')).toHaveLength(0)
    })
  } finally {
    project.canWrite = true
  }
})
