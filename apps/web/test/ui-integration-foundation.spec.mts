import { expect, test, type Locator, type Page, type Route } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { freePort, startOnPort } from '../../../tools/dev/services-harness.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { root, webDir, webEntry } from './support/identity-fixtures.mts'

test.use({ trace: 'off', viewport: { width: 1440, height: 900 } })

type Reply = { status?: number; json?: unknown; body?: string; contentType?: string; delayMs?: number }
type ReplySequence = Reply | Reply[]
type ApiRequest = { method: string; path: string; body: string }
type SequenceKey = 'identity' | 'workspaces' | 'assets' | 'assetDetail' | 'taskCreate' | 'reconcile' | 'usage'
type SyntheticApi = Record<SequenceKey, ReplySequence> & {
  base: string
  requests: ApiRequest[]
  close: () => Promise<void>
}

const evidenceDir = resolve(
  root,
  process.env.INTEGRATION_FOUNDATION_EVIDENCE ?? '.cache/integration-foundation-1229/after',
)
mkdirSync(evidenceDir, { recursive: true })

const entryPath = '/workbench/integration?workspaceId=ws-synth&workbench=ic&projectId=project-one'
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
          entitlementId: 'ent-synth-1',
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
function taskPayload(status: string, progress: number, executionId: string | null, usageId: string | null) {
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
const taskAccepted = taskPayload('accepted', 0, null, null)
const taskSucceeded = taskPayload('succeeded', 100, 'exec-synth-1', 'usage-synth-1')
const emptyUsage = {
  status: 'ok',
  totals: { limitAmount: 0, reservedAmount: 0, settledAmount: 0, reversedAmount: 0, availableAmount: 0 },
  counts: { accounts: 0, reservations: 0, ledgerEntries: 0 },
  accounts: [],
  reservations: [],
  ledgerEntries: [],
}

const ROUTES: readonly [SequenceKey, RegExp][] = [
  ['identity', /^GET \/v1\/workbench$/u],
  ['workspaces', /^GET \/v1\/workbench\/workbenches$/u],
  ['assets', /^GET .*\/projects\/[^/]+\/assets$/u],
  ['assetDetail', /^GET .*\/assets\/[^/]+$/u],
  ['taskCreate', /^POST .*\/projects\/[^/]+\/tasks$/u],
  ['reconcile', /^POST .*\/tasks\/[^/]+\/reconcile$/u],
  ['usage', /^GET .*\/usage\/summary$/u],
]

function nextReply(sequence: ReplySequence): Reply {
  if (!Array.isArray(sequence)) return sequence
  if (sequence.length > 1) return sequence.shift() ?? { status: 500 }
  return sequence[0] ?? { status: 500, json: { message: '合成服务响应序列已耗尽' } }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

async function sendReply(response: ServerResponse, reply: Reply) {
  if (reply.delayMs) await delay(reply.delayMs, undefined, { ref: false })
  if (response.destroyed) return
  response.statusCode = reply.status ?? 200
  response.setHeader('Content-Type', reply.contentType ?? 'application/json; charset=utf-8')
  response.end(reply.json === undefined ? (reply.body ?? '') : JSON.stringify(reply.json))
}

async function startSyntheticApi(
  initial: Partial<Record<SequenceKey, ReplySequence>> = {},
): Promise<SyntheticApi> {
  const requests: ApiRequest[] = []
  let api: SyntheticApi
  async function handleRequest(request: IncomingMessage, response: ServerResponse) {
    const body = await readBody(request)
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    const method = request.method ?? 'GET'
    requests.push({ method, path, body })
    if (method === 'GET' && path === '/api/auth/get-session')
      return sendReply(response, { json: { user: { email: user.email, mustChangePassword: true } } })
    const key = ROUTES.find(([, pattern]) => pattern.test(`${method} ${path}`))?.[0]
    const sequence = key ? api[key] : undefined
    const reply = sequence ? nextReply(sequence) : { status: 404, json: { message: '未配置合成路由' } }
    return sendReply(response, reply)
  }
  const server = createServer((request, response) => {
    void handleRequest(request, response)
  })
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('合成服务未绑定本机端口')
  api = {
    base: `http://127.0.0.1:${address.port}`,
    requests,
    identity: { json: { status: 'ok', user } },
    workspaces: { json: workspacesPayload },
    assets: { json: { status: 'ok', assets: [asset] } },
    assetDetail: { json: { status: 'ok', asset: { ...asset, versions: [version], reference: null } } },
    taskCreate: { status: 201, json: taskAccepted },
    reconcile: { json: taskSucceeded },
    usage: { json: emptyUsage },
    close: () =>
      new Promise<void>((resolveClose) => {
        server.close(() => resolveClose())
        server.closeAllConnections()
      }),
    ...initial,
  }
  return api
}

async function openIntegration(page: Page, apiBase: string) {
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const blocked: string[] = []
  await blockExternal(page, origin, blocked)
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
    label: 'UI integration foundation',
  })
  return { origin, web, blocked }
}

