import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { promisify } from 'node:util'
import { pathExists } from '../../../../tools/dev/integration/batch-state.mts'
import { cleanupBatch } from '../../../../tools/dev/integration/cleanup-ops.mts'
import { stopComposeProject } from '../../../../tools/dev/integration/compose.mts'
import { writeSafeEvidence } from '../../../../tools/dev/integration/evidence.mts'
import { RedisConnection } from '../../../../tools/dev/integration/redis.mts'
import { inspectBusinessCas, inspectPreviewCache, inspectWorkerCas, walkFiles } from './qa-load-cache.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import { namespacePrefix } from './qa-load-inspect.mts'

const execute = promisify(execFile)

export type WorkspaceProcess = {
  pid: number
  executable: string
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}

function oneLine(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').trim().slice(0, 400)
}

/**
 * Lists live processes whose command line references this run's workspace.
 * Evidence only keeps pid + executable name, never the full command line.
 */
export async function workspaceProcesses(workspace: string): Promise<WorkspaceProcess[]> {
  const marker = resolve(workspace)
  const { stdout } = await execute('ps', ['-axo', 'pid=,comm=,command='], {
    timeout: 5000,
    maxBuffer: 4 * 1024 * 1024,
  })
  const out: WorkspaceProcess[] = []
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.length === 0) continue
    if (!trimmed.includes(marker)) continue
    const [pidText, comm] = trimmed.split(/\s+/u)
    const pid = Number(pidText)
    if (!Number.isSafeInteger(pid) || pid === process.pid || pid === process.ppid) continue
    out.push({ pid, executable: basename(comm ?? 'unknown') })
  }
  return out.sort((left, right) => left.pid - right.pid)
}

export async function waitForNoWorkspaceProcesses(
  workspace: string,
  timeoutMs = 8000,
): Promise<{ waitedMs: number; remaining: WorkspaceProcess[] }> {
  const startedAt = Date.now()
  let remaining = await workspaceProcesses(workspace)
  while (remaining.length > 0 && Date.now() - startedAt < timeoutMs) {
    await sleep(120)
    remaining = await workspaceProcesses(workspace)
  }
  return { waitedMs: Date.now() - startedAt, remaining }
}

async function scanQueueKeys(env: QaLoadEnvironment): Promise<string[]> {
  const prefix = env.context.manifest.queuePrefix
  const connection = await RedisConnection.connect(env.context.secrets.redisUrl)
  try {
    return (await connection.scanKeys(`${prefix}*`)).filter((key) => key.startsWith(prefix))
  } finally {
    connection.close()
  }
}

async function dockerLeftovers(runId: string): Promise<{ containers: string[]; error: string | null }> {
  const project = `opti-int-${runId}`
  try {
    const { stdout } = await execute(
      'docker',
      [
        '--context',
        'colima-optisensus',
        'ps',
        '-aq',
        '--filter',
        `label=com.docker.compose.project=${project}`,
      ],
      { timeout: 15000 },
    )
    return {
      containers: stdout
        .trim()
        .split('\n')
        .filter((line) => line.length > 0),
      error: null,
    }
  } catch (error) {
    return { containers: [], error: oneLine(error instanceof Error ? error.message : String(error)) }
  }
}

export type CleanupOutcome = {
  testRunId: string
  fatal?: string
  cleanup?: Record<string, unknown>
  residual?: {
    queueEntries: number
    observabilityRecords: number
    queueEntriesTotal: number
    observabilityTotal: number
  }
  residualCleanup?: { queueEntriesDeleted: number; observabilityDeleted: number }
  afterResidual?: {
    queueEntries: number
    observabilityRecords: number
    queueEntriesTotal: number
    observabilityTotal: number
  }
  redis?: { before: string[]; afterRuntimeCleanup: string[]; afterResidual: string[] }
  storage?: { storageExists: boolean; tmpExists: boolean; beforeFiles: number; workerTmpFiles: number }
  processes?: { before: WorkspaceProcess[]; afterWait: WorkspaceProcess[]; waitedMs: number }
  compose?: { containers: string[]; error: string | null; stopped: boolean }
  workspaceRemoved?: boolean
  preCleanup?: Record<string, unknown>
  evidencePaths?: { pre: string; post: string }
}

