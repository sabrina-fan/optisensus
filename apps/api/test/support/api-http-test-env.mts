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
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
} from './identity-http-fixtures.mts'
import { startMp003Simulator, type Mp003Simulator } from './mp-003-simulator.mts'
import { startMp005Simulator, type Mp005Simulator } from './mp-005-simulator.mts'
import { startPlatformGateway, type PlatformGateway, type PlatformGatewayRoute } from './platform-gateway.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

export type ApiHttpTestEnvironment = {
  platform: AssetsPlatformStub
  simulator?: Mp003Simulator
  modelSimulator?: Mp005Simulator
  previewCacheDir?: string
  container: TestPostgres
  space: TestSpace
  running: RunningProcess
  base: string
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
    NODE_ENV: 'production',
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
    OPTISENSUS_OBSERVABILITY_DATABASE_URL: env.OPTISENSUS_OBSERVABILITY_DATABASE_URL,
    OPTISENSUS_JM_DATABASE_URL: env.OPTISENSUS_JM_DATABASE_URL,
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_TOKEN: adminToken,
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

type CombinedParts = {
  simulator: Mp003Simulator | undefined
  modelSimulator: Mp005Simulator | undefined
  gateway: PlatformGateway | undefined
  previewCacheDir: string | undefined
}

async function startCombinedParts(options: ApiHttpTestOptions, platformUrl: string): Promise<CombinedParts> {
  const routes: PlatformGatewayRoute[] = []
  let simulator: Mp003Simulator | undefined
  let modelSimulator: Mp005Simulator | undefined
  let previewCacheDir: string | undefined
  if (options.media) {
    simulator = await startMp003Simulator({ allowLoopbackHttpGrants: true })
    routes.push({ prefix: '/v3/', target: simulator.url }, { prefix: '/v2/', target: simulator.url })
    previewCacheDir = await mkdtemp(join(tmpdir(), 'optisensus-preview-test-'))
  }
  if (options.models) {
    modelSimulator = await startMp005Simulator({
      clientId: identityConfig.clientId,
      tenantId: identityConfig.tenantId,
      environment: 'test',
      keyId: identityConfig.keyId,
      issuer: identityConfig.issuer,
      audience: identityConfig.audience,
      publicKey,
      baseScope: identityConfig.scope,
    })
    routes.push({ prefix: '/v1/models/', target: modelSimulator.url })
  }
  if (routes.length === 0) {
    return { simulator: undefined, modelSimulator: undefined, gateway: undefined, previewCacheDir }
  }
  const gateway = await startPlatformGateway({ routes, fallback: platformUrl })
  return { simulator, modelSimulator, gateway, previewCacheDir }
}

function environmentStopper(
  started: RunningProcess,
  platform: AssetsPlatformStub,
  container: TestPostgres,
  parts: {
    simulator?: Mp003Simulator | undefined
    modelSimulator?: Mp005Simulator | undefined
    gateway?: PlatformGateway | undefined
    previewCacheDir?: string | undefined
  },
): () => Promise<void> {
  return async () => {
    await started.stop().catch(() => undefined)
    await parts.gateway?.close().catch(() => undefined)
    await container.stop().catch(() => undefined)
    await parts.simulator?.close().catch(() => undefined)
    await parts.modelSimulator?.close().catch(() => undefined)
    await platform.close().catch(() => undefined)
    if (parts.previewCacheDir !== undefined) {
      await rm(parts.previewCacheDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

export async function startApiHttpTestEnvironment(
  options: ApiHttpTestOptions,
): Promise<ApiHttpTestEnvironment> {
  const platform = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    partSizeBytes: options.partSizeBytes ?? 8,
    ...(options.readGrantTtlSeconds === undefined
      ? {}
      : { readGrantTtlSeconds: options.readGrantTtlSeconds }),
  })
  const { simulator, modelSimulator, gateway, previewCacheDir } = await startCombinedParts(
    options,
    platform.url,
  )
  const container = await startTestPostgres()
  const passwords: RolePasswords = createRolePasswords()
  const space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch(options.batch),
  })
  const previewEnv = previewEnvOf(options, previewCacheDir)
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) =>
      apiEnv(port, {
        env: space.runtimeEnv,
        platformUrl: gateway?.url ?? platform.url,
        draftAuthorizationTtlSeconds: options.draftAuthorizationTtlSeconds,
        previewEnv,
        extraEnv: options.extraEnv,
      }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: options.label,
  })
  return {
    platform,
    ...(simulator === undefined ? {} : { simulator }),
    ...(modelSimulator === undefined ? {} : { modelSimulator }),
    ...(previewCacheDir === undefined ? {} : { previewCacheDir }),
    container,
    space,
    running: started.running,
    base: `http://127.0.0.1:${started.port}`,
    stop: environmentStopper(started.running, platform, container, {
      simulator,
      modelSimulator,
      gateway,
      previewCacheDir,
    }),
  }
}
