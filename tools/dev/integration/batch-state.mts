import { generateWorkerKeys, type WorkerKeys } from './worker-identity.mts'
import { randomBytes } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ROLE_NAMES, type RolePasswords } from '../../../infrastructure/database/src/index.mts'
import type { FixtureScope } from './fixture-rows.mts'
import { IDENTITIES, type IdentityKey } from './identities.mts'
import {
  IntegrationError,
  assertLoopbackUrl,
  isRecord,
  readJsonRecord,
  writeJson,
  type JsonRecord,
} from './safety.mts'

export type ServicePorts = {
  platformApi: number
  platformWorker: number
  businessApi: number
  web: number
}

export type BatchSecrets = {
  testRunId: string
  adminUrl: string
  redisUrl: string
  postgresPassword: string
  redisPassword: string
  rolePasswords: RolePasswords
  identityPasswords: Record<IdentityKey, string>
  sessionSecret: string
  adminToken: string
  workerPrivateKeys?: WorkerKeys
  workerToken: string
  storageSigningSecret: string
}

export type BatchState = {
  testRunId: string
  target: 'local-synthetic'
  databaseName: string
  batchLabel: string
  ports: ServicePorts
  postgresPort: number
  redisPort: number
  users: Record<IdentityKey, string>
  scopes: FixtureScope[]
  preparedAt: string
  started?: boolean
  servicePids?: Record<string, number>
  cleanup?: JsonRecord
  lastSeed?: JsonRecord
}

export function statePaths(workspace: string): {
  state: string
  secrets: string
  stateDir: string
} {
  const stateDir = resolve(workspace)
  return {
    stateDir,
    state: resolve(stateDir, 'optisensus-state.json'),
    secrets: resolve(stateDir, 'optisensus-secrets.json'),
  }
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function randomPassword(prefix = ''): string {
  return `${prefix}${randomBytes(24).toString('hex')}`
}

export function generateBatchSecrets(runId: string, adminUrl: string, redisUrl: string): BatchSecrets {
  const rolePasswords = Object.fromEntries(
    ROLE_NAMES.map((role) => [role, randomPassword()]),
  ) as RolePasswords
  const identityPasswords = Object.fromEntries(
    IDENTITIES.map((identity) => [identity.key, randomPassword('Syn-')]),
  ) as Record<IdentityKey, string>
  return {
    testRunId: runId,
    adminUrl,
    redisUrl,
    postgresPassword: randomPassword(),
    redisPassword: randomPassword(),
    rolePasswords,
    identityPasswords,
    sessionSecret: randomPassword(),
    adminToken: randomPassword(),
    workerPrivateKeys: generateWorkerKeys(),
    workerToken: randomPassword(),
    storageSigningSecret: randomPassword(),
  }
}

function requireString(record: JsonRecord, key: string): string {
  const value = record[key]
  if (typeof value !== 'string' || value.length === 0) {
    throw new IntegrationError('SECRETS_INVALID', `本地测试密钥字段 ${key} 缺失`)
  }
  return value
}

export function requireWorkerKeys(secrets: BatchSecrets): WorkerKeys {
  if (!secrets.workerPrivateKeys)
    throw new IntegrationError('SECRETS_INVALID', '缺少独立执行身份，请使用新批次')
  return secrets.workerPrivateKeys
}

function parseWorkerKeys(keys: unknown): Pick<BatchSecrets, 'workerPrivateKeys'> {
  if (keys === undefined) return {}
  if (!isRecord(keys)) throw new IntegrationError('SECRETS_INVALID', '联调执行身份无效')
  return {
    workerPrivateKeys: {
      primary: requireString(keys, 'primary'),
      second: requireString(keys, 'second'),
      browser: requireString(keys, 'browser'),
    },
  }
}

function parseSecrets(record: JsonRecord, runId: string): BatchSecrets {
  if (record.testRunId !== runId) {
    throw new IntegrationError('SECRETS_MISMATCH', '本地测试密钥文件的 testRunId 与本次操作不一致')
  }
  const adminUrl = requireString(record, 'adminUrl')
  const redisUrl = requireString(record, 'redisUrl')
  assertLoopbackUrl(adminUrl, 'postgres')
  assertLoopbackUrl(redisUrl, 'redis')
  const rolePasswords = record.rolePasswords
  const identityPasswords = record.identityPasswords
  if (!isRecord(rolePasswords) || !isRecord(identityPasswords)) {
    throw new IntegrationError('SECRETS_INVALID', '本地测试密钥文件缺少角色或身份密码')
  }
  const roles = Object.fromEntries(
    ROLE_NAMES.map((role) => {
      const value = rolePasswords[role]
      if (typeof value !== 'string' || value.length === 0) {
        throw new IntegrationError('SECRETS_INVALID', `缺少角色 ${role} 的本地密码`)
      }
      return [role, value]
    }),
  ) as RolePasswords
  const identities = Object.fromEntries(
    IDENTITIES.map((identity) => {
      const value = identityPasswords[identity.key]
      if (typeof value !== 'string' || value.length === 0) {
        throw new IntegrationError('SECRETS_INVALID', `缺少身份 ${identity.key} 的本地密码`)
      }
      return [identity.key, value]
    }),
  ) as Record<IdentityKey, string>
  return {
    testRunId: runId,
    adminUrl,
    redisUrl,
    postgresPassword: requireString(record, 'postgresPassword'),
    redisPassword: requireString(record, 'redisPassword'),
    rolePasswords: roles,
    identityPasswords: identities,
    sessionSecret: requireString(record, 'sessionSecret'),
    adminToken: requireString(record, 'adminToken'),
    ...parseWorkerKeys(record.workerPrivateKeys),
    workerToken: requireString(record, 'workerToken'),
    storageSigningSecret: requireString(record, 'storageSigningSecret'),
  }
}

export async function readOptionalBatchSecrets(
  workspace: string,
  runId: string,
): Promise<BatchSecrets | undefined> {
  const path = statePaths(workspace).secrets
  if (!(await pathExists(path))) return undefined
  const record = await readJsonRecord(path, 'SECRETS_MISSING', '本地测试密钥文件')
  return parseSecrets(record, runId)
}

export async function readBatchSecrets(workspace: string, runId: string): Promise<BatchSecrets> {
  const secrets = await readOptionalBatchSecrets(workspace, runId)
  if (secrets === undefined) {
    throw new IntegrationError('SECRETS_MISSING', '本地测试密钥文件不存在，须先执行 prepare')
  }
  return secrets
}

export async function writeBatchSecrets(workspace: string, secrets: BatchSecrets): Promise<void> {
  await writeJson(statePaths(workspace).secrets, secrets, 0o600)
}

export async function writeBatchState(workspace: string, state: BatchState): Promise<void> {
  await writeJson(statePaths(workspace).state, state, 0o600)
}

export async function readBatchState(workspace: string, runId: string): Promise<BatchState> {
  const record = await readJsonRecord(statePaths(workspace).state, 'STATE_MISSING', '本地测试状态文件')
  if (record.testRunId !== runId) {
    throw new IntegrationError('STATE_MISMATCH', '本地测试状态文件的 testRunId 与本次操作不一致')
  }
  if (record.target !== 'local-synthetic') {
    throw new IntegrationError('PRODUCTION_TARGET_REJECTED', '本地测试状态目标不是本机合成环境')
  }
  return record as unknown as BatchState
}
