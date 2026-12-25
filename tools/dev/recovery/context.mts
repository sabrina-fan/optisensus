import { createServer } from 'node:net'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { generateKeyPairSync } from 'node:crypto'
import { resolve } from 'node:path'
import { writeFile, chmod, readFile } from 'node:fs/promises'
import {
  generateBatchSecrets,
  writeBatchSecrets,
  writeBatchState,
  type BatchSecrets,
  type BatchState,
  type ServicePorts,
} from '../integration/batch-state.mts'
import { ensureBatchControls } from '../integration/controls.mts'
import { workerWorkDir } from '../integration/service-env.mts'
import { ensureDir, IntegrationError, secretValuesOf, validateRunId } from '../integration/safety.mts'
import { buildFixturePlan } from '../integration/fixture-rows.mts'
import { provisionAndSeedBusiness } from '../integration/fixtures.mts'
import { invokeRuntimeCli } from '../integration/runtime-cli.mts'
import { readRuntimeManifest, readRuntimeSecrets } from '../integration/runtime-files.mts'
import {
  downRecoveryCompose,
  restartRecoveryCompose,
  startRecoveryCompose,
  type RecoveryComposePorts,
  type RecoveryComposeSecrets,
} from './compose.mts'
import type { PrepareInput, RecoveryEnvironment, RecoveryTls, RotatedKey } from './context-types.mts'

export * from './context-types.mts'
export * from './context-env.mts'
export * from './context-services.mts'

const PORT_RANGE_START = 20000
const PORT_RANGE_SIZE = 10000

function portAvailable(port: number): Promise<boolean> {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.once('error', () => resolvePort(false))
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolvePort(true))
    })
  })
}

export async function allocateDistinctPorts(count: number, used: Set<number>): Promise<number[]> {
  const out: number[] = []
  const offset = process.pid % PORT_RANGE_SIZE
  for (let scanned = 0; out.length < count && scanned < PORT_RANGE_SIZE; scanned += 1) {
    const port = PORT_RANGE_START + ((offset + scanned) % PORT_RANGE_SIZE)
    if (used.has(port)) continue
    if (!(await portAvailable(port))) continue
    used.add(port)
    out.push(port)
  }
  if (out.length !== count) {
    throw new IntegrationError('PORT_ALLOC_FAILED', '无法分配未占用的本机测试端口')
  }
  return out
}

function composeUrls(
  ports: RecoveryComposePorts,
  passwords: RecoveryComposeSecrets,
): { adminUrl: string; redisUrl: string } {
  const adminUrl = `postgresql://postgres:${encodeURIComponent(passwords.postgresPassword)}@127.0.0.1:${ports.postgresPort}/postgres`
  const redisUrl = `redis://:${encodeURIComponent(passwords.redisPassword)}@127.0.0.1:${ports.redisPort}/0`
  return { adminUrl, redisUrl }
}

function createRotatedKey(clientId: string, runId: string): RotatedKey {
  const pair = generateKeyPairSync('ed25519')
  const privateKeyPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  return {
    keyId: `qa-rec-${runId.slice(-6)}-rot`,
    clientId,
    privateKeyPem,
    publicKeyPem,
  }
}

async function createTlsMaterial(runRoot: string): Promise<RecoveryTls> {
  const tlsDir = resolve(runRoot, 'tls')
  await ensureDir(tlsDir, 0o700)
  const keyPath = resolve(tlsDir, 'server.key')
  const certPath = resolve(tlsDir, 'server.crt')
  await promisify(execFile)(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      '2',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1,DNS:localhost',
      '-addext',
      'basicConstraints=critical,CA:TRUE',
    ],
    { timeout: 20_000 },
  )
  await chmod(keyPath, 0o600)
  const cert = await readFile(certPath, 'utf8')
  const key = await readFile(keyPath, 'utf8')
  return { certPath, keyPath, cert, key }
}

function assertRuntimeArtifacts(runtimeRoot: string): void {
  if (!runtimeRoot.includes('tc-agent-runtime')) {
    throw new IntegrationError('RUNTIME_ROOT_INVALID', '中台根目录必须是只读的 tc-agent-runtime 检出')
  }
}

type WorkspacePaths = {
  readonly repoRoot: string
  readonly runtimeRoot: string
  readonly runRoot: string
  readonly workspaceA: string
  readonly workspaceB: string
  readonly evidenceDir: string
  readonly tls: RecoveryTls
  readonly used: Set<number>
}

