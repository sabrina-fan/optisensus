import type { TestSpace } from '@optisensus/database'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'

export type FrameStudioEnvInput = {
  readonly runtimeEnv: TestSpace['runtimeEnv']
  readonly platformUrl: string
  readonly extraEnv: Readonly<Record<string, string>>
}

function frameStudioBaseEnv(input: FrameStudioEnvInput): Record<string, string> {
  const env = input.runtimeEnv
  return {
    ...env,
    NODE_ENV: 'production',
    TC_PLATFORM_BASE_URL: input.platformUrl,
    TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL!,
    OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL!,
    OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL!,
    OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL!,
    OPTISENSUS_TEMPLATES_DATABASE_URL: env.OPTISENSUS_TEMPLATES_DATABASE_URL!,
    OPTISENSUS_OBSERVABILITY_DATABASE_URL: env.OPTISENSUS_OBSERVABILITY_DATABASE_URL!,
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
    OPTISENSUS_FRAME_PREVIEW_TTL_SECONDS: '2',
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
    ...input.extraEnv,
  }
}

export function frameStudioApiEnv(input: FrameStudioEnvInput, port: number): Record<string, string> {
  return {
    ...frameStudioBaseEnv(input),
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(port),
  }
}

export function frameStudioWorkerEnv(
  input: FrameStudioEnvInput,
  overrides: Readonly<Record<string, string>> = {},
): Record<string, string> {
  return {
    ...frameStudioBaseEnv(input),
    OPTISENSUS_WORKER_POLL_INTERVAL_MS: '50',
    OPTISENSUS_WORKER_LEASE_MS: '5000',
    OPTISENSUS_WORKER_REBIND_INTERVAL_MS: '60000',
    OPTISENSUS_WORKER_SHUTDOWN_GRACE_MS: '1000',
    ...overrides,
  }
}
