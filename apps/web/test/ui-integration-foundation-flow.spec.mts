import { expect, test, type Locator, type Page } from '@playwright/test'
import { freePort, startOnPort } from '../../../tools/dev/services-harness.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import { withUpstream } from './support/route-upstream.mts'

test.use({ trace: 'off', viewport: { width: 1440, height: 900 } })

type Reply = { status?: number; json?: unknown; body?: string; contentType?: string }
type MockRequest = { method: string; path: string; body: string }
type MockKind = 'assets' | 'assetDetail' | 'taskCreate' | 'reconcile' | 'usage'
type Handler = (request: MockRequest) => Reply | Promise<Reply>
type MockApi = { requests: MockRequest[]; set: (kind: MockKind, value: Reply | Handler) => void }

const user = { id: 'user-synth-1', name: '合成用户', email: 'synth@example.test' }
const projectRow = (id: string, name: string) => ({
  id,
  name,
  updatedAt: '2026-12-29T00:00:00Z',
  version: 1,
  canWrite: true,
})
const workbenchRow = (workbench: string, label: string, project: string) => ({
  workbench,
  label,
  role: 'member',
  entitlementId: `ent-${workbench}`,
  canConfigure: false,
  canManageMembers: false,
  canWrite: true,
  projects: [projectRow(project, `合成项目 ${project}`)],
})
const workspacesPayload = {
  status: 'ok',
  workspaces: [
    {
      id: 'ws-synth',
      name: '合成空间',
      workbenches: [
        workbenchRow('ic', 'IC 工作台', 'project-one'),
        workbenchRow('cy', 'CY 工作台', 'project-cy'),
      ],
    },
  ],
}
const entryIc = '/workbench/integration?workspaceId=ws-synth&workbench=ic&projectId=project-one'
const entryCy = '/workbench/integration?workspaceId=ws-synth&workbench=cy&projectId=project-cy'

const versionBase = {
  versionNumber: 1,
  byteSize: 24,
  contentType: 'image/png',
  sha256: 'a'.repeat(64),
  createdAt: '2026-12-29T00:00:00Z',
}
const versionOf = (projectId: string) => ({
  ...versionBase,
  versionId: `av-${projectId}`,
  fileName: `${projectId}.png`,
})
const assetBase = {
  category: 'image',
  purpose: 'reference',
  status: 'active',
  versionCount: 1,
  canWrite: true,
}
const assetOf = (projectId: string) => ({
  ...assetBase,
  id: `asset-${projectId}`,
  projectId,
  name: `合成样片 ${projectId}`,
  currentVersion: versionOf(projectId),
})

