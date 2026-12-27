import { createApiClient } from './identity-http-client.mts'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { provisionTestSpace, syntheticBatch, type RolePasswords, type TestSpace } from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import {
  adminToken,
  type FlowContext,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
} from './identity-http-fixtures.mts'
import { startMp003Simulator, type Mp003Simulator } from './mp-003-simulator.mts'
import { startMp005Simulator, type Mp005Simulator } from './mp-005-simulator.mts'
import { startPlatformGateway, type PlatformGateway } from './platform-gateway.mts'
import { closeResources, failWithCleanup, onceCleanup, type CleanupStep } from './startup-cleanup.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

export type ApiHttpTestEnvironment = {
  platform: AssetsPlatformStub
  simulator?: Mp003Simulator
  modelsSimulator?: Mp005Simulator
  previewCacheDir?: string
  container: TestPostgres
  space: TestSpace
  running: RunningProcess
  base: string
  restart(afterStop?: () => void): Promise<void>
  stop(): Promise<void>
}

export type ApiHttpTestOptions = {
  batch: string
  label: string
  readGrantTtlSeconds?: number
  draftAuthorizationTtlSeconds?: number
  media?: boolean
  models?: boolean
  previewWaitMs?: number
  previewLeaseTtlSeconds?: number
  previewCacheTtlSeconds?: number
  partSizeBytes?: number
  extraEnv?: Record<string, string>
}

function previewEnvOf(
  options: ApiHttpTestOptions,
  cacheDir: string | undefined,
): Record<string, string> | undefined {
  if (!options.media || cacheDir === undefined) return undefined
  return {
    OPTISENSUS_PREVIEW_CACHE_DIR: cacheDir,
    OPTISENSUS_PREVIEW_WAIT_MS: String(options.previewWaitMs ?? 150),
    OPTISENSUS_PREVIEW_LEASE_TTL_SECONDS: String(options.previewLeaseTtlSeconds ?? 60),
    OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS: String(options.previewCacheTtlSeconds ?? 2_592_000),
  }
}

function apiEnv(
  port: number,
  input: {
    env: TestSpace['runtimeEnv']
    platformUrl: string
    draftAuthorizationTtlSeconds: number | undefined
    previewEnv: Record<string, string> | undefined
    extraEnv: Record<string, string> | undefined
  },
): NodeJS.ProcessEnv {
  const env = input.env
  return {
    ...process.env,
    // 测试 API 显式启用受控本机沙箱；生产 NODE_ENV 与未配置驱动的 fail-closed 由 render-runtime 测试覆盖。
    NODE_ENV: 'test',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local',
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: input.platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL,
    OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL,
    OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL,
    OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL,
    OPTISENSUS_DELIVERY_DATABASE_URL: env.OPTISENSUS_DELIVERY_DATABASE_URL,
    OPTISENSUS_BOOKS_DATABASE_URL: env.OPTISENSUS_BOOKS_DATABASE_URL,
    OPTISENSUS_CANVAS_DATABASE_URL: env.OPTISENSUS_CANVAS_DATABASE_URL,
    OPTISENSUS_TEMPLATES_DATABASE_URL: env.OPTISENSUS_TEMPLATES_DATABASE_URL,
    OPTISENSUS_GALLERY_DATABASE_URL: env.OPTISENSUS_GALLERY_DATABASE_URL,
    OPTISENSUS_OBSERVABILITY_DATABASE_URL: env.OPTISENSUS_OBSERVABILITY_DATABASE_URL,
    OPTISENSUS_JM_DATABASE_URL: env.OPTISENSUS_JM_DATABASE_URL,
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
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
    ...(input.draftAuthorizationTtlSeconds === undefined
      ? {}
      : { OPTISENSUS_DRAFT_AUTHORIZATION_TTL_SECONDS: String(input.draftAuthorizationTtlSeconds) }),
    ...input.previewEnv,
    ...input.extraEnv,
  }
}

type MediaParts = {
  simulator: Mp003Simulator | undefined
  modelsSimulator: Mp005Simulator | undefined
  gateway: PlatformGateway | undefined
  previewCacheDir: string | undefined
}

