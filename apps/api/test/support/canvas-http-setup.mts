import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  databaseAdminUrl,
  provisionTestSpace,
  syntheticBatch,
  type RolePasswords,
  type TestSpace,
} from '@optisensus/database'
import {
  startTestPostgres,
  type TestPostgres,
} from '../../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../../tools/dev/services-harness.mts'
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
import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import { closeResources, failWithCleanup, onceCleanup } from './startup-cleanup.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

export type CanvasApiHarness = {
  readonly ctx: FlowContext
  readonly platform: AssetsPlatformStub | undefined
  readonly adminDatabaseUrl: string
  restart(options?: { withoutAssetRole?: boolean }): Promise<FlowContext>
  stop(): Promise<void>
}

export type CanvasApiHarnessOptions = {
  withPlatform?: boolean
  readGrantTtlSeconds?: number
}

type StartedApi = { running: RunningProcess; base: string }

function apiEnv(port: number, env: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
    ...env,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
  }
}

function platformEnv(platformUrl: string): Record<string, string> {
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
  }
}

async function startCanvasApi(
  env: Record<string, string>,
  platformUrl: string | undefined,
): Promise<StartedApi> {
  const merged = platformUrl === undefined ? env : { ...env, ...platformEnv(platformUrl) }
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, merged),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '画布 API',
  })
  return { running: started.running, base: `http://127.0.0.1:${started.port}` }
}

function contextFor(
  base: string,
  space: TestSpace,
  running: RunningProcess,
  withPlatform: boolean,
): FlowContext {
  return {
    client: createApiClient(base),
    authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: withPlatform ? { ...identityConfig, environment: 'test' } : identityConfig,
    probes: [],
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

export async function startCanvasApiHarness(
  options: CanvasApiHarnessOptions = {},
): Promise<CanvasApiHarness> {
  const withPlatform = options.withPlatform === true
  let platform: AssetsPlatformStub | undefined
  let container: TestPostgres | undefined
  let started: StartedApi | undefined
  try {
    platform = withPlatform
      ? await startAssetsPlatformStub({
          ...identityConfig,
          environment: 'test',
          publicKey,
          partSizeBytes: 8,
          ...(options.readGrantTtlSeconds === undefined
            ? {}
            : { readGrantTtlSeconds: options.readGrantTtlSeconds }),
        })
      : undefined
    container = await startTestPostgres()
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords,
      batch: syntheticBatch('canvas'),
    })
    started = await startCanvasApi(space.runtimeEnv, platform?.url)
    const stop = onceCleanup(() =>
      closeResources([() => started?.running.stop(), () => platform?.close(), () => container?.stop()]),
    )
    return {
      ctx: contextFor(started.base, space, started.running, withPlatform),
      platform,
      adminDatabaseUrl: databaseAdminUrl(container.adminUrl, space.database),
      async restart(options) {
        await started!.running.stop()
        const env = { ...space.runtimeEnv }
        if (options?.withoutAssetRole) env.OPTISENSUS_ASSETS_DATABASE_URL = ''
        started = await startCanvasApi(env, platform?.url)
        return contextFor(started.base, space, started.running, withPlatform)
      },
      stop,
    }
  } catch (error) {
    return failWithCleanup(error, [
      () => started?.running.stop(),
      () => platform?.close(),
      () => container?.stop(),
    ])
  }
}
