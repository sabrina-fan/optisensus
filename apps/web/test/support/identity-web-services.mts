import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import {
  provisionTestSpace,
  syntheticBatch,
  type RolePasswords,
  type TestSpace,
} from '../../../../infrastructure/database/src/index.mts'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import {
  freePort,
  startOnFreePort,
  startOnPort,
  type RunningProcess,
} from '../../../../tools/dev/services-harness.mts'
import {
  adminToken,
  apiEntry,
  identity,
  privatePem,
  publicPem,
  root,
  screenshotDir,
  sessionSecret,
  webDir,
  webEntry,
  type ProbeObservation,
} from './identity-fixtures.mts'
import { startPlatformSupport } from './identity-platform-stub.mts'

export type WebServices = {
  apiBase: string
  webBase: string
  platformUrl: string
  blocked: string[]
  apiOutput: () => string
  platformOutput?: () => string
  observations: ProbeObservation[]
  localPlatform: boolean
  close: () => Promise<void>
}

type StartedService = {
  process: RunningProcess
  base: string
}

function apiEnv(port: number, authUrl: string, platformUrl: string, webPort: number): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: authUrl,
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${webPort}`,
    OPTISENSUS_RESET_TOKEN_TTL_SECONDS: '2',
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_ISSUER: identity.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: identity.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: identity.clientId,
    OPTISENSUS_SERVICE_JWT_TENANT_ID: identity.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identity.ownerNamespace,
    OPTISENSUS_SERVICE_JWT_SCOPE: identity.scope,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
  }
}

function webEnv(port: number, apiBase: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    OPTISENSUS_WEB_HOST: '127.0.0.1',
    OPTISENSUS_WEB_PORT: String(port),
    OPTISENSUS_API_BASE_URL: apiBase,
  }
}

async function startApi(authUrl: string, platformUrl: string, webPort: number): Promise<StartedService> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, authUrl, platformUrl, webPort),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '业务 API',
  })
  return { process: started.running, base: `http://127.0.0.1:${started.port}` }
}

async function startWeb(webPort: number, apiBase: string): Promise<StartedService> {
  const running = await startOnPort(webPort, {
    args: [webEntry],
    cwd: webDir,
    env: (port) => webEnv(port, apiBase),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'Web',
  })
  return { process: running, base: `http://127.0.0.1:${webPort}` }
}

async function provisionAuth(container: TestPostgres): Promise<string> {
  const passwords: RolePasswords = createRolePasswords()
  const space: TestSpace = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    passwords,
    batch: syntheticBatch('web'),
  })
  const authUrl = space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL
  if (!authUrl) throw new Error('测试空间应提供认证数据库连接')
  return authUrl
}

async function cleanupStarted(
  web: StartedService | undefined,
  api: StartedService | undefined,
  platform: Awaited<ReturnType<typeof startPlatformSupport>>,
  container: TestPostgres,
): Promise<void> {
  await web?.process.stop().catch(() => undefined)
  await api?.process.stop().catch(() => undefined)
  await platform.close().catch(() => undefined)
  await container.stop().catch(() => undefined)
}

export async function startWebServices(): Promise<WebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const platform = await startPlatformSupport({ publicKeyPem: publicPem, identity })
  const container = await startTestPostgres()
  const authUrl = await provisionAuth(container)
  const webPort = await freePort()
  let api: StartedService | undefined
  let web: StartedService | undefined
  try {
    api = await startApi(authUrl, platform.url, webPort)
    web = await startWeb(webPort, api.base)
  } catch (error) {
    await cleanupStarted(web, api, platform, container)
    throw error
  }
  if (!api || !web) throw new Error('服务启动未完成')
  const blocked: string[] = []
  const realPlatform = platform.realProcess
  let closed = false
  return {
    apiBase: api.base,
    webBase: web.base,
    platformUrl: platform.url,
    blocked,
    apiOutput: () => api.process.output(),
    ...(realPlatform ? { platformOutput: () => realPlatform.output() } : {}),
    observations: platform.observations,
    localPlatform: platform.local,
    close: async () => {
      if (closed) return
      closed = true
      await cleanupStarted(web, api, platform, container)
    },
  }
}
