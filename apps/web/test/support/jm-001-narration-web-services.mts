import { withJmBill, type Bill } from './jm-cny-gateway.mts'
import { bindWebApi } from './platform-admin-web.ts'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import type { Page } from '@playwright/test'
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
  startAssetsPlatformStub,
  type AssetsPlatformStub,
} from '../../../api/test/support/assets-platform-stub.mts'
import { startMp003Simulator, type Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import { startMp005Simulator, type Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import { startPlatformGateway, type PlatformGateway } from '../../../api/test/support/platform-gateway.mts'
import {
  adminToken,
  apiEntry,
  identity,
  keyPair,
  privatePem,
  root,
  sessionSecret,
  webDir,
  webEntry,
} from './identity-fixtures.mts'
import { prepareNarrationAccounts, type NarrationAccounts } from './jm-001-narration-web-fixtures.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

export type NarrationWebServices = NarrationAccounts & {
  apiBase: string
  webBase: string
  assetsBase: string
  assets: AssetsPlatformStub
  simulator: Mp005Simulator
  mediaSimulator?: Mp003Simulator
  password: string
  screenshotDir: string
  screenshot: (page: Page, name: string) => Promise<void>
  apiOutput: () => string
  close: () => Promise<void>
}

export type NarrationWebServiceOptions = {
  bill?: Bill
  screenshotDir?: string
  label?: string
  batch?: string
  email?: string
  viewerEmail?: string
  partSizeBytes?: number
  media?: boolean
}

const defaultScreenshotDir = resolve(root, '.scratch/delivery/evidence/JM-001')

function databaseName(): string {
  return `optisensus_test_${randomUUID().replaceAll('-', '').slice(0, 12)}`
}

function apiEnv(port: number, space: TestSpace, platformUrl: string, webPort: number): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...space.runtimeEnv,
    NODE_ENV: 'test',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${webPort}`,
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: identity.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: identity.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: identity.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: identity.clientId,
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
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
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${port}`,
  }
}

type Started = { process: RunningProcess; base: string }

async function startApi(
  space: TestSpace,
  platformUrl: string,
  webPort: number,
  label: string,
): Promise<Started> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, space, platformUrl, webPort),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: `${label} 业务 API`,
  })
  return { process: started.running, base: bindWebApi(started.port, started.running.child) }
}

async function startWeb(webPort: number, apiBase: string, label: string): Promise<Started> {
  const running = await startOnPort(webPort, {
    args: [webEntry],
    cwd: webDir,
    env: (port) => webEnv(port, apiBase),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: `${label} Web`,
  })
  return { process: running, base: `http://127.0.0.1:${webPort}` }
}

type CleanupParts = {
  web?: Started | undefined
  api?: Started | undefined
  gateway?: PlatformGateway | undefined
  mediaSimulator?: Mp003Simulator | undefined
  simulator?: Mp005Simulator | undefined
  assets?: AssetsPlatformStub | undefined
  container?: TestPostgres | undefined
}

async function cleanup(parts: CleanupParts): Promise<void> {
  await parts.web?.process.stop().catch(() => undefined)
  await parts.api?.process.stop().catch(() => undefined)
  await parts.gateway?.close().catch(() => undefined)
  await parts.mediaSimulator?.close().catch(() => undefined)
  await parts.simulator?.close().catch(() => undefined)
  await parts.assets?.close().catch(() => undefined)
  await parts.container?.stop().catch(() => undefined)
}

