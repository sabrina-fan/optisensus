import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { startPlatformStub, type PlatformStub } from '../../../tools/dev/base-001-platform.mts'
import {
  startOnFreePort,
  startOnPort,
  type RunningProcess,
  type StartOptions,
} from '../../../tools/dev/services-harness.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const apiDir = resolve(root, 'apps/api')
const apiEntry = resolve(apiDir, 'dist/main.js')
const webDir = resolve(root, 'apps/web')
const webEntry = resolve(webDir, 'scripts/start.mts')
const screenshotDir = process.env.BASE001_SCREENSHOT_DIR
  ? resolve(root, process.env.BASE001_SCREENSHOT_DIR)
  : resolve(root, '.cache/base-001')
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type Services = {
  api: RunningProcess
  web: RunningProcess
  apiPort: number
  webPort: number
  apiBase: string
  webBase: string
}

type MockReply = { status: number; contentType: string; body: string }
type ExpectedFailure = { title: string; message: string; code: string }

const platformUnavailable: ExpectedFailure = {
  title: '中台服务不可用',
  message: '中台服务不可用，请稍后重试',
  code: 'PLATFORM_UNAVAILABLE',
}

const responseInvalid: ExpectedFailure = {
  title: '中台响应异常',
  message: '中台响应异常，请稍后重试',
  code: 'PLATFORM_RESPONSE_INVALID',
}

function apiOptions(stub: PlatformStub): StartOptions {
  return {
    args: [apiEntry],
    cwd: apiDir,
    env: (port) => ({
      ...process.env,
      NODE_ENV: 'production',
      OPTISENSUS_API_HOST: '127.0.0.1',
      OPTISENSUS_API_PORT: String(port),
      TC_PLATFORM_BASE_URL: stub.url,
      TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '业务 API',
  }
}

function webOptions(apiBase: string): StartOptions {
  return {
    args: [webEntry],
    cwd: webDir,
    env: (port) => ({
      ...process.env,
      NODE_ENV: 'production',
      OPTISENSUS_WEB_HOST: '127.0.0.1',
      OPTISENSUS_WEB_PORT: String(port),
      OPTISENSUS_API_BASE_URL: apiBase,
    }),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'Web',
  }
}

async function startServices(stub: PlatformStub): Promise<Services> {
  const apiStarted = await startOnFreePort(apiOptions(stub))
  const apiBase = `http://127.0.0.1:${apiStarted.port}`
  try {
    const webStarted = await startOnFreePort(webOptions(apiBase))
    return {
      api: apiStarted.running,
      web: webStarted.running,
      apiPort: apiStarted.port,
      webPort: webStarted.port,
      apiBase,
      webBase: `http://127.0.0.1:${webStarted.port}`,
    }
  } catch (error) {
    await apiStarted.running.stop().catch(() => undefined)
    throw error
  }
}

async function traceId(page: Page) {
  const value = (await page.getByTestId('trace-id').textContent())?.trim()
  expect(value, '页面应展示 traceId').toMatch(uuid)
  return value!
}

function assertCorrelated(stub: PlatformStub, since: number, expected: string | undefined) {
  const requests = stub.requests.slice(since)
  expect(requests.length, JSON.stringify(requests)).toBeGreaterThan(0)
  expect(requests.every((request) => request.method === 'GET' && request.path === '/ready')).toBe(true)
  expect(requests.at(-1)?.traceId).toBe(expected)
  return requests.length
}

async function assertState(page: Page, state: string, title: string) {
  await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', state, {
    timeout: 15000,
  })
  await expect(page.getByTestId('service-status')).toHaveText(title)
  await expect(page.getByTestId('retry-button')).toBeEnabled()
}

async function retry(page: Page, state: string, title: string) {
  await page.getByTestId('retry-button').click()
  await assertState(page, state, title)
}

