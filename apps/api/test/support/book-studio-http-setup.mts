import type { SimModelCost } from './mp-005-simulator-types.mts'
import { startBookModelSimulator, type BookSubmission } from './book-model-simulator.mts'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { provisionTestSpace, syntheticBatch, type RolePasswords, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import { createApiClient } from './identity-http-client.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
  type FlowContext,
} from './identity-http-fixtures.mts'
import { chromiumPathForTests } from './hypit-fixtures.mts'
import { seedBookTranscription } from './mp-005-l-fixtures.mts'
import { startMp005Simulator, type Mp005Simulator } from './mp-005-simulator.mts'
import { startPlatformGateway, type PlatformGateway } from './platform-gateway.mts'
import { closeResources, failWithCleanup, onceCleanup, type CleanupStep } from './startup-cleanup.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

export type BookStudioApiHarness = {
  readonly ctx: FlowContext
  readonly platform: AssetsPlatformStub
  readonly simulator: Mp005Simulator
  readonly submissions: BookSubmission[]
  readonly gateway: PlatformGateway
  readonly space: TestSpace
  restart(): Promise<FlowContext>
  stop(): Promise<void>
}

type StartedApi = { running: RunningProcess; base: string }

export type BookStudioHarnessOptions = {
  modelCost?: SimModelCost
  apiEnv?: Record<string, string>
}

function serviceEnv(platformUrl: string): Record<string, string> {
  return {
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: identityConfig.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: identityConfig.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: identityConfig.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: identityConfig.clientId,
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: identityConfig.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identityConfig.ownerNamespace,
    OPTISENSUS_SERVICE_JWT_SCOPE: identityConfig.scope,
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    OPTISENSUS_RENDER_FFMPEG: process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg',
    OPTISENSUS_RENDER_FFPROBE: process.env.OPTISENSUS_RENDER_FFPROBE ?? 'ffprobe',
    HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
  }
}

function apiEnv(port: number, env: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
    ...env,
    // 测试 API 显式启用受控本机沙箱；生产 NODE_ENV 与未配置驱动的 fail-closed 由 render-runtime 测试覆盖。
    NODE_ENV: 'test',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
  }
}

async function startBookStudioApi(
  env: Record<string, string>,
  platformUrl: string,
  extra: Record<string, string> = {},
): Promise<StartedApi> {
  const merged = { ...env, ...serviceEnv(platformUrl), ...extra }
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, merged),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '图书工作室 API',
  })
  return { running: started.running, base: `http://127.0.0.1:${started.port}` }
}

function contextFor(base: string, space: TestSpace, running: RunningProcess): FlowContext {
  return {
    client: createApiClient(base),
    authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

type StartupParts = {
  bookModel: Awaited<ReturnType<typeof startBookModelSimulator>> | undefined
  started: StartedApi | undefined
  gateway: PlatformGateway | undefined
  simulator: Mp005Simulator | undefined
  container: TestPostgres | undefined
  platform: AssetsPlatformStub | undefined
}

function cleanupStepsOf(parts: StartupParts): CleanupStep[] {
  return [
    () => parts.started?.running.stop(),
    () => parts.gateway?.close(),
    () => parts.bookModel?.close(),
    () => parts.simulator?.close(),
    () => parts.container?.stop(),
    () => parts.platform?.close(),
  ]
}

async function startBookSimulator(modelCost?: SimModelCost): Promise<Mp005Simulator> {
  return startMp005Simulator({
    ...(modelCost && { modelCost }),
    clientId: identityConfig.clientId,
    tenantId: identityConfig.tenantId,
    environment: 'test',
    keyId: identityConfig.keyId,
    issuer: identityConfig.issuer,
    audience: identityConfig.audience,
    publicKey,
    baseScope: identityConfig.scope,
  })
}

function bookGateway(bookUrl: string, simulatorUrl: string, assetsUrl: string) {
  return startPlatformGateway({
    routes: [
      { prefix: '/v1/models/invocations', target: bookUrl },
      { prefix: '/v1/models/', target: simulatorUrl },
      { prefix: '/v1/speech/', target: simulatorUrl },
      { prefix: '/v1/usage/', target: simulatorUrl },
    ],
    fallback: assetsUrl,
  })
}

export async function startBookStudioApiHarness(
  options: BookStudioHarnessOptions = {},
): Promise<BookStudioApiHarness> {
  let platform: AssetsPlatformStub | undefined
  let simulator: Mp005Simulator | undefined
  let bookModel: Awaited<ReturnType<typeof startBookModelSimulator>> | undefined
  let gateway: PlatformGateway | undefined
  let container: TestPostgres | undefined
  let started: StartedApi | undefined
  try {
    platform = await startAssetsPlatformStub({
      ...identityConfig,
      environment: 'test',
      publicKey,
      partSizeBytes: 512,
    })
    simulator = await startBookSimulator(options.modelCost)
    seedBookTranscription(simulator, 'book-studio-harness')
    bookModel = await startBookModelSimulator(simulator.url)
    gateway = await bookGateway(bookModel.url, simulator.url, platform.url)
    container = await startTestPostgres()
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords,
      batch: syntheticBatch('bookstudio'),
    })
    const apiExtra = options.apiEnv ?? {}
    started = await startBookStudioApi(space.runtimeEnv, gateway.url, apiExtra)
    const stop = onceCleanup(() =>
      closeResources(cleanupStepsOf({ bookModel, started, gateway, simulator, container, platform })),
    )
    return {
      submissions: bookModel.requests,
      ctx: contextFor(started.base, space, started.running),
      platform,
      simulator,
      gateway,
      space,
      async restart() {
        await started!.running.stop()
        started = await startBookStudioApi(space.runtimeEnv, gateway!.url, apiExtra)
        return contextFor(started.base, space, started.running)
      },
      stop,
    }
  } catch (error) {
    return failWithCleanup(
      error,
      cleanupStepsOf({ bookModel, started, gateway, simulator, container, platform }),
    )
  }
}
