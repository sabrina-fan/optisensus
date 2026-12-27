import { requireWorkerKeys } from './batch-state.mts'
import { resolve } from 'node:path'
import type { BatchSecrets, BatchState, ServicePorts } from './batch-state.mts'
import {
  generateBatchSecrets,
  pathExists,
  readBatchSecrets,
  readBatchState,
  readOptionalBatchSecrets,
  statePaths,
  writeBatchSecrets,
  writeBatchState,
} from './batch-state.mts'
import { startComposeProject, type RegisterComposeCleanup } from './compose.mts'
import { ensureBatchControls } from './controls.mts'
import { writeSafeEvidence } from './evidence.mts'
import { batchDatabaseName, provisionAndSeedBusiness } from './fixtures.mts'
import { buildFixturePlan, type FixtureRows, type FixtureScope } from './fixture-rows.mts'
import { allocateServicePorts } from './services.mts'
import { invokeRuntimeCli } from './runtime-cli.mts'
import {
  readRuntimeManifest,
  readRuntimeSecrets,
  runtimeEvidencePath,
  type RuntimeManifest,
  type RuntimeSecrets,
} from './runtime-files.mts'
import {
  IntegrationError,
  ensureDir,
  isRecord,
  resolveWorkspace,
  secretValuesOf,
  validateRunId,
  validateTarget,
  type JsonRecord,
} from './safety.mts'

const PLACEHOLDER_ADMIN = 'postgresql://placeholder@127.0.0.1:5432/postgres'
const PLACEHOLDER_REDIS = 'redis://127.0.0.1:6379/0'

export type BatchContext = {
  runId: string
  workspace: string
  secrets: BatchSecrets
  state: BatchState
  manifest: RuntimeManifest
  runtimeSecrets: RuntimeSecrets
}

export type PrepareBatchInput = {
  runId: string
  workspace: string
  repoRoot: string
  runtimeRoot: string
  target?: string
  usedPorts?: Set<number>
  onComposeStarted?: RegisterComposeCleanup
}

function registerPorts(ports: ServicePorts, used: Set<number>): void {
  const values = [ports.platformApi, ports.platformWorker, ports.businessApi, ports.web]
  for (const value of values) {
    if (used.has(value)) throw new IntegrationError('PORT_CONFLICT', '服务端口与已分配端口冲突')
  }
  for (const value of values) used.add(value)
}

async function readExistingState(workspace: string, runId: string): Promise<BatchState | undefined> {
  if (!(await pathExists(statePaths(workspace).state))) return undefined
  return readBatchState(workspace, runId)
}

async function servicePortsFor(existing: BatchState | undefined, used: Set<number>): Promise<ServicePorts> {
  if (existing) {
    registerPorts(existing.ports, used)
    return existing.ports
  }
  return allocateServicePorts(used)
}

function nextState(input: {
  runId: string
  target: 'local-synthetic'
  databaseName: string
  batchLabel: string
  ports: ServicePorts
  postgresPort: number
  redisPort: number
  userIds: BatchState['users']
  scopes: FixtureScope[]
  existing: BatchState | undefined
  seed: {
    createdAuthUsers: number
    createdRows: Record<string, number>
    createdTotal: number
    provisioned: boolean
  }
}): BatchState {
  const { existing, seed } = input
  return {
    testRunId: input.runId,
    target: input.target,
    databaseName: input.databaseName,
    batchLabel: input.batchLabel,
    ports: input.ports,
    postgresPort: input.postgresPort,
    redisPort: input.redisPort,
    users: input.userIds,
    scopes: input.scopes,
    preparedAt: new Date().toISOString(),
    ...(existing?.started === true ? { started: true } : {}),
    ...(existing?.servicePids === undefined ? {} : { servicePids: existing.servicePids }),
    ...(existing?.cleanup === undefined ? {} : { cleanup: existing.cleanup }),
    lastSeed: {
      provisioned: seed.provisioned,
      createdAuthUsers: seed.createdAuthUsers,
      createdRows: seed.createdRows,
      createdTotal: seed.createdTotal,
    },
  }
}

function baselineEvidence(input: {
  runId: string
  target: 'local-synthetic'
  state: BatchState
  manifest: RuntimeManifest
  controls: JsonRecord
  createdRows: Record<string, number>
  generatedAt: string
}): JsonRecord {
  return {
    testRunId: input.runId,
    kind: 'optisensus-prepare-evidence',
    target: input.target,
    generatedAt: input.generatedAt,
    databaseName: input.state.databaseName,
    batchLabel: input.state.batchLabel,
    servicePorts: input.state.ports,
    postgresPort: input.state.postgresPort,
    redisPort: input.state.redisPort,
    runtime: {
      databaseName: input.manifest.databaseName,
      queuePrefix: input.manifest.queuePrefix,
      namespacePrefix: input.manifest.namespacePrefix,
      recordPrefix: input.manifest.recordPrefix,
      objectPrefix: input.manifest.objectPrefix,
      storageRoot: input.manifest.storageRoot,
      tmpDir: input.manifest.tmpDir,
    },
    scopes: input.state.scopes,
    controls: input.controls,
    lastSeed: { createdRows: input.createdRows, createdTotal: input.state.lastSeed?.createdTotal },
  }
}