async function prepareWorkspacePaths(input: PrepareInput, runId: string): Promise<WorkspacePaths> {
  const repoRoot = resolve(input.repoRoot)
  const runtimeRoot = resolve(input.runtimeRoot)
  assertRuntimeArtifacts(runtimeRoot)
  const runRoot = resolve(repoRoot, '.cache/recovery', runId)
  const workspaceA = resolve(runRoot, 'workspace-a')
  const workspaceB = resolve(runRoot, 'workspace-b')
  const evidenceDir = resolve(input.evidenceDir)
  const tls = await createTlsMaterial(runRoot)
  await ensureDir(runRoot, 0o700)
  await ensureDir(workspaceA, 0o700)
  await ensureDir(workspaceB, 0o700)
  await ensureDir(evidenceDir, 0o755)
  return { repoRoot, runtimeRoot, runRoot, workspaceA, workspaceB, evidenceDir, tls, used: new Set() }
}

type DataPlan = {
  readonly dbPorts: RecoveryComposePorts
  readonly passwords: RecoveryComposeSecrets
  readonly secrets: BatchSecrets
  readonly servicePorts: ServicePorts
}

async function prepareDataPlan(used: Set<number>, runId: string): Promise<DataPlan> {
  const [postgresPort, redisPort] = await allocateDistinctPorts(2, used)
  const [platformApi, platformWorker, businessApi, web] = await allocateDistinctPorts(4, used)
  if (
    postgresPort === undefined ||
    redisPort === undefined ||
    platformApi === undefined ||
    platformWorker === undefined ||
    businessApi === undefined ||
    web === undefined
  ) {
    throw new IntegrationError('PORT_ALLOC_FAILED', '初始端口分配不完整')
  }
  const dbPorts: RecoveryComposePorts = { postgresPort, redisPort }
  const base = generateBatchSecrets(
    runId,
    'postgresql://placeholder@127.0.0.1:5432/postgres',
    'redis://127.0.0.1:6379/0',
  )
  const passwords: RecoveryComposeSecrets = {
    postgresPassword: base.postgresPassword,
    redisPassword: base.redisPassword,
  }
  await startRecoveryCompose(runId, dbPorts, passwords)
  const urls = composeUrls(dbPorts, passwords)
  return {
    dbPorts,
    passwords,
    secrets: { ...base, adminUrl: urls.adminUrl, redisUrl: urls.redisUrl },
    servicePorts: { platformApi, platformWorker, businessApi, web },
  }
}

type SeededWorkspace = {
  readonly manifest: Awaited<ReturnType<typeof readRuntimeManifest>>
  readonly runtimeSecrets: Awaited<ReturnType<typeof readRuntimeSecrets>>
  readonly state: BatchState
  readonly storageRoot: string
  readonly rotatedKey: RotatedKey
}

async function seedInitialWorkspace(
  input: PrepareInput,
  runId: string,
  paths: WorkspacePaths,
  plan: DataPlan,
): Promise<SeededWorkspace> {
  await writeBatchSecrets(paths.workspaceA, plan.secrets)
  await invokeRuntimeCli({
    runtimeRoot: paths.runtimeRoot,
    workspace: paths.workspaceA,
    runId,
    command: 'prepare',
    adminUrl: plan.secrets.adminUrl,
    redisUrl: plan.secrets.redisUrl,
    target: 'local-synthetic',
  })
  const manifest = await readRuntimeManifest(paths.workspaceA, runId)
  const runtimeSecrets = await readRuntimeSecrets(paths.workspaceA, runId)
  const seed = await provisionAndSeedBusiness({
    runId,
    secrets: plan.secrets,
    webPort: plan.servicePorts.web,
  })
  const fixturePlan = buildFixturePlan(runId, seed.userIds)
  await ensureBatchControls({
    runId,
    workspace: paths.workspaceA,
    adminUrl: plan.secrets.adminUrl,
    redisUrl: plan.secrets.redisUrl,
    runtimeRoot: paths.runtimeRoot,
  })
  const state = initialBatchState(runId, plan, seed, fixturePlan.scopes)
  await writeBatchState(paths.workspaceA, state)
  return {
    manifest,
    runtimeSecrets,
    state,
    storageRoot: resolve(paths.workspaceA, manifest.storageRoot),
    rotatedKey: createRotatedKey(manifest.identity.primary.clientId, runId),
  }
}