type CleanupPaths = {
  readonly runId: string
  readonly workspace: string
  readonly prefix: string
  readonly evidenceDir: string
  readonly prePath: string
  readonly postPath: string
}

function cleanupPathsOf(env: QaLoadEnvironment): CleanupPaths {
  const runId = env.runId
  const workspace = resolve(env.workspace)
  const evidenceDir = resolve(env.repoRoot, '.cache', 'qa-load-evidence')
  return {
    runId,
    workspace,
    prefix: namespacePrefix(env),
    evidenceDir,
    prePath: resolve(workspace, 'qa-load-cleanup-evidence.json'),
    postPath: resolve(evidenceDir, `${runId}-cleanup.json`),
  }
}

async function inspectRuntime(env: QaLoadEnvironment, prefix: string) {
  const executionIds = await env.runtimeDb.executionIds(prefix)
  const queueRows = await env.runtimeDb.queueRows(prefix)
  const executionRows = await env.runtimeDb.executionRows(prefix)
  const counts = await env.runtimeDb.counts(prefix)
  const storageFiles = await walkFiles(env.dirs.storage)
  const tmpFiles = await walkFiles(env.dirs.runtimeTmp)
  const workerCas = await inspectWorkerCas(env.dirs.workerWork)
  const previewCache = await inspectPreviewCache(env.dirs.previewCache)
  const businessCas = await inspectBusinessCas(env.dirs.cas)
  return {
    executionIds,
    queueRows,
    executionRows,
    counts,
    storageFiles,
    tmpFiles,
    workerCas,
    previewCache,
    businessCas,
  }
}

type RuntimeFacts = Awaited<ReturnType<typeof inspectRuntime>>

function preCleanupPayload(
  env: QaLoadEnvironment,
  facts: RuntimeFacts,
  processes: WorkspaceProcess[],
  redisBefore: string[],
): Record<string, unknown> {
  return {
    counts: facts.counts,
    queueRows: facts.queueRows,
    executionRows: facts.executionRows.map((row) => ({
      id: row.id,
      status: row.status,
      idempotencyKey: row.idempotencyKey,
      errorCode: row.errorCode,
      errorRetryable: row.errorRetryable,
      cancelRequested: row.cancelRequested,
    })),
    executionIds: facts.executionIds.length,
    storageFiles: facts.storageFiles.length,
    storageBytes: facts.storageFiles.reduce((sum, file) => sum + file.size, 0),
    tmpFiles: facts.tmpFiles.length,
    tmpBytes: facts.tmpFiles.reduce((sum, file) => sum + file.size, 0),
    workerCas: facts.workerCas,
    previewCache: facts.previewCache,
    businessCas: facts.businessCas,
    redisKeys: redisBefore,
    processes,
    serviceTails: Object.fromEntries(
      Object.entries(env.serviceTails()).map(([name, tail]) => [name, tail.slice(-400)]),
    ),
  }
}

type PreflightInfo = {
  executionIds: string[]
  redisBefore: string[]
  storageFiles: number
  tmpFiles: number
  workerTmpFiles: number
}

