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
import {
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
} from './identity-http-fixtures.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

export type ApiHttpTestEnvironment = {
  platform: AssetsPlatformStub
  container: TestPostgres
  space: TestSpace
  running: RunningProcess
  base: string
  stop(): Promise<void>
}

function apiEnv(
  port: number,
  env: TestSpace['runtimeEnv'],
  platformUrl: string,
  draftAuthorizationTtlSeconds?: number,
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: 'production',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
    TC_PLATFORM_BASE_URL: platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL,
    OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL,
    OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL,
    OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL,
    OPTISENSUS_DELIVERY_DATABASE_URL: env.OPTISENSUS_DELIVERY_DATABASE_URL,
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
    ...(draftAuthorizationTtlSeconds === undefined
      ? {}
      : { OPTISENSUS_DRAFT_AUTHORIZATION_TTL_SECONDS: String(draftAuthorizationTtlSeconds) }),
  }
}

export async function startApiHttpTestEnvironment(options: {
  batch: string
  label: string
  readGrantTtlSeconds?: number
  draftAuthorizationTtlSeconds?: number
  partSizeBytes?: number
}): Promise<ApiHttpTestEnvironment> {
  const platform = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    partSizeBytes: options.partSizeBytes ?? 8,
    ...(options.readGrantTtlSeconds === undefined
      ? {}
      : { readGrantTtlSeconds: options.readGrantTtlSeconds }),
  })
  const container = await startTestPostgres()
  const passwords: RolePasswords = createRolePasswords()
  const space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch(options.batch),
  })
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => apiEnv(port, space.runtimeEnv, platform.url, options.draftAuthorizationTtlSeconds),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: options.label,
  })
  return {
    platform,
    container,
    space,
    running: started.running,
    base: `http://127.0.0.1:${started.port}`,
    stop: async () => {
      await started.running.stop().catch(() => undefined)
      await container.stop().catch(() => undefined)
      await platform.close().catch(() => undefined)
    },
  }
}
