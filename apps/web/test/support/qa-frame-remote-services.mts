import { budgetEntitlementId } from './model-budget-web-api.mts'
import { bindWebApi } from './platform-admin-web.ts'
import { randomBytes } from 'node:crypto'
import { connect, createServer, type AddressInfo, type Socket } from 'node:net'
import { networkInterfaces } from 'node:os'
import {
  provisionTestSpace,
  syntheticBatch,
  type TestSpace,
} from '../../../../infrastructure/database/src/index.mts'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { freePort, startOnPort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { adminToken, apiEntry, root, sessionSecret, webDir, webEntry } from './identity-fixtures.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
  type ProjectView,
  type SessionAccount,
} from './permissions-web-api.mts'
import {
  loadQaFrameRemoteIdentity,
  qaFrameServiceJwtEnv,
  REMOTE_PLATFORM_BASE_URL,
  type QaFrameRemoteIdentity,
} from './qa-frame-remote-identity.mts'
import { startQaFrameRemoteProxy, type QaFrameRemoteProxy } from './qa-frame-remote-proxy.mts'
import { createQaFrameRemotePlatform, type QaFrameRemotePlatform } from './qa-frame-remote-platform.mts'

const QA_FRAME_REMOTE_MODEL = 'frame-model-studio'
const QA_FRAME_REMOTE_FEE = 'provider_fee_micros'
const QA_FRAME_REMOTE_DURATION = 'compute_ms'

export type QaFrameRemoteServices = {
  readonly apiBase: string
  readonly webBase: string
  readonly apiPort: number
  readonly webPort: number
  readonly proxy: QaFrameRemoteProxy
  readonly remote: QaFrameRemotePlatform
  readonly identity: QaFrameRemoteIdentity
  readonly account: SessionAccount
  readonly workspaceId: string
  readonly namespace: string
  readonly project: ProjectView
  readonly upstreamBaseUrl: string
  api: (
    path: string,
    options?: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> },
  ) => Promise<{ status: number; text: string; body: Record<string, unknown>; headers: Headers }>
  jobApiPath: (projectId: string) => string
  usageSummary: (projectId: string, taskId?: string) => Promise<Record<string, unknown>>
  restartApi: () => Promise<void>
  close: () => Promise<void>
}

type Resources = {
  proxy?: QaFrameRemoteProxy
  container?: TestPostgres
  api?: RunningProcess
  web?: RunningProcess
}

type Ready = {
  proxy: QaFrameRemoteProxy
  container: TestPostgres
  space: TestSpace
  api: RunningProcess
  web: RunningProcess
  apiBase: string
  webBase: string
  apiPort: number
  webPort: number
  identity: QaFrameRemoteIdentity
  account: SessionAccount
  workspaceId: string
  namespace: string
  project: ProjectView
  assetsDatabaseUrl: string
  remote: QaFrameRemotePlatform
}

function databaseName(): string {
  return `optisensus_test_qaframeremote_${randomBytes(5).toString('hex')}`
}

function parseJsonObject(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // 非 JSON 响应按空对象处理。
  }
  return {}
}

function apiEnvOf(
  port: number,
  space: TestSpace,
  proxyUrl: string,
  webPort: number,
  identity: QaFrameRemoteIdentity,
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...space.runtimeEnv,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: proxyUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '10000',
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_COOKIE_SECURE: 'false',
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${webPort}`,
    OPTISENSUS_FRAME_PREVIEW_TTL_SECONDS: process.env.QA_FRAME_PREVIEW_TTL_SECONDS ?? '60',
    ...qaFrameServiceJwtEnv(identity),
  }
}

function webEnvOf(port: number, apiBase: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    OPTISENSUS_WEB_HOST: '127.0.0.1',
    OPTISENSUS_WEB_PORT: String(port),
    OPTISENSUS_API_BASE_URL: apiBase,
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${port}`,
  }
}

async function startApiAt(
  port: number,
  space: TestSpace,
  proxyUrl: string,
  webPort: number,
  identity: QaFrameRemoteIdentity,
): Promise<RunningProcess> {
  const api = await startOnPort(port, {
    args: [apiEntry],
    cwd: root,
    env: (apiPort) => apiEnvOf(apiPort, space, proxyUrl, webPort, identity),
    health: (apiPort) => `http://127.0.0.1:${apiPort}/health`,
    label: 'QA-FRAME 远端业务 API',
  })
  bindWebApi(port, api.child)
  return api
}