async function preflightCleanup(
  env: QaLoadEnvironment,
  paths: CleanupPaths,
  outcome: CleanupOutcome,
): Promise<PreflightInfo> {
  const processesBefore = await workspaceProcesses(paths.workspace)
  await env.stopAll()
  const processWait = await waitForNoWorkspaceProcesses(paths.workspace)
  outcome.processes = {
    before: processesBefore,
    afterWait: processWait.remaining,
    waitedMs: processWait.waitedMs,
  }
  const facts = await inspectRuntime(env, paths.prefix)
  const redisBefore = await scanQueueKeys(env)
  outcome.preCleanup = preCleanupPayload(env, facts, processWait.remaining, redisBefore)
  assert.equal(
    processWait.remaining.length,
    0,
    `停止服务后仍有工作区进程: ${JSON.stringify(processWait.remaining)}`,
  )
  await writeSafeEvidence(
    paths.prePath,
    {
      testRunId: paths.runId,
      target: 'local-synthetic',
      phase: 'qa-load-cleanup-preflight',
      counts: facts.counts,
      queueRows: facts.queueRows.length,
      executions: facts.executionRows.length,
      storageFiles: facts.storageFiles.length,
      tmpFiles: facts.tmpFiles.length,
      redisKeys: redisBefore.length,
      processes: processWait.remaining.length,
    },
    env.secrets,
  )
  outcome.evidencePaths = { pre: paths.prePath, post: paths.postPath }
  return {
    executionIds: facts.executionIds,
    redisBefore,
    storageFiles: facts.storageFiles.length,
    tmpFiles: facts.tmpFiles.length,
    workerTmpFiles: facts.workerCas.tmpFiles,
  }
}

function verifyBatchCleanup(cleanup: Record<string, unknown>, runId: string): void {
  assert.equal(cleanup.status, 'ok', `cleanupBatch 失败: ${JSON.stringify(cleanup.failures)}`)
  assert.equal(cleanup.testRunId, runId)
  const controls = cleanup.controls as { pass?: boolean } | undefined
  assert.equal(controls?.pass, true, '清理未保留对照控制记录')
  const remaining = cleanup.remaining as
    | { businessDatabaseExists?: boolean; runtime?: Record<string, number> }
    | undefined
  assert.equal(remaining?.businessDatabaseExists, false, '业务测试数据库仍存在')
}

async function verifyRuntimeCleanup(
  env: QaLoadEnvironment,
  paths: CleanupPaths,
  outcome: CleanupOutcome,
  executionIds: string[],
): Promise<void> {
  const cleanup = outcome.cleanup ?? {}
  // Platform cleanup misses execution_queue_entries and observability_records.
  outcome.residual = await env.runtimeDb.residualAfterRuntimeCleanup(executionIds, paths.prefix)
  outcome.residualCleanup = await env.runtimeDb.cleanupResidual(paths.prefix, executionIds)
  outcome.afterResidual = await env.runtimeDb.residualAfterRuntimeCleanup(executionIds, paths.prefix)
  assert.equal(outcome.afterResidual.queueEntries, 0, '回收后执行队列行仍残留')
  assert.equal(outcome.afterResidual.observabilityRecords, 0, '回收后可观测记录仍残留')
  assert.equal(outcome.afterResidual.queueEntriesTotal, 0, '平台 execution_queue_entries 未清空')
  assert.equal(outcome.afterResidual.observabilityTotal, 0, '平台 observability_records 未清空')
  const remainingCounts = await env.runtimeDb.counts(paths.prefix)
  assertRemainingCountsZero(remainingCounts)
  const controlRecords =
    (cleanup.runtime as { inspect?: { controlRecords?: string[] } } | undefined)?.inspect?.controlRecords ??
    []
  assert.ok(controlRecords.includes(`control:keep:${paths.runId}`), '对照控制记录未保留')
  assert.equal(
    remainingCounts.platformRecords,
    controlRecords.length,
    '除保留的对照控制记录外仍有平台记录残留',
  )
  outcome.preCleanup = { ...outcome.preCleanup, remainingCounts }
}

function assertRemainingCountsZero(
  counts: Awaited<ReturnType<QaLoadEnvironment['runtimeDb']['counts']>>,
): void {
  const keys = [
    'executions',
    'queueEntries',
    'observabilityRecords',
    'holdsActive',
    'holdsReleased',
    'assetVersions',
    'assetUploads',
    'assetWrites',
    'storageGrants',
  ] as const
  for (const key of keys) assert.equal(counts[key], 0, `${key} 仍残留 ${counts[key]}`)
}