async function withIntegration(
  page: Page,
  initial: Partial<Record<SequenceKey, ReplySequence>>,
  run: (api: SyntheticApi, session: Awaited<ReturnType<typeof openIntegration>>) => Promise<void>,
) {
  const api = await startSyntheticApi(initial)
  const session = await openIntegration(page, api.base)
  try {
    await run(api, session)
    expect(session.blocked).toEqual([])
  } finally {
    await session.web.stop()
    await api.close()
  }
}

async function capture(page: Page, name: string) {
  await page.screenshot({ path: resolve(evidenceDir, `${name}.png`), fullPage: true, animations: 'disabled' })
}

async function captureMatrix(page: Page, name: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect(overflow, `${name}-${width}-${colorScheme}`).toBeLessThanOrEqual(0)
      await capture(page, `${name}-${width}-${colorScheme}`)
    }
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1440, height: 900 })
}

async function enter(control: Locator) {
  await control.focus()
  await expect(control).toBeFocused()
  await control.press('Enter')
}

function pathSuffix(api: SyntheticApi, suffix: string, method?: string) {
  return api.requests.filter(
    (entry) => entry.path.endsWith(suffix) && (method === undefined || entry.method === method),
  )
}

function parseTaskBody(entry: ApiRequest | undefined) {
  if (!entry) throw Error('缺少创建任务请求')
  return JSON.parse(entry.body) as Record<string, unknown>
}

test('首败：服务端超时应区分为超时，并可在原地址重试恢复', async ({ page }) => {
  await withIntegration(
    page,
    { identity: [{ delayMs: 5500, json: { status: 'ok', user } }, { json: { status: 'ok', user } }] },
    async (api, session) => {
      await page.goto(session.origin + entryPath)
      const unavailable = page.getByTestId('integration-unavailable')
      await expect(unavailable).toBeVisible({ timeout: 12000 })
      await expect(unavailable).toHaveAttribute('data-error-kind', 'timeout')
      await expect(unavailable).not.toContainText('业务服务暂不可用')
      await expect(unavailable).toContainText('超时')
      await captureMatrix(page, 'page-timeout')
      const retry = page.getByTestId('integration-retry')
      await expect(retry).toHaveAttribute('href', entryPath)
      await expect(page.getByTestId('back-to-workbench')).toHaveAttribute('href', '/workbench')
      await enter(retry)
      await expect(page.getByTestId('integration-page')).toHaveAttribute('data-state', 'ready')
      await expect(page.getByTestId('integration-asset')).toContainText('合成样片')
      expect(pathSuffix(api, '/v1/workbench')).toHaveLength(2)
    },
  )
})