function safeRows(rows: FixtureRows): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [key, value] of Object.entries(rows)) out[key] = value.length
  return out
}

export async function loadBatch(rawRunId: string, rawWorkspace: string): Promise<BatchContext> {
  const runId = validateRunId(rawRunId)
  const workspace = resolveWorkspace(rawWorkspace, 'workspace')
  const secrets = await readBatchSecrets(workspace, runId)
  const state = await readBatchState(workspace, runId)
  if (state.databaseName !== batchDatabaseName(runId)) {
    throw new IntegrationError('STATE_INVALID', '业务测试数据库名与 testRunId 派生值不一致')
  }
  const manifest = await readRuntimeManifest(workspace, runId)
  const runtimeSecrets = await readRuntimeSecrets(workspace, runId)
  return { runId, workspace, secrets, state, manifest, runtimeSecrets }
}

async function openCompose(
  workspace: string,
  runId: string,
  onComposeStarted?: RegisterComposeCleanup,
): Promise<{ secrets: BatchSecrets; compose: Awaited<ReturnType<typeof startComposeProject>> }> {
  const existing = await readOptionalBatchSecrets(workspace, runId)
  const baseSecrets = existing ?? generateBatchSecrets(runId, PLACEHOLDER_ADMIN, PLACEHOLDER_REDIS)
  requireWorkerKeys(baseSecrets)
  const compose = await startComposeProject(
    runId,
    {
      postgresPassword: baseSecrets.postgresPassword,
      redisPassword: baseSecrets.redisPassword,
    },
    onComposeStarted,
  )
  const secrets: BatchSecrets = {
    ...baseSecrets,
    adminUrl: compose.postgresUrl,
    redisUrl: compose.redisUrl,
  }
  await writeBatchSecrets(workspace, secrets)
  return { secrets, compose }
}

async function prepareRuntime(
  input: { runtimeRoot: string; workspace: string; runId: string; target: 'local-synthetic' },
  secrets: BatchSecrets,
): Promise<{ runtimeResult: JsonRecord; manifest: RuntimeManifest; runtimeSecrets: RuntimeSecrets }> {
  const runtimeResult = await invokeRuntimeCli({
    runtimeRoot: input.runtimeRoot,
    workspace: input.workspace,
    runId: input.runId,
    command: 'prepare',
    adminUrl: secrets.adminUrl,
    redisUrl: secrets.redisUrl,
    target: input.target,
  })
  const manifest = await readRuntimeManifest(input.workspace, input.runId)
  const runtimeSecrets = await readRuntimeSecrets(input.workspace, input.runId)
  return { runtimeResult, manifest, runtimeSecrets }
}

async function seedAndControls(input: {
  runId: string
  workspace: string
  runtimeRoot: string
  secrets: BatchSecrets
  webPort: number
}): Promise<{
  seed: Awaited<ReturnType<typeof provisionAndSeedBusiness>>
  plan: ReturnType<typeof buildFixturePlan>
  controls: JsonRecord
}> {
  const seed = await provisionAndSeedBusiness({
    runId: input.runId,
    secrets: input.secrets,
    webPort: input.webPort,
  })
  const plan = buildFixturePlan(input.runId, seed.userIds)
  const controls = await ensureBatchControls({
    runId: input.runId,
    workspace: input.workspace,
    adminUrl: input.secrets.adminUrl,
    redisUrl: input.secrets.redisUrl,
    runtimeRoot: input.runtimeRoot,
  })
  return { seed, plan, controls }
}

async function commitPreparedState(input: {
  workspace: string
  runId: string
  target: 'local-synthetic'
  state: BatchState
  manifest: RuntimeManifest
  controls: JsonRecord
  seed: Awaited<ReturnType<typeof provisionAndSeedBusiness>>
  secrets: BatchSecrets
  runtimeSecrets: RuntimeSecrets
  generatedAt: string
}): Promise<void> {
  await writeBatchState(input.workspace, input.state)
  await writeSafeEvidence(
    runtimeEvidencePath(input.workspace),
    baselineEvidence({
      runId: input.runId,
      target: input.target,
      state: input.state,
      manifest: input.manifest,
      controls: input.controls,
      createdRows: input.seed.createdRows,
      generatedAt: input.generatedAt,
    }),
    secretValuesOf(input.secrets, input.runtimeSecrets),
  )
}

