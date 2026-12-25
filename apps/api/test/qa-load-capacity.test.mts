import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { writeSafeEvidence } from '../../../tools/dev/integration/evidence.mts'
import { cleanupQaLoadEnvironment, type CleanupOutcome } from './support/qa-load-cleanup.mts'
import { startQaLoadEnvironment, type QaLoadEnvironment } from './support/qa-load-environment.mts'
import { prepareQaLoadFixtures } from './support/qa-load-fixtures.mts'
import { runQueueScenarios } from './support/qa-load-queues.mts'
import { runBaselineScenario, runConcurrentScenario } from './support/qa-load-scenarios.mts'

function cleanupSummary(outcome: CleanupOutcome): Record<string, unknown> {
  const cleanup = outcome.cleanup as
    | {
        status?: string
        alreadyClean?: boolean
        deleted?: unknown
        remaining?: unknown
        controls?: unknown
        failures?: unknown
      }
    | undefined
  return {
    status: cleanup?.status,
    alreadyClean: cleanup?.alreadyClean,
    deleted: cleanup?.deleted,
    remaining: cleanup?.remaining,
    failures: cleanup?.failures,
    residual: outcome.residual,
    residualCleanup: outcome.residualCleanup,
    afterResidual: outcome.afterResidual,
    redis: outcome.redis,
    storage: outcome.storage,
    processes: outcome.processes,
    compose: outcome.compose,
    workspaceRemoved: outcome.workspaceRemoved,
    preCleanup: outcome.preCleanup
      ? {
          counts: (outcome.preCleanup as { counts?: unknown }).counts,
          executionIds: (outcome.preCleanup as { executionIds?: unknown }).executionIds,
          storageFiles: (outcome.preCleanup as { storageFiles?: unknown }).storageFiles,
          storageBytes: (outcome.preCleanup as { storageBytes?: unknown }).storageBytes,
          tmpFiles: (outcome.preCleanup as { tmpFiles?: unknown }).tmpFiles,
          tmpBytes: (outcome.preCleanup as { tmpBytes?: unknown }).tmpBytes,
          workerCas: (outcome.preCleanup as { workerCas?: unknown }).workerCas,
          previewCache: (outcome.preCleanup as { previewCache?: unknown }).previewCache,
          businessCas: (outcome.preCleanup as { businessCas?: unknown }).businessCas,
          redisKeys: (outcome.preCleanup as { redisKeys?: unknown }).redisKeys,
          processes: (outcome.preCleanup as { processes?: unknown }).processes,
        }
      : undefined,
  }
}

test('QA-LOAD 容量与性能：基线、并发、30 条批次、深度与分队列回收', { timeout: 900_000 }, async () => {
  let env: QaLoadEnvironment | undefined
  let cleanup: CleanupOutcome | undefined
  try {
    env = await startQaLoadEnvironment()
    const fixtures = await prepareQaLoadFixtures(env)
    const baseline = await runBaselineScenario(env, fixtures)
    const concurrent = await runConcurrentScenario(env, fixtures)
    const queues = await runQueueScenarios(env, fixtures)
    cleanup = await cleanupQaLoadEnvironment(env)
    const summary = {
      testRunId: env.runId,
      target: 'local-synthetic',
      environment: {
        node: process.version,
        platform: process.platform,
        limit:
          '隔离测试环境：临时 PostgreSQL/Redis、本地 COS 文件系统模拟器、模拟供应商与合成身份；未连接真实 COS 或真实供应商',
        thresholds:
          '仓库未登记量化容量/P95/内存/盘峰值/CAS 命中通过阈值，本记录仅作基线与容量测量，不自填通过标准',
      },
      phases: { baseline, concurrent, queues },
      cleanup: cleanupSummary(cleanup),
    }
    const evidencePath = resolve(env.repoRoot, '.cache', 'qa-load-evidence', `${env.runId}-capacity.json`)
    await writeSafeEvidence(evidencePath, summary as unknown as Record<string, unknown>, env.secrets)
    console.log(
      JSON.stringify({
        testRunId: env.runId,
        evidencePath,
        baselineElapsedMs: Math.round(baseline.elapsedMs),
        concurrentElapsedMs: Math.round(concurrent.elapsedMs),
        queuesElapsedMs: Math.round(queues.elapsedMs),
        cleanupStatus: cleanup.cleanup?.status,
        cleanupResidualCleanup: cleanup.residualCleanup,
      }),
    )
    assert.equal((cleanup.cleanup as { status?: string } | undefined)?.status, 'ok')
    assert.equal(cleanup.residualCleanup?.queueEntriesDeleted !== undefined, true)
    assert.equal(cleanup.workspaceRemoved, true)
  } catch (error) {
    if (env !== undefined && cleanup === undefined) {
      await cleanupQaLoadEnvironment(env).catch((cleanupError) => {
        console.error('QA-LOAD cleanup after failure failed', cleanupError)
      })
    }
    throw error
  }
})
