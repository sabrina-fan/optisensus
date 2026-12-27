import type { ServiceTarget } from '../integration/service-env.mts'
import { buildBusinessApiEnv, buildPlatformApiEnv, buildWorkerEnv } from '../integration/service-env.mts'
import { secretValuesOf } from '../integration/safety.mts'
import { IntegrationError } from '../integration/safety.mts'
import { resolve as resolvePath } from 'node:path'

import type { RecoveryEnvironment, RunningServices } from './context-types.mts'

function platformClientsOf(env: RecoveryEnvironment): string {
  const second = env.manifest.identity.second
  const clients: Record<string, unknown>[] = [
    {
      identityType: 'media-worker',
      clientId: env.workerKey.clientId,
      environment: env.manifest.identity.environment,
      tenantId: env.manifest.identity.tenantId,
      ownerNamespace: primaryScopeOf(env).ownerNamespace,
      requiredScopes: ['media.worker'],
      allowedScopes: ['media.worker'],
      keyId: env.workerKey.keyId,
      publicKey: env.workerKey.publicKeyPem,
    },
    {
      identityType: 'storage-cleanup',
      clientId: env.cleanupKey.clientId,
      cleanupClientId: env.manifest.identity.primary.clientId,
      environment: env.manifest.identity.environment,
      tenantId: env.manifest.identity.tenantId,
      ownerNamespace: primaryScopeOf(env).ownerNamespace,
      requiredScopes: ['storage.admin'],
      allowedScopes: ['storage.admin'],
      keyId: env.cleanupKey.keyId,
      publicKey: env.cleanupKey.publicKeyPem,
    },
    {
      clientId: second.clientId,
      environment: env.manifest.identity.environment,
      tenantId: env.manifest.identity.tenantId,
      ownerNamespace: `ns_${env.runId}_second`,
      requiredScopes: second.requiredScopes,
      keyId: second.keyId,
      publicKey: second.publicKey,
    },
  ]
  if (env.platformAuthMode === 'old-dual') {
    clients.push({
      clientId: env.rotatedKey.clientId,
      environment: env.manifest.identity.environment,
      tenantId: env.manifest.identity.tenantId,
      requiredScopes: env.manifest.identity.primary.requiredScopes,
      keyId: env.rotatedKey.keyId,
      publicKey: env.rotatedKey.publicKeyPem,
    })
  }
  return JSON.stringify(clients)
}

function serviceTargetOf(env: RecoveryEnvironment): ServiceTarget {
  return {
    runId: env.runId,
    workspace: env.workspaceA,
    databaseName: env.state.databaseName,
    ports: env.servicePorts,
    secrets: env.secrets,
    manifest: env.manifest,
    runtimeSecrets: env.runtimeSecrets,
  }
}

function primaryScopeOf(env: RecoveryEnvironment) {
  const scope =
    env.state.scopes.find((item) => item.identityKey === 'multi' && item.workbench === 'cy') ??
    env.state.scopes[0]
  if (scope === undefined) throw new IntegrationError('SCOPE_MISSING', '缺少合成工作台范围')
  return scope
}

function capacityPolicyOf(env: RecoveryEnvironment): string {
  const scope = primaryScopeOf(env)
  return JSON.stringify({
    apps: {
      [scope.ownerNamespace]: {
        maxActive: 1,
        maxQueued: 1,
        ...(env.capacityTimeoutMs === undefined
          ? {}
          : { timeoutMs: env.capacityTimeoutMs, queueTimeoutMs: env.capacityTimeoutMs }),
      },
    },
  })
}

export function platformEnvOf(env: RecoveryEnvironment): Record<string, string> {
  const base = buildPlatformApiEnv(serviceTargetOf(env))
  const envValue: Record<string, string> = {
    ...base,
    PLATFORM_EXECUTION_DISPATCH: 'external',
    PLATFORM_API_TRUST_PROXY: 'true',
    PLATFORM_CAPACITY_POLICY: capacityPolicyOf(env),
    // 手动回收用例独占短超时窗口。另起一单验证重启时的自动扫描。
    ...(env.capacityTimeoutMs === undefined ? {} : { PLATFORM_RECOVERY_INTERVAL_MS: '60000' }),
    PLATFORM_STORAGE_ROOT: env.storageRoot,
    PLATFORM_STORAGE_PART_SIZE_BYTES: '32768',
    PLATFORM_STORAGE_MAX_OBJECT_BYTES: '8388608',
    PLATFORM_STORAGE_UPLOAD_SESSION_TTL_MS: '3000',
    PLATFORM_STORAGE_GRACE_MS: '0',
    PLATFORM_STORAGE_RETENTION_MS: '0',
    PLATFORM_SERVICE_JWT_CLIENTS: platformClientsOf(env),
  }
  if (env.platformAuthMode === 'rotated-only') {
    envValue.PLATFORM_SERVICE_JWT_PUBLIC_KEY = env.rotatedKey.publicKeyPem
    envValue.PLATFORM_SERVICE_JWT_KEY_ID = env.rotatedKey.keyId
  }
  return envValue
}

export function workerEnvOf(env: RecoveryEnvironment): Record<string, string> {
  const base = buildWorkerEnv(serviceTargetOf(env))
  return {
    ...base,
    PLATFORM_WORKER_WORK_DIR: resolvePath(env.activeWorkspace, 'worker-work'),
    // 仅本地合成演练的 Worker 需要访问环回 HTTPS 代理签发的素材授权地址。
    PLATFORM_MEDIA_ALLOW_PRIVATE_NETWORK: 'true',
    NODE_EXTRA_CA_CERTS: env.tls.certPath,
  }
}

export function businessEnvOf(env: RecoveryEnvironment, proxyUrl: string): Record<string, string> {
  const base = buildBusinessApiEnv(serviceTargetOf(env))
  const envValue: Record<string, string> = {
    ...base,
    TC_PLATFORM_BASE_URL: proxyUrl,
    OPTISENSUS_PREVIEW_CACHE_DIR: resolvePath(env.activeWorkspace, 'preview-cache'),
    NODE_EXTRA_CA_CERTS: env.tls.certPath,
  }
  if (env.authMode === 'rotated') {
    envValue.OPTISENSUS_SERVICE_JWT_PRIVATE_KEY = env.rotatedKey.privateKeyPem
    envValue.OPTISENSUS_SERVICE_JWT_KEY_ID = env.rotatedKey.keyId
  }
  return envValue
}

export function redactionSecretsOf(env: RecoveryEnvironment): string[] {
  return secretValuesOf(
    env.secrets,
    env.runtimeSecrets,
    env.rotatedKey,
    env.workerKey,
    env.cleanupKey,
  ).filter((value) => value.length >= 4)
}

export function serviceUrls(env: RecoveryEnvironment): RunningServices['urls'] {
  const ports = env.servicePorts
  return {
    platformApi: `http://127.0.0.1:${ports.platformApi}`,
    platformWorker: `http://127.0.0.1:${ports.platformWorker}`,
    businessApi: `http://127.0.0.1:${ports.businessApi}`,
    proxy: '',
  }
}