async function startModelPlatform(
  partSizeBytes: number,
  withMedia: boolean,
  bill?: Bill,
): Promise<{
  assets: AssetsPlatformStub
  simulator: Mp005Simulator
  mediaSimulator: Mp003Simulator | undefined
  gateway: PlatformGateway
}> {
  const assets = await startAssetsPlatformStub({
    ...identity,
    environment: identity.environment ?? 'test',
    publicKey: keyPair.publicKey,
    partSizeBytes,
    cors: true,
  })
  const mediaSimulator = withMedia ? await startMp003Simulator({ allowLoopbackHttpGrants: true }) : undefined
  const simulator = await startMp005Simulator({
    clientId: identity.clientId,
    tenantId: identity.tenantId,
    environment: identity.environment ?? 'test',
    keyId: identity.keyId,
    issuer: identity.issuer,
    audience: identity.audience,
    publicKey: keyPair.publicKey,
    baseScope: identity.scope,
  })
  const routes = [
    ...(mediaSimulator
      ? [
          { prefix: '/v3/', target: mediaSimulator.url },
          { prefix: '/v2/', target: mediaSimulator.url },
        ]
      : []),
    { prefix: '/v1/models/', target: simulator.url },
    { prefix: '/v1/usage/', target: simulator.url },
    { prefix: '/v1/speech/', target: simulator.url },
  ]
  const gateway = await startPlatformGateway({ routes, fallback: assets.url })
  return { assets, simulator, mediaSimulator, gateway: bill ? await withJmBill(gateway, bill) : gateway }
}

type CloseHandlerParts = {
  web: Started | undefined
  api: Started | undefined
  gateway: PlatformGateway
  mediaSimulator: Mp003Simulator | undefined
  simulator: Mp005Simulator
  assets: AssetsPlatformStub
  container: TestPostgres
}

function createCloseHandler(parts: CloseHandlerParts): () => Promise<void> {
  let closed = false
  return async () => {
    if (closed) return
    closed = true
    parts.simulator.setCapabilityExtra(undefined)
    parts.simulator.setAnalysisOutcome(undefined)
    parts.simulator.setAnalysisScenario(undefined)
    parts.simulator.setAnalysisDelayMs(0)
    await cleanup(parts)
  }
}

export async function startNarrationWebServices(
  options: NarrationWebServiceOptions = {},
): Promise<NarrationWebServices> {
  const screenshotDir = screenshotDirectory(options.screenshotDir)
  const label = options.label ?? 'JM-001'
  await mkdir(screenshotDir, { recursive: true })
  const partSizeBytes = options.partSizeBytes ?? (options.media === true ? 1024 : 8)
  const { assets, simulator, mediaSimulator, gateway } = await startModelPlatform(
    partSizeBytes,
    options.media === true,
    options.bill,
  )
  simulator.setCapabilityExtra({
    secret: 'SYNTHETIC_JM_CAPABILITY_SECRET',
    apiKey: 'SYNTHETIC_JM_API_KEY_MARKER',
    token: 'SYNTHETIC_JM_TOKEN_MARKER',
  })
  const container = await startTestPostgres()
  let api: Started | undefined
  let web: Started | undefined
  try {
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: databaseName(),
      passwords,
      batch: syntheticBatch(options.batch ?? 'jm001web'),
    })
    const webPort = await freePort()
    api = await startApi(space, gateway.url, webPort, label)
    web = await startWeb(webPort, api.base, label)
    const owner = await prepareNarrationAccounts(api.base, simulator, options)
    if (options.bill?.perSecond)
      options.bill.orderKey = (subject) => simulator.invocation(owner.namespace, subject)?.idempotencyKey
    const apiProcess = api.process
    const screenshot = async (page: Page, name: string): Promise<void> => {
      await mkdir(screenshotDir, { recursive: true })
      await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
    }
    return {
      apiBase: api.base,
      webBase: web.base,
      assetsBase: assets.url,
      assets,
      simulator,
      ...(mediaSimulator ? { mediaSimulator } : {}),
      screenshotDir,
      screenshot,
      ...owner,
      password: permissionPasswords.changed,
      apiOutput: () => apiProcess.output(),
      close: createCloseHandler({ web, api, gateway, mediaSimulator, simulator, assets, container }),
    }
  } catch (error) {
    await cleanup({ web, api, gateway, mediaSimulator, simulator, assets, container })
    throw error
  }
}

function screenshotDirectory(selected: string | undefined): string {
  if (selected === undefined) return defaultScreenshotDir
  return isAbsolute(selected) ? selected : resolve(root, selected)
}

export async function narrationWebScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(defaultScreenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(defaultScreenshotDir, name), fullPage: true })
}