async function startWebAt(port: number, apiBase: string): Promise<RunningProcess> {
  return startOnPort(port, {
    args: [webEntry],
    cwd: webDir,
    env: (webPort) => webEnvOf(webPort, apiBase),
    health: (webPort) => `http://127.0.0.1:${webPort}/api/health`,
    label: 'QA-FRAME 远端 Web',
  })
}

async function configureBudget(apiBase: string, account: SessionAccount, workspaceId: string): Promise<void> {
  const base = `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/usage`
  const entitlementId = await budgetEntitlementId(apiBase, account.cookie, workspaceId, 'cy')
  for (const [unit, limitAmount] of [
    [QA_FRAME_REMOTE_FEE, 10_000_000],
    [QA_FRAME_REMOTE_DURATION, 10_000_000],
  ] as const) {
    const response = await permissionApiRequest(apiBase, `${base}/budgets`, {
      method: 'PUT',
      cookie: account.cookie,
      body: { entitlementId, userId: account.userId, model: QA_FRAME_REMOTE_MODEL, unit, limitAmount },
    })
    if (response.status !== 200) throw new Error(`远端 QA 预算配置失败: ${response.status} ${response.text}`)
  }
  const rule = await permissionApiRequest(apiBase, `${base}/pricing-rules`, {
    method: 'POST',
    cookie: account.cookie,
    body: {
      entitlementId,
      taskKind: 'clip_frame',
      model: QA_FRAME_REMOTE_MODEL,
      terms: [
        { unit: QA_FRAME_REMOTE_FEE, estimateAmount: 300, multiplierNumerator: 1, multiplierDenominator: 1 },
        {
          unit: QA_FRAME_REMOTE_DURATION,
          estimateAmount: 1000,
          multiplierNumerator: 1,
          multiplierDenominator: 1,
        },
      ],
    },
  })
  if (rule.status !== 201) throw new Error(`远端 QA 定价规则配置失败: ${rule.status} ${rule.text}`)
}

async function bootstrapAccount(
  apiBase: string,
  identity: QaFrameRemoteIdentity,
  assetsDatabaseUrl: string,
): Promise<{
  account: SessionAccount
  workspaceId: string
  namespace: string
  project: ProjectView
  assetsDatabaseUrl: string
  remote: QaFrameRemotePlatform
}> {
  const suffix = Date.now().toString(36)
  const account = await createSessionAccount(
    apiBase,
    `qa-frame-remote-${suffix}@example.test`,
    'QA-FRAME 远端合成用户',
  )
  const workspaceId = await createWorkspace(apiBase, account.email, 'QA-FRAME 远端合成空间')
  const namespace = await grantEntitlement(apiBase, account.cookie, workspaceId, 'cy')
  const project = await createProject(apiBase, account.cookie, workspaceId, 'cy', 'QA-FRAME 远端取帧项目')
  await configureBudget(apiBase, account, workspaceId)
  const remote = createQaFrameRemotePlatform({
    baseUrl: REMOTE_PLATFORM_BASE_URL,
    identity,
    ownerNamespace: namespace,
    actorId: account.userId,
  })
  return { account, workspaceId, namespace, project, assetsDatabaseUrl, remote }
}

