import assert from 'node:assert/strict'
import { databaseAdminUrl } from '@optisensus/database'
import { createApiClient } from './identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { JmTaskView } from './jm-http-types.mts'
import { getTask, taskOf } from './jm-http-flow.mts'
import type { SegmentBase } from './jm-013-segment-review-fixtures.mts'
import type { TranscriptionBase } from './jm-004-transcription-happy.mts'
import { repeatedTenSecondTimeline, tenSecondDurationPts } from './jm-004-transcription-fixtures.mts'
import type { JmTranscriptionSeed } from '../../../../infrastructure/database/support/jm-write-concurrency-probe.mts'

export type JmConcurrencyHarness = {
  env: ApiHttpTestEnvironment
  adminUrl: string
  context(): PermissionContext
  simulator(): Mp005Simulator
  taskSnapshot(base: SegmentBase | TranscriptionBase): Promise<JmTaskView>
}

export async function startJmConcurrencyHarness(label: string): Promise<JmConcurrencyHarness> {
  const env = await startApiHttpTestEnvironment({ batch: 'jm', label, models: true })
  const adminUrl = databaseAdminUrl(env.container.adminUrl, env.space.database)
  const simulator = () => {
    assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
    return env.modelsSimulator
  }
  return {
    env,
    adminUrl,
    simulator,
    context: () => ({
      client: createApiClient(env.base),
      authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
      identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
      identity: { ...identityConfig, environment: 'test' },
      probes: [],
      output: () => env.running.output(),
      adminToken,
      sessionSecret,
      privatePem,
    }),
    taskSnapshot: async (base) =>
      taskOf(await getTask(base.ctx, base.group, base.project.id, base.task.id), 200),
  }
}

export function segmentAt(task: JmTaskView, index = 0): Record<string, unknown> {
  const segment = task.segments[index]
  assert.ok(segment, `缺少第 ${index + 1} 段`)
  return segment
}

export function concurrencySegments(task: JmTaskView): Record<string, unknown>[] {
  const source: Record<string, unknown>[] =
    task.segments.length >= 2 ? task.segments : [{ text: '并发保留台词一' }, { text: '并发手改台词二' }]
  // 手改提示与派生展示值分开保存，和原版 unified_save.py 的编辑入口一致。
  return source.map((segment, index) =>
    index === 0
      ? {
          ...segment,
          prompt: '并发保留提示词一',
          prompt_override: '并发保留提示词一',
          duration: 9,
          manual: true,
        }
      : {
          ...segment,
          text: '并发手改台词二',
          prompt: '并发保留提示词二',
          prompt_override: '并发保留提示词二',
          duration: 12,
          manual: true,
        },
  )
}

export function assertConcurrencySegmentsPreserved(task: JmTaskView): void {
  const target = segmentAt(task, 0)
  assert.equal(target.prompt, '并发保留提示词一')
  assert.equal(target.prompt_override, '并发保留提示词一')
  assert.equal(target.duration, 9)
  assert.equal(target.manual, true)
  const other = segmentAt(task, 1)
  assert.equal(other.text, '并发手改台词二')
  assert.equal(other.prompt, '并发保留提示词二')
  assert.equal(other.prompt_override, '并发保留提示词二')
  assert.equal(other.duration, 12)
  assert.equal(other.manual, true)
}

export function setTenSecondScenario(
  sim: Mp005Simulator,
  submitStatus: 'normalizing' | 'transcribing',
  steps: readonly ('normalizing' | 'transcribing' | 'succeeded' | 'failed' | 'cancelled')[],
): void {
  sim.setSpeechScenario({
    submitStatus,
    steps,
    durationPts: tenSecondDurationPts,
    timeline: repeatedTenSecondTimeline(),
  })
}

export function progressJson(stage: string, message: string): Record<string, unknown> {
  const stamp = '2026-12-25T08:00:00.000Z'
  return {
    stage,
    message,
    startedAt: stamp,
    stageStartedAt: stamp,
    advancedAt: stamp,
    updatedAt: stamp,
    processedSeconds: 0,
    totalSeconds: 10,
    percent: stage === 'complete' ? 100 : null,
  }
}

export function newerTranscriptionSeed(overrides: Partial<JmTranscriptionSeed>): JmTranscriptionSeed {
  return {
    status: 'succeeded',
    platformTranscriptionId: 'tx_newer_attempt',
    originalText: '较新转写结果文本',
    rawText: '较新转写结果文本',
    beforePunctuation: '较新转写结果文本',
    segments: [
      {
        index: 0,
        text: '较新转写结果文本',
        rawText: '较新转写结果文本',
        beginMs: 0,
        endMs: 2000,
        needsReview: false,
        reasons: [],
        uncertainWords: [],
        timingGap: false,
        timingReason: null,
      },
    ],
    backups: [{ fileName: '较新备份.txt', text: '较新旧稿', createdAt: '2026-12-25T00:00:00.000Z' }],
    progress: progressJson('complete', '完成'),
    error: null,
    completedAt: '2026-12-25T00:00:02.000Z',
    ...overrides,
  }
}
