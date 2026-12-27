import { bindWebApi } from './platform-admin-web.ts'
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
  root,
  screenshotDir,
  sessionSecret,
  webDir,
  webEntry,
  type ProbeObservation,
} from './identity-fixtures.mts'
import {
  startWebPlatformCombined,
  type WebPlatformOptions,
  type WebPlatformSupport,
} from './web-platform-combined.mts'

export type WebServices = {
  apiBase: string
  webBase: string
  identityUrl: string
  platformUrl: string
  assets: WebPlatformSupport['assets']
  simulator: WebPlatformSupport['simulator']
  modelSimulator: WebPlatformSupport['modelSimulator']
  assetsDatabaseUrl: string
  canvasDatabaseUrl: string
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

export type WebServicesOptions = WebPlatformOptions & {
  readonly apiEnv?: Record<string, string | undefined>
}

type DatabaseUrls = {
  authUrl: string
  identityUrl: string
  projectUrl: string
  assetsUrl: string
  canvasUrl: string
  deliveryUrl: string
  templatesUrl: string
  galleryUrl: string
}

function apiEnv(
  port: number,
  databases: DatabaseUrls,
  platformUrl: string,
  webPort: number,
  extraEnv: Record<string, string | undefined> = {},
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: databases.authUrl,
    OPTISENSUS_IDENTITY_DATABASE_URL: databases.identityUrl,
    OPTISENSUS_PROJECT_DATABASE_URL: databases.projectUrl,
    OPTISENSUS_ASSETS_DATABASE_URL: databases.assetsUrl,
    OPTISENSUS_CANVAS_DATABASE_URL: databases.canvasUrl,
    OPTISENSUS_DELIVERY_DATABASE_URL: databases.deliveryUrl,
    OPTISENSUS_TEMPLATES_DATABASE_URL: databases.templatesUrl,
    OPTISENSUS_GALLERY_DATABASE_URL: databases.galleryUrl,
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${webPort}`,
    OPTISENSUS_RESET_TOKEN_TTL_SECONDS: '2',
    OPTISENSUS_DRAFT_AUTHORIZATION_TTL_SECONDS: '12',
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: identity.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: identity.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: identity.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: identity.clientId,
    ...(identity.environment === undefined
      ? {}
      : { OPTISENSUS_SERVICE_JWT_ENVIRONMENT: identity.environment }),
    OPTISENSUS_SERVICE_JWT_TENANT_ID: identity.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identity.ownerNamespace,
    OPTISENSUS_SERVICE_JWT_SCOPE: identity.scope,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    ...extraEnv,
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
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${port}`,
  }
}

async function startApi(
  databases: DatabaseUrls,
  platformUrl: string,
  webPort: number,
  extraEnv: Record<string, string | undefined> = {},
): Promise<StartedService> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, databases, platformUrl, webPort, extraEnv),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '业务 API',
  })
  return { process: started.running, base: bindWebApi(started.port, started.running.child) }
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

async function provisionDatabases(container: TestPostgres): Promise<DatabaseUrls> {
  const passwords: RolePasswords = createRolePasswords()
  const space: TestSpace = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    passwords,
    batch: syntheticBatch('web'),
  })
  const authUrl = space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL
  const identityUrl = space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL
  const projectUrl = space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL
  const assetsUrl = space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL
  const canvasUrl = space.runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL
  const deliveryUrl = space.runtimeEnv.OPTISENSUS_DELIVERY_DATABASE_URL
  const templatesUrl = space.runtimeEnv.OPTISENSUS_TEMPLATES_DATABASE_URL
  const galleryUrl = space.runtimeEnv.OPTISENSUS_GALLERY_DATABASE_URL
  if (
    !authUrl ||
    !identityUrl ||
    !projectUrl ||
    !assetsUrl ||
    !canvasUrl ||
    !deliveryUrl ||
    !templatesUrl ||
    !galleryUrl
  ) {
    throw new Error('测试空间应提供认证与业务数据库连接')
  }
  return { authUrl, identityUrl, projectUrl, assetsUrl, canvasUrl, deliveryUrl, templatesUrl, galleryUrl }
}

async function cleanupStarted(
  web: StartedService | undefined,
  api: StartedService | undefined,
  platform: WebPlatformSupport,
  container: TestPostgres,
): Promise<void> {
  await web?.process.stop().catch(() => undefined)
  await api?.process.stop().catch(() => undefined)
  await platform.close().catch(() => undefined)
  await container.stop().catch(() => undefined)
}

export async function startWebServices(options: WebServicesOptions = {}): Promise<WebServices> {
  await mkdir(screenshotDir, { recursive: true })
  const platform = await startWebPlatformCombined(options)
  const container = await startTestPostgres()
  const databases = await provisionDatabases(container)
  const webPort = await freePort()
  let api: StartedService | undefined
  let web: StartedService | undefined
  try {
    api = await startApi(databases, platform.url, webPort, options.apiEnv)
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
    identityUrl: databases.identityUrl,
    platformUrl: platform.url,
    assets: platform.assets,
    simulator: platform.simulator,
    modelSimulator: platform.modelSimulator,
    assetsDatabaseUrl: databases.assetsUrl,
    canvasDatabaseUrl: databases.canvasUrl,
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