function modelSimulatorOptions() {
  return {
    clientId: identityConfig.clientId,
    tenantId: identityConfig.tenantId,
    environment: 'test',
    keyId: identityConfig.keyId,
    issuer: identityConfig.issuer,
    audience: identityConfig.audience,
    publicKey,
    baseScope: identityConfig.scope,
  }
}

async function startMediaParts(options: ApiHttpTestOptions, platformUrl: string): Promise<MediaParts> {
  if (!options.media && !options.models) {
    return {
      simulator: undefined,
      modelsSimulator: undefined,
      gateway: undefined,
      previewCacheDir: undefined,
    }
  }
  let simulator: Mp003Simulator | undefined
  let modelsSimulator: Mp005Simulator | undefined
  let gateway: PlatformGateway | undefined
  let previewCacheDir: string | undefined
  try {
    simulator = options.media ? await startMp003Simulator({ allowLoopbackHttpGrants: true }) : undefined
    modelsSimulator = options.models ? await startMp005Simulator(modelSimulatorOptions()) : undefined
    const routes: { prefix: string; target: string }[] = []
    if (simulator) {
      routes.push({ prefix: '/v3/', target: simulator.url }, { prefix: '/v2/', target: simulator.url })
    }
    if (modelsSimulator) {
      routes.push(
        { prefix: '/v1/models/', target: modelsSimulator.url },
        { prefix: '/v1/speech/', target: modelsSimulator.url },
        { prefix: '/v1/usage/', target: modelsSimulator.url },
      )
    }
    gateway = await startPlatformGateway({ routes, fallback: platformUrl })
    previewCacheDir = options.media ? await mkdtemp(join(tmpdir(), 'optisensus-preview-test-')) : undefined
    return { simulator, modelsSimulator, gateway, previewCacheDir }
  } catch (error) {
    return failWithCleanup(error, [
      () => gateway?.close(),
      () => modelsSimulator?.close(),
      () => simulator?.close(),
      () =>
        previewCacheDir === undefined ? undefined : rm(previewCacheDir, { recursive: true, force: true }),
    ])
  }
}

type EnvironmentParts = {
  started: { stop(): Promise<void> }
  gateway: PlatformGateway | undefined
  container: TestPostgres
  simulator: Mp003Simulator | undefined
  modelsSimulator: Mp005Simulator | undefined
  platform: AssetsPlatformStub
  previewCacheDir: string | undefined
}

async function stopEnvironment(parts: EnvironmentParts): Promise<void> {
  await closeResources([
    () => parts.started.stop(),
    () => parts.gateway?.close(),
    () => parts.container.stop(),
    () => parts.simulator?.close(),
    () => parts.modelsSimulator?.close(),
    () => parts.platform.close(),
    () =>
      parts.previewCacheDir === undefined
        ? undefined
        : rm(parts.previewCacheDir, { recursive: true, force: true }),
  ])
}

type ApiResources = {
  running: RunningProcess
  base: string
}

type ApiStarter = (label: string) => Promise<ApiResources>

function apiStarter(
  space: TestSpace,
  options: ApiHttpTestOptions,
  platformUrl: string,
  previewEnv: ReturnType<typeof previewEnvOf>,
): ApiStarter {
  return async (label: string) => {
    const started = await startOnFreePort({
      args: [apiEntry],
      cwd: root,
      env: (port) =>
        apiEnv(port, {
          env: space.runtimeEnv,
          platformUrl,
          draftAuthorizationTtlSeconds: options.draftAuthorizationTtlSeconds,
          previewEnv,
          extraEnv: options.extraEnv,
        }),
      health: (port) => `http://127.0.0.1:${port}/health`,
      label,
    })
    return { running: started.running, base: `http://127.0.0.1:${started.port}` }
  }
}

type EnvironmentAssembly = {
  platform: AssetsPlatformStub
  simulator: Mp003Simulator | undefined
  modelsSimulator: Mp005Simulator | undefined
  previewCacheDir: string | undefined
  container: TestPostgres
  space: TestSpace
  resources: ApiResources
  startApi: ApiStarter
  gateway: PlatformGateway | undefined
  label: string
}

