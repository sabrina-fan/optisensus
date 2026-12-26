import { requireWorkerKeys } from './batch-state.mts'
import { IntegrationError, isRecord, type JsonRecord } from './safety.mts'
import type { BatchContext } from './prepare-ops.mts'
import { serviceUrls } from './service-env.mts'
import { collectServiceChecks } from './service-checks.mts'
import { verifyIdentityIsolation } from './identity-verify.mts'
import { verifyStorage } from './storage-verify.mts'
import type { FixtureScope } from './fixture-rows.mts'

export type BatchVerifyInput = { context: BatchContext }

export async function verifyBatch(input: BatchVerifyInput): Promise<JsonRecord> {
  const { runId, secrets, state, manifest, runtimeSecrets } = input.context
  const urls = serviceUrls(state.ports)
  const workerPrivateKeys = requireWorkerKeys(secrets)
  const checks = await collectServiceChecks({ ports: state.ports, workerToken: secrets.workerToken })
  const identity = await verifyIdentityIsolation({
    workerPrivateKeys,
    manifest,
    runtimeSecrets,
    platformBaseUrl: urls.platformApi,
    runId,
  })
  const storage = await verifyStorage({
    manifest,
    runtimeSecrets,
    platformBaseUrl: urls.platformApi,
    runId,
  })
  return { status: 'ok', testRunId: runId, checks, identity, storage }
}

function requireDistinct(label: string, left: unknown, right: unknown): void {
  if (left === right) {
    throw new IntegrationError('BATCH_ISOLATION_FAILED', `并行两批的 ${label} 发生重叠`)
  }
}

function portValues(context: BatchContext): number[] {
  const { ports } = context.state
  return [ports.platformApi, ports.platformWorker, ports.businessApi, ports.web]
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

function scopeValues(scopes: readonly FixtureScope[]): Record<string, string[]> {
  return {
    workspaceIds: unique(scopes.map((scope) => scope.workspaceId)),
    projectIds: unique(scopes.map((scope) => scope.projectId)),
    assetIds: unique(scopes.map((scope) => scope.assetId)),
    ownerNamespaces: unique(scopes.map((scope) => scope.ownerNamespace)),
    pricingRuleIds: unique(scopes.map((scope) => scope.pricingRuleId)),
    versionIds: unique(scopes.flatMap((scope) => scope.versions.map((version) => version.versionId))),
    budgetAccountIds: unique(scopes.flatMap((scope) => scope.budgetAccountIds.map((item) => item.id))),
  }
}

function mergedScopeValues(a: BatchContext, b: BatchContext): Record<string, string[]> {
  const left = scopeValues(a.state.scopes)
  const right = scopeValues(b.state.scopes)
  const out: Record<string, string[]> = {}
  for (const key of Object.keys(left)) out[key] = [...(left[key] ?? []), ...(right[key] ?? [])]
  return out
}

function disjointCounts(a: BatchContext, b: BatchContext): JsonRecord {
  const merged = mergedScopeValues(a, b)
  const counts: JsonRecord = {}
  for (const [key, values] of Object.entries(merged)) {
    if (new Set(values).size !== values.length) {
      throw new IntegrationError('BATCH_ISOLATION_FAILED', `并行两批的 ${key} 存在重叠`)
    }
    counts[key] = values.length
  }
  const userIds = [...Object.values(a.state.users), ...Object.values(b.state.users)]
  if (new Set(userIds).size !== userIds.length) {
    throw new IntegrationError('BATCH_ISOLATION_FAILED', '并行两批的合成用户标识存在重叠')
  }
  counts.identityUserIds = userIds.length
  return counts
}

function assertPathAndPrefixIsolation(a: BatchContext, b: BatchContext): void {
  const pairs: [string, unknown, unknown][] = [
    ['workspace', a.workspace, b.workspace],
    ['databaseName', a.state.databaseName, b.state.databaseName],
    ['runtimeDatabaseName', a.manifest.databaseName, b.manifest.databaseName],
    ['postgresPort', a.state.postgresPort, b.state.postgresPort],
    ['redisPort', a.state.redisPort, b.state.redisPort],
    ['queuePrefix', a.manifest.queuePrefix, b.manifest.queuePrefix],
    ['namespacePrefix', a.manifest.namespacePrefix, b.manifest.namespacePrefix],
    ['objectPrefix', a.manifest.objectPrefix, b.manifest.objectPrefix],
    ['recordPrefix', a.manifest.recordPrefix, b.manifest.recordPrefix],
    ['storageRoot', a.manifest.storageRoot, b.manifest.storageRoot],
    ['tmpDir', a.manifest.tmpDir, b.manifest.tmpDir],
  ]
  for (const [label, left, right] of pairs) requireDistinct(label, left, right)
}

function allPorts(a: BatchContext, b: BatchContext): number[] {
  return [
    ...portValues(a),
    ...portValues(b),
    a.state.postgresPort,
    a.state.redisPort,
    b.state.postgresPort,
    b.state.redisPort,
  ]
}

export function assertBatchIsolation(a: BatchContext, b: BatchContext): JsonRecord {
  assertPathAndPrefixIsolation(a, b)
  const ports = allPorts(a, b)
  if (new Set(ports).size !== ports.length) {
    throw new IntegrationError('BATCH_ISOLATION_FAILED', '并行两批的端口分配存在重叠')
  }
  if (!isRecord(a.state.ports) || !isRecord(b.state.ports)) {
    throw new IntegrationError('BATCH_ISOLATION_FAILED', '两批服务端口状态不完整')
  }
  return {
    isolated: true,
    fields: [
      'workspace',
      'databaseName',
      'runtimeDatabaseName',
      'postgresPort',
      'redisPort',
      'servicePorts',
      'queuePrefix',
      'namespacePrefix',
      'objectPrefix',
      'recordPrefix',
      'storageRoot',
      'tmpDir',
      'identityUserIds',
      'scopes',
    ],
    uniqueIdCounts: disjointCounts(a, b),
    ports: {
      a: { service: portValues(a), postgres: a.state.postgresPort, redis: a.state.redisPort },
      b: { service: portValues(b), postgres: b.state.postgresPort, redis: b.state.redisPort },
    },
  }
}