test('页面级失败区分真实 503、响应解析失败、无权与登录改密跳转', async ({ page }) => {
  await withIntegration(page, {}, async (api, session) => {
    api.workspaces = [
      {
        status: 503,
        json: { code: 'WORKBENCH_DATABASE_NOT_CONFIGURED', message: '业务服务数据库未配置，请稍后重试' },
      },
      { json: workspacesPayload },
    ]
    await page.goto(session.origin + entryPath)
    const unavailable = page.getByTestId('integration-unavailable')
    await expect(unavailable).toHaveAttribute('data-error-kind', 'service-unavailable')
    await expect(unavailable).toContainText('业务服务数据库未配置，请稍后重试')
    await expect(page.getByTestId('integration-retry')).toHaveAttribute('href', entryPath)
    await expect(page.getByTestId('back-to-workbench')).toHaveAttribute('href', '/workbench')
    await captureMatrix(page, 'page-service-error')
    await page.getByTestId('integration-retry').click()
    await expect(page.getByTestId('integration-page')).toHaveAttribute('data-state', 'ready')
    await expect(page.getByTestId('integration-asset')).toBeVisible()
    expect(pathSuffix(api, '/v1/workbench/workbenches')).toHaveLength(2)

    api.identity = { status: 200, body: '<html>unexpected</html>', contentType: 'text/html' }
    await page.goto(session.origin + entryPath)
    await expect(unavailable).toHaveAttribute('data-error-kind', 'invalid-response')
    await expect(unavailable).toContainText('业务响应异常')
    await capture(page, 'page-invalid-response')

    api.identity = { status: 202, json: { status: 'ok', user } }
    await page.goto(session.origin + entryPath)
    await expect(unavailable).toHaveAttribute('data-error-kind', 'invalid-response')
    api.identity = { json: { status: 'ok', user } }
    api.workspaces = { status: 403, json: { code: 'FORBIDDEN', message: '当前账号无权访问该工作空间' } }
    await page.goto(session.origin + entryPath)
    await expect(unavailable).toHaveAttribute('data-error-kind', 'forbidden')
    await expect(unavailable).toContainText('当前账号无权访问该工作空间')
    await captureMatrix(page, 'page-forbidden')

    api.workspaces = { json: workspacesPayload }
    await page.getByTestId('integration-retry').click()
    await expect(page.getByTestId('integration-page')).toHaveAttribute('data-state', 'ready')
    api.identity = { status: 401, json: { message: '未登录' } }
    await page.goto(session.origin + entryPath)
    await expect(page).toHaveURL(session.origin + '/login')
    api.identity = {
      status: 403,
      json: { code: 'PASSWORD_CHANGE_REQUIRED', message: '请先修改密码' },
    }
    await page.goto(session.origin + entryPath)
    await expect(page).toHaveURL(session.origin + '/change-password')
    await expect(page.getByTestId('change-password-page')).toBeVisible()
  })
})