function prepareSummary(input: {
  runId: string
  target: 'local-synthetic'
  workspace: string
  compose: Awaited<ReturnType<typeof startComposeProject>>
  ports: ServicePorts
  state: BatchState
  manifest: RuntimeManifest
  runtimeResult: JsonRecord
  seed: Awaited<ReturnType<typeof provisionAndSeedBusiness>>
  plan: ReturnType<typeof buildFixturePlan>
  controls: JsonRecord
}): JsonRecord {
  const { manifest, seed, plan, state } = input
  return {
    status: 'ok',
    testRunId: input.runId,
    target: input.target,
    workspace: input.workspace,
    databaseName: state.databaseName,
    batchLabel: state.batchLabel,
    postgresPort: input.compose.postgresPort,
    redisPort: input.compose.redisPort,
    servicePorts: input.ports,
    runtime: {
      reused: isRecord(input.runtimeResult) && input.runtimeResult.reused === true,
      spaceId: input.runtimeResult.spaceId,
      databaseName: manifest.databaseName,
      queuePrefix: manifest.queuePrefix,
      namespacePrefix: manifest.namespacePrefix,
      objectPrefix: manifest.objectPrefix,
      recordPrefix: manifest.recordPrefix,
      storageRoot: manifest.storageRoot,
      tmpDir: manifest.tmpDir,
    },
    business: {
      provisioned: seed.provisioned,
      createdAuthUsers: seed.createdAuthUsers,
      createdRows: seed.createdRows,
      createdTotal: seed.createdTotal,
      countsBefore: seed.countsBefore,
      countsAfter: seed.countsAfter,
    },
    controls: input.controls,
    scopes: plan.scopes,
    users: seed.userIds,
    fixtureRowCounts: safeRows(plan.rows),
    preparedAt: state.preparedAt,
  }
}

export async function prepareBatch(input: PrepareBatchInput): Promise<JsonRecord> {
  const target = validateTarget(input.target)
  const runId = validateRunId(input.runId)
  const workspace = resolveWorkspace(input.workspace, 'workspace')
  const repoRoot = resolve(input.repoRoot)
  const runtimeRoot = resolve(input.runtimeRoot)
  await ensureDir(workspace, 0o700)
  const existingState = await readExistingState(workspace, runId)
  const { secrets, compose } = await openCompose(workspace, runId, input.onComposeStarted)
  const ports = await servicePortsFor(existingState, input.usedPorts ?? new Set<number>())
  const runtime = await prepareRuntime({ runtimeRoot, workspace, runId, target }, secrets)
  const { seed, plan, controls } = await seedAndControls({
    runId,
    workspace,
    runtimeRoot,
    secrets,
    webPort: ports.web,
  })
  const state = nextState({
    runId,
    target,
    databaseName: seed.databaseName,
    batchLabel: seed.batchLabel,
    ports,
    postgresPort: compose.postgresPort,
    redisPort: compose.redisPort,
    userIds: seed.userIds,
    scopes: plan.scopes,
    existing: existingState,
    seed,
  })
  const generatedAt = new Date().toISOString()
  await commitPreparedState({
    workspace,
    runId,
    target,
    state,
    manifest: runtime.manifest,
    controls,
    seed,
    secrets,
    runtimeSecrets: runtime.runtimeSecrets,
    generatedAt,
  })
  void repoRoot
  return prepareSummary({
    runId,
    target,
    workspace,
    compose,
    ports,
    state,
    manifest: runtime.manifest,
    runtimeResult: runtime.runtimeResult,
    seed,
    plan,
    controls,
  })
}

export function batchResourceSummary(context: BatchContext): JsonRecord {
  const { state, manifest } = context
  return {
    testRunId: context.runId,
    target: state.target,
    databaseName: state.databaseName,
    batchLabel: state.batchLabel,
    postgresPort: state.postgresPort,
    redisPort: state.redisPort,
    servicePorts: state.ports,
    runtimeDatabaseName: manifest.databaseName,
    runtime: {
      queuePrefix: manifest.queuePrefix,
      namespacePrefix: manifest.namespacePrefix,
      objectPrefix: manifest.objectPrefix,
      recordPrefix: manifest.recordPrefix,
      storageRoot: manifest.storageRoot,
      tmpDir: manifest.tmpDir,
    },
    workspaceControlFile: `control/keep-${context.runId}.txt`,
    scopes: state.scopes,
    users: state.users,
  }
}
