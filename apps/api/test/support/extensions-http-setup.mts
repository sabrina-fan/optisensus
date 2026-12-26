import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { provisionTestSpace, syntheticBatch, type RolePasswords, type TestSpace } from '@optisensus/database'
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
import { startPlatformStub } from './identity-platform-stub.mts'
import { closeResources, failWithCleanup, onceCleanup } from './startup-cleanup.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

export type ExtensionApiHarness = {
  readonly ctx: FlowContext
  readonly base: string
  readonly stop: () => Promise<void>
}

function apiEnv(port: number, env: Record<string, string>, platformUrl: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL!,
    OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL!,
    OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL!,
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
  }
}

async function startExtensionApi(
  env: Record<string, string>,
  platformUrl: string,
): Promise<{ running: RunningProcess; base: string }> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, env, platformUrl),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '扩展 API',
  })
  return { running: started.running, base: `http://127.0.0.1:${started.port}` }
}

export async function startExtensionApiHarness(): Promise<ExtensionApiHarness> {
  let platform: Awaited<ReturnType<typeof startPlatformStub>> | undefined
  let container: TestPostgres | undefined
  let started: { running: RunningProcess; base: string } | undefined
  try {
    platform = await startPlatformStub({
      ...identityConfig,
      environment: 'test',
      publicKey,
      acceptAnyOwnerNamespace: true,
      requireActorId: true,
    })
    container = await startTestPostgres()
    const passwords: RolePasswords = createRolePasswords()
    const space: TestSpace = await provisionTestSpace({
      adminUrl: container.adminUrl,
      database: syntheticDatabaseName(),
      passwords,
      batch: syntheticBatch('ext'),
    })
    started = await startExtensionApi(space.runtimeEnv, platform.url)
    const ctx: FlowContext = {
      client: createApiClient(started.base),
      authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
      identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
      identity: { ...identityConfig, environment: 'test' },
      probes: platform.probes,
      output: () => started!.running.output(),
      adminToken,
      sessionSecret,
      privatePem,
    }
    const stop = onceCleanup(() =>
      closeResources([() => started?.running.stop(), () => container?.stop(), () => platform?.close()]),
    )
    return { ctx, base: started.base, stop }
  } catch (error) {
    return failWithCleanup(error, [
      () => started?.running.stop(),
      () => container?.stop(),
      () => platform?.close(),
    ])
  }
}
