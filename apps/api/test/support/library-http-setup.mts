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
import { closeResources, failWithCleanup, onceCleanup } from './startup-cleanup.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

export type LibraryApiHarness = {
  readonly base: string
  readonly ctx: FlowContext
  readonly platform: AssetsPlatformStub
  readonly space: TestSpace
  restart(options?: { leaseMs?: number }): Promise<FlowContext>
  stop(): Promise<void>
}

type StartedApi = { running: RunningProcess; base: string }

function serviceEnv(platform: AssetsPlatformStub): Record<string, string> {
  return {
    TC_PLATFORM_BASE_URL: platform.url,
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

function apiEnv(port: number, env: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
    ...env,
    NODE_ENV:
      env.NODE_ENV === 'test' ? 'test' : env.NODE_ENV === 'development' ? 'development' : 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    OPTISENSUS_SESSION_SECRET: sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
    OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
  }
}

async function startLibraryApi(
  env: Record<string, string>,
  platform: AssetsPlatformStub,
): Promise<StartedApi> {
  const merged = { ...env, ...serviceEnv(platform) }
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, merged),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '素材库 API',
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

function envFor(space: TestSpace, leaseMs: number): Record<string, string> {
  return {
    ...space.runtimeEnv,
    OPTISENSUS_LIBRARY_LEASE_MS: String(leaseMs),
  }
}

export async function startLibraryApiHarness(options: { media?: boolean } = {}): Promise<LibraryApiHarness> {
  let platform: AssetsPlatformStub | undefined
  let container: TestPostgres | undefined
  let started: StartedApi | undefined
  try {
    platform = await startAssetsPlatformStub({
      ...identityConfig,
      environment: 'test',
      publicKey,
      partSizeBytes: 512,
    })
    container = await startTestPostgres()
    const passwords: RolePasswords = createRolePasswords()
    const space = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords,
      batch: syntheticBatch('library'),
    })
    let leaseMs = 30_000
    const apiSettings = () => ({
      ...envFor(space, leaseMs),
      ...(options.media ? { NODE_ENV: 'test', OPTISENSUS_RENDER_SANDBOX_DRIVER: 'local' } : {}),
    })
    started = await startLibraryApi(apiSettings(), platform)
    const stop = onceCleanup(() =>
      closeResources([() => started?.running.stop(), () => container?.stop(), () => platform?.close()]),
    )
    return {
      get base() {
        return started!.base
      },
      ctx: contextFor(started.base, space, started.running),
      platform,
      space,
      async restart(options = {}) {
        if (options.leaseMs !== undefined) leaseMs = options.leaseMs
        await started!.running.stop()
        started = await startLibraryApi(apiSettings(), platform!)
        return contextFor(started.base, space, started.running)
      },
      stop,
    }
  } catch (error) {
    return failWithCleanup(error, [
      () => started?.running.stop(),
      () => container?.stop(),
      () => platform?.close(),
    ])
  }
}