type StartupParts = {
  resources: ApiResources | undefined
  gateway: PlatformGateway | undefined
  container: TestPostgres | undefined
  simulator: Mp003Simulator | undefined
  modelsSimulator: Mp005Simulator | undefined
  platform: AssetsPlatformStub | undefined
  previewCacheDir: string | undefined
}

function startupCleanupSteps(parts: StartupParts): CleanupStep[] {
  return [
    () => parts.resources?.running.stop(),
    () => parts.gateway?.close(),
    () => parts.container?.stop(),
    () => parts.simulator?.close(),
    () => parts.modelsSimulator?.close(),
    () => parts.platform?.close(),
    () =>
      parts.previewCacheDir === undefined
        ? undefined
        : rm(parts.previewCacheDir, { recursive: true, force: true }),
  ]
}

function assembleEnvironment(input: EnvironmentAssembly): ApiHttpTestEnvironment {
  const { platform, simulator, modelsSimulator, previewCacheDir, container, space, resources, startApi } =
    input
  const stop = onceCleanup(() =>
    stopEnvironment({
      started: resources.running,
      gateway: input.gateway,
      container,
      simulator,
      modelsSimulator,
      platform,
      previewCacheDir,
    }),
  )
  return {
    platform,
    ...(simulator === undefined ? {} : { simulator }),
    ...(modelsSimulator === undefined ? {} : { modelsSimulator }),
    ...(previewCacheDir === undefined ? {} : { previewCacheDir }),
    container,
    space,
    get running() {
      return resources.running
    },
    get base() {
      return resources.base
    },
    async restart(afterStop) {
      const previous = resources.running
      await previous.stop()
      afterStop?.()
      const next = await startApi(`${input.label} 重启`)
      resources.running = next.running
      resources.base = next.base
    },
    stop,
  }
}

function provisionEnvironmentSpace(adminUrl: string, options: ApiHttpTestOptions): Promise<TestSpace> {
  const passwords: RolePasswords = createRolePasswords()
  return provisionTestSpace({
    adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch(options.batch),
  })
}

export async function startApiHttpTestEnvironment(
  options: ApiHttpTestOptions,
): Promise<ApiHttpTestEnvironment> {
  let platform: AssetsPlatformStub | undefined
  let simulator: Mp003Simulator | undefined
  let modelsSimulator: Mp005Simulator | undefined
  let gateway: PlatformGateway | undefined
  let previewCacheDir: string | undefined
  let container: TestPostgres | undefined
  let resources: ApiResources | undefined
  try {
    platform = await startAssetsPlatformStub({
      ...identityConfig,
      environment: 'test',
      publicKey,
      partSizeBytes: options.partSizeBytes ?? 8,
      ...(options.readGrantTtlSeconds === undefined
        ? {}
        : { readGrantTtlSeconds: options.readGrantTtlSeconds }),
    })
    const media = await startMediaParts(options, platform.url)
    simulator = media.simulator
    modelsSimulator = media.modelsSimulator
    gateway = media.gateway
    previewCacheDir = media.previewCacheDir
    container = await startTestPostgres()
    const space = await provisionEnvironmentSpace(container.adminUrl, options)
    const previewEnv = previewEnvOf(options, previewCacheDir)
    const platformUrl = gateway?.url ?? platform.url
    const startApi = apiStarter(space, options, platformUrl, previewEnv)
    resources = await startApi(options.label)
    return assembleEnvironment({
      platform,
      simulator,
      modelsSimulator,
      previewCacheDir,
      container,
      space,
      resources,
      startApi,
      gateway,
      label: options.label,
    })
  } catch (error) {
    return failWithCleanup(
      error,
      startupCleanupSteps({
        resources,
        gateway,
        container,
        simulator,
        modelsSimulator,
        platform,
        previewCacheDir,
      }),
    )
  }
}

export function createTestFlowContext(env: ApiHttpTestEnvironment): FlowContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}