function taskOf(status: string, progress: number, executionId: string | null, usageId: string | null) {
  return {
    status: 'ok',
    task: {
      id: 'tsk-synth-1',
      status,
      progress,
      executionId,
      usageId,
      source: { objectVersion: 'obj-av-project-one' },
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

function deferred() {
  let resolveValue!: () => void
  const promise = new Promise<void>((resolvePromise) => {
    resolveValue = resolvePromise
  })
  return { promise, resolve: resolveValue }
}

function projectOf(path: string) {
  return /\/projects\/([^/]+)\//u.exec(path)?.[1] ?? 'project-one'
}

const routePatterns: readonly [MockKind, RegExp][] = [
  ['assets', /^GET \/workspaces\/[^/]+\/workbenches\/[^/]+\/projects\/[^/]+\/assets$/u],
  ['assetDetail', /^GET \/workspaces\/[^/]+\/workbenches\/[^/]+\/projects\/[^/]+\/assets\/[^/]+$/u],
  ['taskCreate', /^POST \/workspaces\/[^/]+\/workbenches\/[^/]+\/projects\/[^/]+\/tasks$/u],
  ['reconcile', /^POST \/workspaces\/[^/]+\/workbenches\/[^/]+\/projects\/[^/]+\/tasks\/[^/]+\/reconcile$/u],
  ['usage', /^GET \/workspaces\/[^/]+\/workbenches\/[^/]+\/usage\/summary$/u],
]
function kindOf(request: MockRequest): MockKind | undefined {
  const line = `${request.method} ${request.path}`
  return routePatterns.find(([, pattern]) => pattern.test(line))?.[0]
}

function defaultHandlers(): Record<MockKind, Reply | Handler> {
  return {
    assets: (request) => {
      return { json: { status: 'ok', assets: [assetOf(projectOf(request.path))] } }
    },
    assetDetail: (request) => {
      const projectId = projectOf(request.path)
      const asset = assetOf(projectId)
      return {
        json: { status: 'ok', asset: { ...asset, versions: [versionOf(projectId)], reference: null } },
      }
    },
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
    const url = new URL(request.url())
    const entry = {
      method: request.method(),
      path: url.pathname.replace(/^\/api\/workbench/u, ''),
      body: request.postData() ?? '',
    }
    requests.push(entry)
    const kind = kindOf(entry)
    const handler = kind ? handlers[kind] : undefined
    const reply: Reply =
      typeof handler === 'function'
        ? await handler(entry)
        : (handler ?? { status: 404, json: { message: `未配置合成路由：${entry.path}` } })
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
        label: 'UI integration foundation flow',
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

async function doubleNativeClick(control: Locator) {
  await control.evaluate((element) => {
    const button = element as HTMLButtonElement
    button.click()
    button.click()
  })
}

function requestsEnding(api: MockApi, suffix: string, method?: string) {
  return api.requests.filter(
    (entry) => entry.path.endsWith(suffix) && (method === undefined || entry.method === method),
  )
}

function taskBody(request: MockRequest | undefined) {
  if (!request) throw Error('缺少创建任务请求')
  return JSON.parse(request.body) as Record<string, unknown>
}

test('重复点击只提交一次，503 重试复用同意图与授权，重复重查账本只读一次', async ({ page }) => {
  await withIntegration(page, async ({ origin, api }) => {
    let creates = 0
    api.set('taskCreate', () => {
      creates += 1
      return creates === 1
        ? { status: 503, json: { message: '任务服务短暂不可用，请重试' } }
        : { status: 201, json: taskAccepted }
    })
    let usageReads = 0
    const releaseUsage = deferred()
    api.set('usage', async () => {
      usageReads += 1
      if (usageReads === 1) return { status: 503, json: { message: '账本暂不可读' } }
      await releaseUsage.promise
      return { json: settledUsage }
    })
    await page.goto(origin + entryIc)
    await expect(page.getByTestId('integration-asset')).toHaveAttribute('data-asset-id', 'asset-project-one')
    await doubleNativeClick(page.getByTestId('integration-create-task'))
    await expect(page.getByTestId('integration-error')).toHaveAttribute(
      'data-error-kind',
      'service-unavailable',
    )
    expect(creates).toBe(1)
    const first = taskBody(requestsEnding(api, '/tasks', 'POST')[0])
    expect(first.intentKey).toMatch(/^intent-/u)
    expect(first).not.toHaveProperty('authorizationExpiresAt')
    expect((first.source as Record<string, unknown>).authorizationExpiresAt).toEqual(expect.any(String))

    await enter(page.getByTestId('integration-create-task'))
    await expect(page.getByTestId('integration-result')).toHaveAttribute('data-status', 'succeeded')
    await expect(page.getByTestId('integration-error')).toContainText('账本暂不可读')
    const posts = requestsEnding(api, '/tasks', 'POST')
    expect(posts).toHaveLength(2)
    const second = taskBody(posts[1])
    expect(second.intentKey).toBe(first.intentKey)
    expect((second.source as Record<string, unknown>).authorizationExpiresAt).toBe(
      (first.source as Record<string, unknown>).authorizationExpiresAt,
    )
    expect(requestsEnding(api, '/reconcile', 'POST')).toHaveLength(1)
    expect(usageReads).toBe(1)

    const retry = page.getByRole('button', { name: '重查账本' })
    await expect(retry).toBeEnabled()
    await doubleNativeClick(retry)
    releaseUsage.resolve()
    await expect(page.getByTestId('integration-ledger-count')).toHaveText('3')
    await expect(page.getByTestId('integration-error')).toHaveCount(0)
    expect(usageReads).toBe(2)
    expect(requestsEnding(api, '/reconcile', 'POST')).toHaveLength(1)
    expect(requestsEnding(api, '/tasks', 'POST')).toHaveLength(2)
    expect(api.requests.some((request) => request.path.includes('/books'))).toBe(false)
  })
})

test('创建成功但首次对账失败保留任务，恢复焦点后只重发对账', async ({ page }) => {
  await withIntegration(page, async ({ origin, api }) => {
    let reconciles = 0
    api.set('reconcile', () => {
      reconciles += 1
      return reconciles === 1
        ? { status: 503, json: { message: '对账服务短暂不可用' } }
        : { json: taskSucceeded }
    })
    await page.goto(origin + entryIc)
    await expect(page.getByTestId('integration-asset')).toBeVisible()
    await enter(page.getByTestId('integration-create-task'))
    const error = page.getByTestId('integration-error')
    await expect(error).toContainText('对账服务短暂不可用')
    const result = page.getByTestId('integration-result')
    await expect(result).toHaveAttribute('data-task-id', 'tsk-synth-1')
    await expect(result).toHaveAttribute('data-status', 'accepted')
    expect(requestsEnding(api, '/tasks', 'POST')).toHaveLength(1)
    expect(requestsEnding(api, '/reconcile', 'POST')).toHaveLength(1)
    await expect(page.getByTestId('integration-reconcile')).toBeFocused()

    await enter(page.getByTestId('integration-reconcile'))
    await expect(result).toHaveAttribute('data-status', 'succeeded')
    await expect(result).toHaveAttribute('data-ledger-count', '3')
    expect(requestsEnding(api, '/tasks', 'POST')).toHaveLength(1)
    expect(requestsEnding(api, '/reconcile', 'POST')).toHaveLength(2)
    await expect(error).toHaveCount(0)
  })
})

test('切换项目与工作台后中止旧请求，迟到回执不串写且不复用旧意图', async ({ page }) => {
  await withIntegration(page, async ({ origin, api }) => {
    const releaseOldCreate = deferred()
    let oldCreate: Record<string, unknown> | undefined
    const failed: string[] = []
    page.on('requestfailed', (request) => {
      if (request.url().includes('/projects/project-one/tasks')) failed.push(request.url())
    })
    api.set('taskCreate', async (request) => {
      if (request.path.includes('/projects/project-one/')) {
        oldCreate = taskBody(request)
        await releaseOldCreate.promise
        return { status: 503, json: { message: '迟到的项目一失败' } }
      }
      return { status: 201, json: taskAccepted }
    })
    await page.goto(origin + entryIc)
    await expect(page.getByTestId('integration-asset')).toHaveAttribute('data-asset-id', 'asset-project-one')
    await enter(page.getByTestId('integration-create-task'))
    await expect.poll(() => oldCreate?.intentKey).toEqual(expect.any(String))
    await page.goto(origin + entryCy)
    await expect(page.getByTestId('integration-asset')).toHaveAttribute('data-asset-id', 'asset-project-cy')
    releaseOldCreate.resolve()
    await page.waitForTimeout(150)
    await expect(page.getByTestId('integration-result')).toHaveAttribute('data-task-id', '')
    await expect(page.getByTestId('integration-error')).toHaveCount(0)
    expect(failed.length).toBeGreaterThan(0)
    expect(api.requests.some((request) => request.path.includes('/books'))).toBe(false)

    await enter(page.getByTestId('integration-create-task'))
    await expect(page.getByTestId('integration-result')).toHaveAttribute('data-status', 'succeeded')
    const creates = requestsEnding(api, '/tasks', 'POST')
    expect(creates).toHaveLength(2)
    const current = taskBody(creates.find((request) => request.path.includes('/projects/project-cy/')))
    expect(current.intentKey).not.toBe(oldCreate?.intentKey)
  })
})