async function screenshot(page: Page, name: string) {
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

async function blockExternal(page: Page, webBase: string, blocked: string[]) {
  const context = page.context()
  await context.route('**/*', (route) => {
    const origin = new URL(route.request().url()).origin
    if (origin === webBase) return route.continue()
    blocked.push(route.request().url())
    return route.abort('blockedbyclient')
  })
  await context.routeWebSocket(/^wss?:/i, async (socket) => {
    blocked.push(socket.url())
    await socket.close()
  })
}

async function assertReady(page: Page, stub: PlatformStub, since: number) {
  await expect(page.getByTestId('service-message')).toContainText('中台就绪')
  await expect(page.getByTestId('error-code')).toHaveCount(0)
  const trace = await traceId(page)
  assertCorrelated(stub, since, trace)
  return trace
}

async function assertWorker(page: Page, stub: PlatformStub, since: number, previous: string) {
  await expect(page.getByTestId('service-message')).toHaveText('执行进程未就绪')
  await expect(page.getByTestId('error-code')).toHaveText('WORKER_NOT_READY')
  const trace = await traceId(page)
  expect(trace).not.toBe(previous)
  assertCorrelated(stub, since, trace)
  return trace
}

async function assertUnavailable(page: Page, stub: PlatformStub, since: number, previous: string) {
  await expect(page.getByTestId('service-message')).toHaveText('中台服务不可用，请稍后重试')
  await expect(page.getByTestId('error-code')).toHaveText('PLATFORM_UNAVAILABLE')
  const trace = await traceId(page)
  expect(trace).not.toBe(previous)
  expect(stub.requests.length, '中断期间浏览器不应直连中台').toBe(since)
  return trace
}

async function assertSafeUnavailable(page: Page) {
  await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'unavailable')
  await expect(page.getByTestId('service-status')).not.toHaveText('服务正常')
  await expect(page.getByTestId('service-message')).toBeVisible()
  await expect(page.getByTestId('service-message')).not.toBeEmpty()
  await expect(page.getByRole('heading', { name: '两仓服务就绪检查' })).toBeVisible()
  await expect(page.getByTestId('retry-button')).toBeEnabled()
}

async function assertUnavailableState(page: Page, expected: ExpectedFailure) {
  await assertState(page, 'unavailable', expected.title)
  await expect(page.getByTestId('service-message')).toHaveText(expected.message)
  await expect(page.getByTestId('error-code')).toHaveText(expected.code)
}

async function assertBusinessUnavailable(page: Page, stub: PlatformStub, since: number, previous: string) {
  await assertUnavailableState(page, {
    title: '业务服务不可用',
    message: '业务服务不可用，请稍后重试',
    code: 'BUSINESS_API_UNAVAILABLE',
  })
  const trace = await traceId(page)
  expect(trace).not.toBe(previous)
  expect(stub.requests.length, '业务 API 停机期间不应访问中台').toBe(since)
  return trace
}

async function assertPlatformError(
  page: Page,
  stub: PlatformStub,
  since: number,
  previous: string,
  expected: ExpectedFailure,
) {
  await assertUnavailableState(page, expected)
  const trace = await traceId(page)
  expect(trace).not.toBe(previous)
  assertCorrelated(stub, since, trace)
  return trace
}

const malformedCases: MockReply[] = [
  {
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({
      status: 'unavailable',
      workerReady: false,
      traceId: '11111111-1111-4111-8111-111111111111',
      code: 'PLATFORM_UNAVAILABLE',
      message: { detail: 'bad' },
      retryable: true,
      service: 'optisensus-api',
    }),
  },
  {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      status: 'unavailable',
      workerReady: false,
      traceId: '22222222-2222-4222-8222-222222222222',
    }),
  },
  {
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({
      status: 'unavailable',
      workerReady: false,
      traceId: '33333333-3333-4333-8333-333333333333',
    }),
  },
  { status: 500, contentType: 'text/plain', body: 'Internal Error' },
]

