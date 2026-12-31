import { JmError } from './errors.js'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import { probeOrFail, withSandbox } from './reference-media-core.js'
import { downloadVersionStream } from './review-media.js'
import type { JmTaskRecord } from './types.js'

type Timing = Pick<JmTaskRecord, 'durationSource' | 'expectedSeconds' | 'script'>
export type PlanningTask = JmTaskRecord & { benchmarkSeconds?: number }

export async function probeBenchmarkDuration(
  deps: JmOperationDeps,
  context: JmProjectContext,
  versionId: string,
  expected: { byteSize: number; sha256: string },
): Promise<number | null> {
  const bytes = downloadVersionStream(deps.platform, callerOf(context), versionId, expected)
  try {
    return await withSandbox(bytes, '.mp4', async (sandbox) => {
      const probe = await probeOrFail(sandbox.inputPath, sandbox, '对标视频')
      return probe.durationSeconds
    })
  } catch (error) {
    if (!(error instanceof JmError) || error.code !== 'JM_REFERENCE_INVALID') throw error
    return null
  }
}

function benchmarkSource(task: Timing, change: Partial<Timing>) {
  const source = change.durationSource ?? task.durationSource
  const seconds = change.expectedSeconds === undefined ? task.expectedSeconds : change.expectedSeconds
  if (source === 'text' || seconds || !(change.script ?? task.script).trim()) return null
  return source
}

async function assertCurrentBenchmark(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  versionId: string,
) {
  const latest = await deps.store.latestBenchmark(taskId, context.scope)
  if (latest?.platformVersionId !== versionId)
    throw new JmError('JM_TASK_CONFLICT', '对标视频已变化，请刷新后重试')
}

// 对标时长只参与本次规划，不能写成手填秒数，否则换片后仍沿用旧值。
export async function forPlanning(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  change: Partial<Timing> = {},
): Promise<PlanningTask> {
  const source = benchmarkSource(task, change)
  if (!source) return task
  const file = await deps.store.latestBenchmark(task.id, context.scope)
  if (!file?.platformVersionId || !file.sha256) {
    if (source === 'benchmark') throw new JmError('JM_PLAN_FAILED', '请先上传对标视频，或选择按文案语速估算')
    return task
  }
  const benchmarkSeconds =
    file.durationSeconds ??
    (await probeBenchmarkDuration(deps, context, file.platformVersionId, {
      sha256: file.sha256,
      byteSize: file.byteSize,
    }))
  if (benchmarkSeconds === null) {
    throw new JmError('JM_PLAN_FAILED', '无法读取对标视频时长，请重新上传视频或选择按文案语速估算')
  }
  await assertCurrentBenchmark(deps, context, task.id, file.platformVersionId)
  return { ...task, benchmarkSeconds }
}
