import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { IntegrationError, assertLoopbackUrl, isRecord, readJsonRecord, type JsonRecord } from './safety.mts'

type RuntimeKeyGrant = {
  clientId: string
  keyId: string
  publicKey: string
  requiredScopes: string[]
}

type RuntimeIdentity = {
  issuer: string
  audience: string
  environment: string
  tenantId: string
  primary: RuntimeKeyGrant
  second: RuntimeKeyGrant
}

export type RuntimeManifest = {
  testRunId: string
  target: string
  databaseName: string
  queuePrefix: string
  namespacePrefix: string
  recordPrefix: string
  objectPrefix: string
  storageRoot: string
  tmpDir: string
  identity: RuntimeIdentity
  cleaned?: boolean
}

export type RuntimeSecrets = {
  testRunId: string
  runtimeUrl: string
  migrationUrl: string
  redisUrl: string | null
  primaryPrivateKeyPem: string
  secondPrivateKeyPem: string
}

export function runtimeEvidencePath(workspace: string): string {
  return resolve(workspace, 'runtime-evidence.json')
}

function textField(record: JsonRecord, key: string, label: string): string {
  const value = record[key]
  if (typeof value !== 'string' || value.length === 0) {
    throw new IntegrationError('RUNTIME_MANIFEST_INVALID', `${label}字段 ${key} 缺失`)
  }
  return value
}

function parseGrant(value: unknown, label: string): RuntimeKeyGrant {
  if (!isRecord(value)) throw new IntegrationError('RUNTIME_MANIFEST_INVALID', `${label} 授权格式无效`)
  const scopes = value.requiredScopes
  if (!Array.isArray(scopes) || scopes.some((item) => typeof item !== 'string')) {
    throw new IntegrationError('RUNTIME_MANIFEST_INVALID', `${label} requiredScopes 无效`)
  }
  return {
    clientId: textField(value, 'clientId', label),
    keyId: textField(value, 'keyId', label),
    publicKey: textField(value, 'publicKey', label),
    requiredScopes: scopes.map(String),
  }
}

function parseIdentity(value: unknown): RuntimeIdentity {
  if (!isRecord(value)) throw new IntegrationError('RUNTIME_MANIFEST_INVALID', '中台身份配置缺失')
  return {
    issuer: textField(value, 'issuer', '中台身份'),
    audience: textField(value, 'audience', '中台身份'),
    environment: textField(value, 'environment', '中台身份'),
    tenantId: textField(value, 'tenantId', '中台身份'),
    primary: parseGrant(value.primary, '主客户端'),
    second: parseGrant(value.second, '第二客户端'),
  }
}

export async function readRuntimeManifest(workspace: string, runId: string): Promise<RuntimeManifest> {
  const path = resolve(workspace, 'runtime', 'manifest.json')
  const record = await readJsonRecord(path, 'MANIFEST_MISSING', '中台运行清单')
  if (record.testRunId !== runId) {
    throw new IntegrationError('MANIFEST_MISMATCH', '中台运行清单的 testRunId 与本次操作不一致')
  }
  if (record.target !== 'local-synthetic') {
    throw new IntegrationError('PRODUCTION_TARGET_REJECTED', '中台运行清单目标不是本机合成环境')
  }
  return {
    testRunId: runId,
    target: 'local-synthetic',
    databaseName: textField(record, 'databaseName', '中台运行清单'),
    queuePrefix: textField(record, 'queuePrefix', '中台运行清单'),
    namespacePrefix: textField(record, 'namespacePrefix', '中台运行清单'),
    recordPrefix: textField(record, 'recordPrefix', '中台运行清单'),
    objectPrefix: textField(record, 'objectPrefix', '中台运行清单'),
    storageRoot: textField(record, 'storageRoot', '中台运行清单'),
    tmpDir: textField(record, 'tmpDir', '中台运行清单'),
    identity: parseIdentity(record.identity),
    ...(record.cleaned === true ? { cleaned: true } : {}),
  }
}

export async function readRuntimeSecrets(workspace: string, runId: string): Promise<RuntimeSecrets> {
  const path = resolve(workspace, 'runtime', 'secrets.json')
  const info = await stat(path).catch(() => undefined)
  if (info === undefined) {
    throw new IntegrationError('SECRETS_MISSING', '中台运行密钥文件不存在，须先执行 prepare')
  }
  if ((info.mode & 0o077) !== 0) {
    throw new IntegrationError('SECRETS_INSECURE', '中台运行密钥文件权限必须为 600')
  }
  const record = await readJsonRecord(path, 'SECRETS_MISSING', '中台运行密钥文件')
  if (record.testRunId !== runId) {
    throw new IntegrationError('SECRETS_MISMATCH', '中台密钥文件的 testRunId 与本次操作不一致')
  }
  const runtimeUrl = textField(record, 'runtimeUrl', '中台密钥')
  assertLoopbackUrl(runtimeUrl, 'postgres')
  const redisRaw = record.redisUrl
  if (redisRaw !== null && redisRaw !== undefined) {
    if (typeof redisRaw !== 'string') throw new IntegrationError('SECRETS_MISMATCH', '中台 Redis 地址无效')
    assertLoopbackUrl(redisRaw, 'redis')
  }
  return {
    testRunId: runId,
    runtimeUrl,
    migrationUrl: textField(record, 'migrationUrl', '中台密钥'),
    redisUrl: typeof redisRaw === 'string' ? redisRaw : null,
    primaryPrivateKeyPem: textField(record, 'primaryPrivateKeyPem', '中台密钥'),
    secondPrivateKeyPem: textField(record, 'secondPrivateKeyPem', '中台密钥'),
  }
}