test('网页经业务 API 检查中台就绪，展示中断、Worker 不可用与恢复后的重试结果', async ({ page }, info) => {
  await mkdir(screenshotDir, { recursive: true })
  const stub = await startPlatformStub()
  let services: Services | undefined
  try {
    services = await startServices(stub)
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await page.goto(`${services.webBase}/`, { waitUntil: 'networkidle' })

    await assertState(page, 'ready', '服务正常')
    const readyTrace = await assertReady(page, stub, 0)
    await screenshot(page, 'ready.png')

    stub.setMode('worker-unavailable')
    const workerFrom = stub.requests.length
    await retry(page, 'not_ready', '执行进程未就绪')
    const workerTrace = await assertWorker(page, stub, workerFrom, readyTrace)
    await screenshot(page, 'worker-unavailable.png')

    const outageFrom = stub.requests.length
    await stub.stop()
    await retry(page, 'unavailable', '中台服务不可用')
    const outageTrace = await assertUnavailable(page, stub, outageFrom, workerTrace)
    await screenshot(page, 'unavailable.png')

    stub.setMode('ready')
    await stub.start()
    const recoveryFrom = stub.requests.length
    await retry(page, 'ready', '服务正常')
    const recoveredTrace = await assertReady(page, stub, recoveryFrom)
    expect(recoveredTrace).not.toBe(outageTrace)
    await screenshot(page, 'recovered.png')

    expect(blocked, `浏览器只允许访问 ${services.webBase}`).toEqual([])
    await info.attach('blocked', { body: JSON.stringify(blocked), contentType: 'application/json' })
  } finally {
    await services?.web.stop().catch(() => undefined)
    await services?.api.stop().catch(() => undefined)
    await stub.stop()
  }
})

test('页面加载、异常、无 code 与非法载荷不会误报就绪或崩溃', async ({ page }) => {
  const stub = await startPlatformStub()
  let services: Services | undefined
  const reply: { current: MockReply } = {
    current: {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'ready', workerReady: true }),
    },
  }
  const control: { release?: () => void } = {}
  const gate = new Promise<void>((resolve) => {
    control.release = resolve
  })
  try {
    services = await startServices(stub)
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await page.route('**/api/status', async (route) => {
      await gate
      await route.fulfill(reply.current)
    })
    await page.goto(`${services.webBase}/`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'loading')
    control.release?.()
    await assertSafeUnavailable(page)

    for (const next of malformedCases) {
      reply.current = next
      await page.getByTestId('retry-button').click()
      await assertSafeUnavailable(page)
    }
    expect(blocked).toEqual([])
  } finally {
    await services?.web.stop().catch(() => undefined)
    await services?.api.stop().catch(() => undefined)
    await stub.stop()
  }
})

test('业务 API 停机、中台超时与异常响应均安全不可用，并可恢复', async ({ page }) => {
  await mkdir(screenshotDir, { recursive: true })
  const stub = await startPlatformStub()
  let services: Services | undefined
  try {
    services = await startServices(stub)
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await page.goto(`${services.webBase}/`, { waitUntil: 'networkidle' })
    await assertState(page, 'ready', '服务正常')
    let current = await assertReady(page, stub, 0)

    const downFrom = stub.requests.length
    await services.api.stop()
    await retry(page, 'unavailable', '业务服务不可用')
    current = await assertBusinessUnavailable(page, stub, downFrom, current)
    await screenshot(page, 'business-api-unavailable.png')

    const restartFrom = stub.requests.length
    services.api = await startOnPort(services.apiPort, apiOptions(stub))
    await retry(page, 'ready', '服务正常')
    current = await assertReady(page, stub, restartFrom)

    stub.setMode('timeout')
    const timeoutFrom = stub.requests.length
    await retry(page, 'unavailable', '中台服务不可用')
    current = await assertPlatformError(page, stub, timeoutFrom, current, platformUnavailable)

    stub.setMode('invalid-trace')
    const invalidFrom = stub.requests.length
    await retry(page, 'unavailable', '中台响应异常')
    current = await assertPlatformError(page, stub, invalidFrom, current, responseInvalid)
    await screenshot(page, 'platform-response-invalid.png')

    stub.setMode('ready')
    const recoveredFrom = stub.requests.length
    await retry(page, 'ready', '服务正常')
    await assertReady(page, stub, recoveredFrom)
    expect(blocked).toEqual([])
  } finally {
    await services?.web.stop().catch(() => undefined)
    await services?.api.stop().catch(() => undefined)
    await stub.stop()
  }
})
