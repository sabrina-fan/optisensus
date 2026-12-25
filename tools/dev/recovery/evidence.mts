import { resolve } from 'node:path'
import type { JsonRecord } from '../integration/safety.mts'
import { redactSecrets } from '../integration/safety.mts'
import { batchDatabaseName } from '../integration/fixtures.mts'
import { writeSafeEvidence } from '../integration/evidence.mts'
import type { RecoveryEnvironment } from './context.mts'
import { nowIso, type DrillState } from './state.mts'

export function updateFailureFromChecks(state: DrillState): void {
  const failedChecks = state.checks.filter((entry) => !entry.ok)
  if (state.failure !== undefined || failedChecks.length === 0) return
  state.failure = {
    code: 'RECOVERY_CHECK_FAILED',
    message: `失败核对项：${failedChecks
      .map((entry) => entry.name)
      .join('；')
      .slice(0, 400)}`,
  }
}

function evidencePayload(
  state: DrillState,
  env: RecoveryEnvironment,
  cleaned: JsonRecord | undefined,
): JsonRecord {
  return {
    testRunId: env.runId,
    kind: 'qa-recovery-drill',
    generatedAt: nowIso(),
    environment: {
      target: 'local-synthetic',
      isolation: {
        runId: env.runId,
        postgres: '持久卷临时容器（环回随机端口）',
        redis: '持久卷临时容器（环回随机端口）',
        objectStorage: '本地 COS 文件系统模拟器（工作区临时目录）',
        provider: '本地模拟供应商（合成 JPEG，无真实付费模型）',
        identities: '合成测试账号（better-auth 临时库）',
      },
      topology: env.topologyLabel,
      ports: { ...env.servicePorts },
      databaseName: batchDatabaseName(env.runId),
    },
    phases: state.phases,
    checks: state.checks,
    timeline: state.timeline,
    failure: state.failure ?? null,
    cleanup: cleaned ?? null,
  }
}

export async function writeDrillEvidence(
  state: DrillState,
  env: RecoveryEnvironment,
  cleaned: JsonRecord | undefined,
): Promise<void> {
  const redactedText = redactSecrets(JSON.stringify(evidencePayload(state, env, cleaned)), state.secretList)
  const redactedPayload = JSON.parse(redactedText) as JsonRecord
  const evidencePath = resolve(state.options.evidenceDir, `${env.runId}.json`)
  await writeSafeEvidence(evidencePath, redactedPayload, state.secretList)
  process.stdout.write(
    JSON.stringify(
      {
        runId: env.runId,
        evidencePath,
        checks: state.checks.length,
        failed: state.failure !== undefined,
        failure: state.failure ?? null,
        cleanupStatus: cleaned?.status ?? null,
      },
      null,
      2,
    ) + '\n',
  )
  if (state.failure !== undefined) process.exitCode = 1
}