function initialBatchState(
  runId: string,
  plan: DataPlan,
  seed: Awaited<ReturnType<typeof provisionAndSeedBusiness>>,
  scopes: BatchState['scopes'],
): BatchState {
  return {
    testRunId: runId,
    target: 'local-synthetic',
    databaseName: seed.databaseName,
    batchLabel: seed.batchLabel,
    ports: plan.servicePorts,
    postgresPort: plan.dbPorts.postgresPort,
    redisPort: plan.dbPorts.redisPort,
    users: seed.userIds,
    scopes,
    preparedAt: new Date().toISOString(),
    lastSeed: {
      provisioned: seed.provisioned,
      createdAuthUsers: seed.createdAuthUsers,
      createdRows: seed.createdRows,
      createdTotal: seed.createdTotal,
    },
  }
}

export async function prepareRecoveryEnvironment(input: PrepareInput): Promise<RecoveryEnvironment> {
  const target = (input.target ?? 'local-synthetic').trim().toLowerCase()
  if (target !== 'local-synthetic') {
    throw new IntegrationError('PRODUCTION_TARGET_REJECTED', '仅允许 local-synthetic 隔离测试目标')
  }
  const runId = validateRunId(input.runId)
  const paths = await prepareWorkspacePaths(input, runId)
  const plan = await prepareDataPlan(paths.used, runId)
  const seeded = await seedInitialWorkspace(input, runId, paths, plan)
  return {
    ...paths,
    usedPorts: paths.used,
    runId,
    passwords: plan.passwords,
    secrets: plan.secrets,
    servicePorts: plan.servicePorts,
    dbPorts: plan.dbPorts,
    manifest: seeded.manifest,
    runtimeSecrets: seeded.runtimeSecrets,
    state: seeded.state,
    storageRoot: seeded.storageRoot,
    rotatedKey: seeded.rotatedKey,
    activeWorkspace: paths.workspaceA,
    topologyLabel: 'A',
    authMode: 'old',
    platformAuthMode: 'old-dual',
    capacityTimeoutMs: undefined,
  }
}

export async function restartDataContainers(env: RecoveryEnvironment): Promise<void> {
  await restartRecoveryCompose(env.runId, env.dbPorts, env.passwords)
}

export async function stopDataContainers(env: RecoveryEnvironment, removeVolumes: boolean): Promise<void> {
  await downRecoveryCompose(env.runId, env.dbPorts, env.passwords, removeVolumes)
}

export async function rebuildDataTopologyOnFreshHost(
  env: RecoveryEnvironment,
): Promise<RecoveryComposePorts> {
  const [postgresPort, redisPort] = await allocateDistinctPorts(2, env.usedPorts)
  if (postgresPort === undefined || redisPort === undefined) {
    throw new IntegrationError('PORT_ALLOC_FAILED', '拓扑重建端口分配不完整')
  }
  const next: RecoveryComposePorts = { postgresPort, redisPort }
  await stopDataContainers(env, false)
  await startRecoveryCompose(env.runId, next, env.passwords)
  await rewriteDatabaseEndpoints(env, next)
  env.activeWorkspace = env.workspaceB
  env.topologyLabel = 'B'
  return next
}

function replacePort(raw: string, port: number): string {
  const url = new URL(raw)
  url.port = String(port)
  return url.toString()
}

export async function rewriteDatabaseEndpoints(
  env: RecoveryEnvironment,
  next: RecoveryComposePorts,
): Promise<void> {
  const urls = composeUrls(next, env.passwords)
  env.secrets = { ...env.secrets, adminUrl: urls.adminUrl, redisUrl: urls.redisUrl }
  await writeBatchSecrets(env.workspaceA, env.secrets)
  env.runtimeSecrets = {
    ...env.runtimeSecrets,
    runtimeUrl: replacePort(env.runtimeSecrets.runtimeUrl, next.postgresPort),
    migrationUrl: replacePort(env.runtimeSecrets.migrationUrl, next.postgresPort),
    redisUrl: replacePort(env.runtimeSecrets.redisUrl ?? env.secrets.redisUrl, next.redisPort),
  }
  const secretsPath = resolve(env.workspaceA, 'runtime/secrets.json')
  await writeFile(secretsPath, `${JSON.stringify(env.runtimeSecrets, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  })
  await chmod(secretsPath, 0o600)
  env.state = { ...env.state, postgresPort: next.postgresPort, redisPort: next.redisPort }
  await writeBatchState(env.workspaceA, env.state)
  env.dbPorts = next
}

export function workerWorkDirOf(env: RecoveryEnvironment): string {
  return workerWorkDir(env.workspaceA)
}

export function encryptedSecretsHint(env: RecoveryEnvironment): string[] {
  return secretValuesOf(env.secrets, env.runtimeSecrets, env.rotatedKey)
}
