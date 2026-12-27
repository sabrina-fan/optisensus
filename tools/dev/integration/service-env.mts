import { requireWorkerKeys } from './batch-state.mts'
import { workerGrants } from './worker-identity.mts'
import { resolve } from 'node:path'
import { buildRuntimeEnv } from '../../../infrastructure/database/src/index.mts'
import type { BatchSecrets, ServicePorts } from './batch-state.mts'
import { primaryNamespaceOf } from './identity-token.mts'
import type { RuntimeManifest, RuntimeSecrets } from './runtime-files.mts'

export type ServiceTarget = {
  runId: string
  workspace: string
  databaseName: string
  ports: ServicePorts
  secrets: BatchSecrets
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
}

export type ServiceUrls = {
  platformApi: string
  platformWorker: string
  businessApi: string
  web: string
}

export function serviceUrls(ports: ServicePorts): ServiceUrls {
  return {
    platformApi: `http://127.0.0.1:${ports.platformApi}`,
    platformWorker: `http://127.0.0.1:${ports.platformWorker}`,
    businessApi: `http://127.0.0.1:${ports.businessApi}`,
    web: `http://127.0.0.1:${ports.web}`,
  }
}

export function workerWorkDir(workspace: string): string {
  return resolve(workspace, 'worker-work')
}

function secondClientGrant(target: ServiceTarget): Record<string, unknown> {
  const { manifest, runId } = target
  return {
    clientId: manifest.identity.second.clientId,
    environment: manifest.identity.environment,
    tenantId: manifest.identity.tenantId,
    ownerNamespace: `ns_${runId}_second`,
    requiredScopes: manifest.identity.second.requiredScopes,
    keyId: manifest.identity.second.keyId,
    publicKey: manifest.identity.second.publicKey,
  }
}

export function buildPlatformApiEnv(target: ServiceTarget): Record<string, string> {
  const { manifest, ports, runtimeSecrets, secrets, workspace } = target
  return {
    NODE_ENV: 'test',
    PLATFORM_API_HOST: '127.0.0.1',
    PLATFORM_API_PORT: String(ports.platformApi),
    PLATFORM_WORKER_URL: `http://127.0.0.1:${ports.platformWorker}`,
    PLATFORM_WORKER_PROBE_TIMEOUT_MS: '1500',
    PLATFORM_EXECUTION_DISPATCH: 'external',
    PLATFORM_CAPACITY_POLICY: JSON.stringify({
      apps: { [primaryNamespaceOf(target.runId)]: { maxActive: 1, maxQueued: 1 } },
    }),
    PLATFORM_WORKER_TOKEN: secrets.workerToken,
    PLATFORM_DATABASE_URL: runtimeSecrets.runtimeUrl,
    PLATFORM_STORAGE_ROOT: resolve(workspace, manifest.storageRoot),
    PLATFORM_STORAGE_SIGNING_SECRET: secrets.storageSigningSecret,
    PLATFORM_STORAGE_PART_SIZE_BYTES: '8',
    // IC-003 在写入前为 MP4 和 WAV 申请完整的 128 MiB 授权，分片仍按小样例验证。
    PLATFORM_STORAGE_MAX_OBJECT_BYTES: String(128 * 1024 * 1024),
    PLATFORM_SERVICE_JWT_PUBLIC_KEY: manifest.identity.primary.publicKey,
    PLATFORM_SERVICE_JWT_KEY_ID: manifest.identity.primary.keyId,
    PLATFORM_SERVICE_JWT_ISSUER: manifest.identity.issuer,
    PLATFORM_SERVICE_JWT_AUDIENCE: manifest.identity.audience,
    PLATFORM_SERVICE_JWT_CLIENT_ID: manifest.identity.primary.clientId,
    PLATFORM_SERVICE_JWT_ENVIRONMENT: manifest.identity.environment,
    PLATFORM_SERVICE_JWT_TENANT_ID: manifest.identity.tenantId,
    PLATFORM_SERVICE_JWT_REQUIRED_SCOPES: manifest.identity.primary.requiredScopes.join(' '),
    PLATFORM_SERVICE_JWT_MAX_TTL_SECONDS: '60',
    PLATFORM_SERVICE_JWT_CLIENTS: JSON.stringify([
      secondClientGrant(target),
      ...workerGrants(target.runId, manifest, requireWorkerKeys(secrets)),
    ]),
  }
}

export function buildWorkerEnv(target: ServiceTarget): Record<string, string> {
  const { ports, secrets, workspace } = target
  return {
    NODE_ENV: 'test',
    PLATFORM_WORKER_HOST: '127.0.0.1',
    PLATFORM_WORKER_PORT: String(ports.platformWorker),
    PLATFORM_WORKER_WORK_DIR: workerWorkDir(workspace),
    PLATFORM_WORKER_TOKEN: secrets.workerToken,
    PLATFORM_FFMPEG_PATH: 'ffmpeg',
    PLATFORM_FFPROBE_PATH: 'ffprobe',
  }
}

export function buildBusinessApiEnv(target: ServiceTarget): Record<string, string> {
  const { databaseName, manifest, ports, runtimeSecrets, secrets } = target
  const databaseEnv = buildRuntimeEnv(secrets.adminUrl, databaseName, secrets.rolePasswords)
  return {
    ...databaseEnv,
    NODE_ENV: 'test',
    OPTISENSUS_API_HOST: '127.0.0.1',
    OPTISENSUS_API_PORT: String(ports.businessApi),
    TC_PLATFORM_BASE_URL: `http://127.0.0.1:${ports.platformApi}`,
    TC_PLATFORM_READY_TIMEOUT_MS: '3000',
    TC_PLATFORM_REQUEST_TIMEOUT_MS: '30000',
    OPTISENSUS_SESSION_SECRET: secrets.sessionSecret,
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: secrets.adminToken,
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
    OPTISENSUS_COOKIE_SECURE: 'false',
    OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${ports.web}`,
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: runtimeSecrets.primaryPrivateKeyPem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: manifest.identity.primary.keyId,
    OPTISENSUS_SERVICE_JWT_ISSUER: manifest.identity.issuer,
    OPTISENSUS_SERVICE_JWT_AUDIENCE: manifest.identity.audience,
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: manifest.identity.primary.clientId,
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: manifest.identity.environment,
    OPTISENSUS_SERVICE_JWT_TENANT_ID: manifest.identity.tenantId,
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: 'synthetic-owner',
    OPTISENSUS_SERVICE_JWT_SCOPE: 'platform.probe',
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
  }
}

export function buildBusinessWorkerEnv(target: ServiceTarget): Record<string, string> {
  const shared = { ...buildBusinessApiEnv(target) }
  delete shared.OPTISENSUS_API_HOST
  delete shared.OPTISENSUS_API_PORT
  return {
    ...shared,
    OPTISENSUS_WORKER_POLL_INTERVAL_MS: '1000',
    OPTISENSUS_WORKER_LEASE_MS: '15000',
    OPTISENSUS_WORKER_REBIND_INTERVAL_MS: '30000',
    OPTISENSUS_WORKER_SHUTDOWN_GRACE_MS: '3000',
  }
}

export function buildWebEnv(target: ServiceTarget): Record<string, string> {
  const { ports } = target
  const webUrl = `http://127.0.0.1:${ports.web}`
  return {
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    OPTISENSUS_WEB_HOST: '127.0.0.1',
    OPTISENSUS_WEB_PORT: String(ports.web),
    OPTISENSUS_API_BASE_URL: `http://127.0.0.1:${ports.businessApi}`,
    OPTISENSUS_PUBLIC_WEB_URL: webUrl,
  }
}