async function verifyRedisAndStorage(
  env: QaLoadEnvironment,
  outcome: CleanupOutcome,
  preflight: PreflightInfo,
): Promise<void> {
  const afterRuntime = await scanQueueKeys(env)
  const afterResidual = await scanQueueKeys(env)
  outcome.redis = { before: preflight.redisBefore, afterRuntimeCleanup: afterRuntime, afterResidual }
  assert.equal(afterRuntime.length, 0, `Redis 队列键残留: ${afterRuntime.join(',')}`)
  assert.equal(afterResidual.length, 0, `Redis 队列键残留: ${afterResidual.join(',')}`)
  const storageExists = await pathExists(env.dirs.storage)
  const tmpExists = await pathExists(env.dirs.runtimeTmp)
  outcome.storage = {
    storageExists,
    tmpExists,
    beforeFiles: preflight.storageFiles + preflight.tmpFiles,
    workerTmpFiles: preflight.workerTmpFiles,
  }
  assert.equal(storageExists, false, 'COS 模拟器存储目录仍存在')
  assert.equal(tmpExists, false, '平台临时目录仍存在')
}

async function removeWorkspace(
  env: QaLoadEnvironment,
  workspace: string,
  outcome: CleanupOutcome,
): Promise<boolean> {
  await env.dispose()
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  outcome.workspaceRemoved = !(await pathExists(workspace))
  assert.equal(outcome.workspaceRemoved, true, '工作区未清理')
  return true
}

async function verifyComposeAndProcesses(
  env: QaLoadEnvironment,
  paths: CleanupPaths,
  outcome: CleanupOutcome,
): Promise<void> {
  await stopComposeProject(paths.runId, {
    postgresPassword: env.context.secrets.postgresPassword,
    redisPassword: env.context.secrets.redisPassword,
  })
  const leftovers = await dockerLeftovers(paths.runId)
  outcome.compose = { ...leftovers, stopped: true }
  assert.equal(leftovers.error, null, `临时容器检查失败: ${leftovers.error}`)
  assert.equal(leftovers.containers.length, 0, `临时容器仍残留: ${leftovers.containers.join(',')}`)
  assert.equal((await workspaceProcesses(paths.workspace)).length, 0, '清理后仍有工作区进程')
}

export async function cleanupQaLoadEnvironment(env: QaLoadEnvironment): Promise<CleanupOutcome> {
  const paths = cleanupPathsOf(env)
  const outcome: CleanupOutcome = { testRunId: paths.runId }
  let disposed = false
  try {
    const preflight = await preflightCleanup(env, paths, outcome)
    const cleanup = await cleanupBatch({
      runId: paths.runId,
      workspace: paths.workspace,
      runtimeRoot: env.runtimeRoot,
      evidencePath: paths.prePath,
      target: 'local-synthetic',
    })
    outcome.cleanup = cleanup
    verifyBatchCleanup(cleanup, paths.runId)
    await verifyRuntimeCleanup(env, paths, outcome, preflight.executionIds)
    await verifyRedisAndStorage(env, outcome, preflight)
    disposed = await removeWorkspace(env, paths.workspace, outcome)
    await verifyComposeAndProcesses(env, paths, outcome)
    await writeSafeEvidence(paths.postPath, outcome as unknown as Record<string, unknown>, env.secrets)
    return outcome
  } catch (error) {
    outcome.fatal = oneLine(error instanceof Error ? error.message : String(error))
    if (!disposed) await env.dispose().catch(() => undefined)
    await stopComposeProject(paths.runId, {
      postgresPassword: env.context.secrets.postgresPassword,
      redisPassword: env.context.secrets.redisPassword,
    }).catch(() => undefined)
    await writeSafeEvidence(paths.postPath, outcome as unknown as Record<string, unknown>, env.secrets).catch(
      () => undefined,
    )
    throw error
  }
}