test('样片加载、空态、真实 503、解析失败与读取重试恢复焦点', async ({ page }) => {
  await withIntegration(page, {}, async (api, session) => {
    let releaseAssets: (() => void) | undefined
    const gate = new Promise<void>((resolveGate) => {
      releaseAssets = resolveGate
    })
    const handler = async (route: Route) => {
      await gate
      await route.continue()
    }
    await page.route('**/api/workbench/**/assets', handler)
    api.assets = { json: { status: 'ok', assets: [] } }
    await page.goto(session.origin + entryPath)
    await expect(page.getByTestId('integration-asset-loading')).toBeVisible()
    await captureMatrix(page, 'asset-loading')
    releaseAssets?.()
    await expect(page.getByTestId('integration-asset-empty')).toBeVisible()
    await page.unroute('**/api/workbench/**/assets', handler)
    await expect(page.getByTestId('integration-create-task')).toBeDisabled()
    await expect(page.getByTestId('integration-reconcile')).toBeDisabled()
    await captureMatrix(page, 'asset-empty')
    expect(pathSuffix(api, '/tasks', 'POST')).toHaveLength(0)

    api.assets = [
      { status: 503, body: 'Service Unavailable', contentType: 'text/plain' },
      { json: { status: 'ok', assets: [asset] } },
    ]
    await page.goto(session.origin + entryPath)
    const assetError = page.getByTestId('integration-asset-error')
    await expect(assetError).toHaveAttribute('data-error-kind', 'service-unavailable')
    await expect(assetError).toContainText('业务服务暂不可用，请稍后重试')
    await expect(page.getByTestId('integration-asset-back')).toHaveAttribute('href', '/workbench')
    await expect(page.getByTestId('integration-create-task')).toBeDisabled()
    await captureMatrix(page, 'asset-service-error')

    const beforeRetry = api.requests.length
    await enter(page.getByTestId('integration-asset-retry'))
    await expect(page.getByTestId('integration-asset')).toHaveAttribute('data-asset-id', 'asset-synth-1')
    await expect(page.getByTestId('integration-asset-section')).toBeFocused()
    const retryRequests = api.requests.slice(beforeRetry)
    expect(retryRequests.filter((entry) => entry.path.endsWith('/assets'))).toHaveLength(1)
    expect(retryRequests.filter((entry) => entry.path.endsWith('/asset-synth-1'))).toHaveLength(1)
    expect(retryRequests).toHaveLength(2)
    expect(retryRequests.filter((entry) => entry.method === 'POST')).toHaveLength(0)

    api.assets = { json: { status: 'ok', assets: 'not-an-array' } }
    await page.goto(session.origin + entryPath)
    await expect(assetError).toHaveAttribute('data-error-kind', 'invalid-response')
    await expect(assetError).toContainText('样片列表响应异常')
    api.assets = { json: { status: 'ok', assets: [asset] } }
    await enter(page.getByTestId('integration-asset-retry'))
    await expect(page.getByTestId('integration-asset')).toBeVisible()
  })
})

test('客户端读写超时按超时分类，不混作服务可用并可原址重试', async ({ page }) => {
  await withIntegration(
    page,
    { assets: [{ delayMs: 6000, json: { status: 'ok', assets: [asset] } }] },
    async (api, session) => {
      await page.goto(session.origin + entryPath)
      const assetError = page.getByTestId('integration-asset-error')
      await expect(assetError).toHaveAttribute('data-error-kind', 'timeout', { timeout: 9000 })
      await expect(assetError).toContainText('请求超时')
      await expect(assetError).not.toContainText('业务服务暂不可用')
      await captureMatrix(page, 'asset-timeout')

      api.assets = { json: { status: 'ok', assets: [asset] } }
      await enter(page.getByTestId('integration-asset-retry'))
      await expect(page.getByTestId('integration-asset')).toHaveAttribute('data-asset-id', 'asset-synth-1')
      await expect(page.getByTestId('integration-asset-section')).toBeFocused()

      api.taskCreate = { delayMs: 6000, status: 201, json: taskAccepted }
      await enter(page.getByTestId('integration-create-task'))
      const taskError = page.getByTestId('integration-error')
      await expect(taskError).toHaveAttribute('data-error-kind', 'timeout', { timeout: 9000 })
      await expect(taskError).toContainText('请求超时')
      const result = page.getByTestId('integration-result')
      await expect(result).toHaveAttribute('data-task-id', '')
      const timedOutPosts = pathSuffix(api, '/tasks', 'POST')
      expect(timedOutPosts).toHaveLength(1)
      const timedOutBody = parseTaskBody(timedOutPosts[0])

      api.taskCreate = { status: 201, json: taskAccepted }
      await enter(page.getByTestId('integration-create-task'))
      await expect(result).toHaveAttribute('data-status', 'succeeded')
      const retriedPosts = pathSuffix(api, '/tasks', 'POST')
      expect(retriedPosts).toHaveLength(2)
      const retriedBody = parseTaskBody(retriedPosts[1])
      expect(retriedBody.intentKey).toBe(timedOutBody.intentKey)
      expect((retriedBody.source as Record<string, unknown>).authorizationExpiresAt).toBe(
        (timedOutBody.source as Record<string, unknown>).authorizationExpiresAt,
      )
    },
  )
})