function createApiCall(apiBase: string) {
  return async (
    path: string,
    options: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
  ) => {
    const headers: Record<string, string> = { Accept: 'application/json', ...options.headers }
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    if (options.cookie !== undefined) headers.Cookie = options.cookie
    const response = await fetch(`${apiBase}${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    })
    const text = await response.text()
    return {
      status: response.status,
      text,
      body: parseJsonObject(text),
      headers: response.headers,
    }
  }
}

function createServices(ready: Ready): QaFrameRemoteServices {
  const apiCall = createApiCall(ready.apiBase)
  const jobApiPath = (projectId: string): string =>
    `/v1/workbench/workspaces/${encodeURIComponent(ready.workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/frame-jobs`
  let running = ready.api
  return {
    apiBase: ready.apiBase,
    webBase: ready.webBase,
    apiPort: ready.apiPort,
    webPort: ready.webPort,
    proxy: ready.proxy,
    remote: ready.remote,
    identity: ready.identity,
    account: ready.account,
    workspaceId: ready.workspaceId,
    namespace: ready.namespace,
    project: ready.project,
    upstreamBaseUrl: REMOTE_PLATFORM_BASE_URL,
    api: apiCall,
    jobApiPath,
    usageSummary: async (projectId, taskId) => {
      const query = taskId === undefined ? '' : `?taskId=${encodeURIComponent(taskId)}`
      const response = await apiCall(
        `/v1/workbench/workspaces/${encodeURIComponent(ready.workspaceId)}/workbenches/cy/usage/summary${query}`,
        { cookie: ready.account.cookie },
      )
      if (response.status !== 200) throw new Error(`账本读取失败: ${response.status} ${response.text}`)
      return response.body
    },
    restartApi: async () => {
      await running.stop()
      running = await startApiAt(ready.apiPort, ready.space, ready.proxy.url, ready.webPort, ready.identity)
    },
    close: async () => {
      await running.stop().catch(() => undefined)
      await ready.web.stop().catch(() => undefined)
      await ready.proxy.close().catch(() => undefined)
      await ready.container.stop().catch(() => undefined)
    },
  }
}

function closeResources(res: Resources): Promise<void> {
  return (async () => {
    await res.web?.stop().catch(() => undefined)
    await res.api?.stop().catch(() => undefined)
    await res.proxy?.close().catch(() => undefined)
    await res.container?.stop().catch(() => undefined)
  })()
}

export async function startQaFrameRemoteServices(): Promise<QaFrameRemoteServices> {
  const res: Resources = {}
  try {
    const identity = await loadQaFrameRemoteIdentity()
    const proxy = await startQaFrameRemoteProxy(REMOTE_PLATFORM_BASE_URL)
    res.proxy = proxy
    const container = await startTestPostgres()
    res.container = container
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: databaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('qaframeremote'),
    })
    const webPort = await freePort()
    const apiPort = await freePort()
    const api = await startApiAt(apiPort, space, proxy.url, webPort, identity)
    res.api = api
    const apiBase = `http://127.0.0.1:${apiPort}`
    const web = await startWebAt(webPort, apiBase)
    res.web = web
    const webBase = `http://127.0.0.1:${webPort}`
    const bootstrap = await bootstrapAccount(
      apiBase,
      identity,
      space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL ?? '',
    )
    return createServices({
      proxy,
      container,
      space,
      api,
      web,
      apiBase,
      webBase,
      apiPort,
      webPort,
      identity,
      ...bootstrap,
    })
  } catch (error) {
    await closeResources(res)
    throw error
  }
}

function localIpv4(): string {
  const interfaces = networkInterfaces()
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && entry.address.startsWith('100.')) {
        return entry.address
      }
    }
  }
  throw new Error('未找到可用于 Windows 测试机的 Tailscale IPv4 地址')
}

function forwardServer(
  targetPort: number,
): Promise<{ server: ReturnType<typeof createServer>; port: number; sockets: Set<Socket> }> {
  return new Promise((resolve, reject) => {
    const sockets = new Set<Socket>()
    const server = createServer((client) => {
      const upstream = connect(targetPort, '127.0.0.1')
      sockets.add(client)
      sockets.add(upstream)
      client.pipe(upstream)
      upstream.pipe(client)
      const finish = (): void => {
        client.destroy()
        upstream.destroy()
        sockets.delete(client)
        sockets.delete(upstream)
      }
      client.on('error', finish)
      upstream.on('error', finish)
      client.on('close', finish)
      upstream.on('close', finish)
    })
    server.once('error', reject)
    server.listen(0, '0.0.0.0', () => {
      const address = server.address() as AddressInfo
      resolve({ server, port: address.port, sockets })
    })
  })
}

export async function startQaFrameWindowsForward(webPort: number): Promise<{
  readonly host: string
  readonly port: number
  readonly close: () => Promise<void>
}> {
  const host = localIpv4()
  const { server, port, sockets } = await forwardServer(webPort)
  return {
    host,
    port,
    close: async () => {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
