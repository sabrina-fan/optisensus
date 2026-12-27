import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { signServiceToken } from '../../../../tools/dev/integration/jwt.mts'
import type { RuntimeManifest } from '../../../../tools/dev/integration/runtime-files.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'

export const WORKBENCHES = ['ic', 'cy', 'jm'] as const
export type Workbench = (typeof WORKBENCHES)[number]

export const FINAL_COS_PREFIX = 'recordings/optisensus/'
export const MP005_VERSION = '0.8.0'

export type JsonRecord = Record<string, unknown>

export function recordOf(value: unknown, label: string): JsonRecord {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value), `${label} 应为对象`)
  return value as JsonRecord
}

export function requiredEnv(name: string): string {
  const value = process.env[name]
  assert.ok(value !== undefined && value.trim().length > 0, `缺少环境变量 ${name}`)
  return value
}

export function newRunId(): string {
  const day = new Date().toISOString().slice(2, 10).replaceAll('-', '')
  return `qaload-${day}-${randomBytes(4).toString('hex')}`
}

export function shortTag(runId: string): string {
  return runId.split('-').at(-1) ?? runId
}

export function countOf(value: unknown): number {
  assert.ok(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0, '计数应为非负整数')
  return value
}

export async function platformJson(
  url: string,
  options: {
    token: string
    method?: string
    body?: Record<string, unknown>
    catalogClientId?: string
  },
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url, {
    method: options.method ?? 'GET',
    headers: {
      authorization: `Bearer ${options.token}`,
      'x-trace-id': 'qa-shared-real-external',
      ...(options.catalogClientId === undefined ? {} : { 'x-catalog-client-id': options.catalogClientId }),
      ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  })
  const text = await response.text()
  let body: unknown = text
  try {
    body = JSON.parse(text) as unknown
  } catch {
    // 只保留非敏感的状态码；失败时不会输出响应正文或签名地址。
  }
  return { status: response.status, body }
}

export function platformErrorCode(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined
  const code = (body as JsonRecord).code
  return typeof code === 'string' ? code : undefined
}

export async function assertServiceOutputClean(
  env: QaLoadEnvironment,
  extraSecrets: readonly string[],
): Promise<void> {
  const output = Object.values(env.serviceTails()).join('\n')
  for (const secret of [...env.secrets, ...extraSecrets]) {
    if (secret.length < 8) continue
    assert.equal(output.includes(secret), false, '服务日志不得包含受限配置值')
  }
}

export function createStorageCleanupClient(runId: string) {
  const pair = generateKeyPairSync('ed25519')
  const clientId = `qa-shared-cleanup-${runId}`
  const keyId = `${clientId}-key`
  const privateKeyPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  return {
    grant(manifest: RuntimeManifest) {
      return {
        clientId,
        keyId,
        environment: manifest.identity.environment,
        tenantId: manifest.identity.tenantId,
        identityType: 'storage-cleanup',
        cleanupClientId: manifest.identity.primary.clientId,
        requiredScopes: ['storage.admin'],
        allowedScopes: ['storage.admin'],
        publicKey,
      }
    },
    token(manifest: RuntimeManifest, ownerNamespace: string): string {
      return signServiceToken({
        clientId,
        keyId,
        environment: manifest.identity.environment,
        tenantId: manifest.identity.tenantId,
        issuer: manifest.identity.issuer,
        audience: manifest.identity.audience,
        privateKeyPem,
        ownerNamespace,
        actorId: 'qa-shared-cleanup',
        scope: 'storage.admin',
        ttlSeconds: 60,
      }).token
    },
  }
}

export function modelAdminFor(runId: string) {
  const pair = generateKeyPairSync('ed25519')
  const clientId = `qa-shared-model-admin-${runId}`
  const keyId = `${clientId}-key`
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const privateKeyPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  return {
    env(manifest: RuntimeManifest): Record<string, string> {
      return {
        PLATFORM_MODEL_ADMIN_JWT_PUBLIC_KEY: publicKey,
        PLATFORM_MODEL_ADMIN_JWT_KEY_ID: keyId,
        PLATFORM_MODEL_ADMIN_JWT_CLIENT_ID: clientId,
        PLATFORM_MODEL_ADMIN_JWT_ENVIRONMENT: manifest.identity.environment,
        PLATFORM_MODEL_ADMIN_JWT_TENANT_ID: manifest.identity.tenantId,
        PLATFORM_MODEL_ADMIN_JWT_CATALOG_CLIENT_ID: manifest.identity.primary.clientId,
      }
    },
    token(manifest: RuntimeManifest, ownerNamespace: string): string {
      return signServiceToken({
        privateKeyPem,
        keyId,
        clientId,
        issuer: manifest.identity.issuer,
        audience: manifest.identity.audience,
        environment: manifest.identity.environment,
        tenantId: manifest.identity.tenantId,
        ownerNamespace,
        scope: 'model.admin',
        actorId: 'qa-shared-model-admin',
        ttlSeconds: 60,
      }).token
    },
  }
}
