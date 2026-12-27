import type { UsageTotal } from './mp-003-client-types.js'
import { AccessError, accessFail } from './access-policy.js'
import { contextOf, invalidOutput, lookupOf, prepareJob, type DeriveRuntime } from './canvas-derive-job.js'
import type { DeriveLease, DeriveUsage } from './canvas-derive-task.js'
import type { ExecutionV3 } from './mp-003-contract.js'
import { UNIFIED_USAGE_UNITS } from './unified-usage.js'
import type { TaskRecord } from './task-records.js'

function caller(runtime: DeriveRuntime, task: TaskRecord) {
  return { ...runtime.caller, traceId: task.traceId }
}

export function failed(code: unknown): never {
  if (code === 'NO_AUDIO_STREAM')
    return accessFail('NO_AUDIO_STREAM', '来源没有可用音轨', 422, 'derive_no_audio')
  if (code === 'NO_VIDEO_STREAM')
    return accessFail('NO_VIDEO_STREAM', '来源没有可用视频轨', 422, 'derive_no_video')
  if (code === 'cancelled')
    return accessFail('CANVAS_DERIVE_CANCELLED', '派生任务已取消', 409, 'derive_cancelled')
  if (code === 'conflict') return accessFail('CANVAS_DERIVE_CONFLICT', '派生请求冲突', 409, 'derive_conflict')
  return accessFail('CANVAS_DERIVE_FAILED', '无法派生媒体，请检查来源和时间范围', 422, 'derive_failed')
}

async function reject(lease: DeriveLease, reason: string) {
  const code = ['NO_AUDIO_STREAM', 'NO_VIDEO_STREAM', 'cancelled', 'conflict'].includes(reason)
    ? reason
    : 'failed'
  await lease.update({
    status: code === 'cancelled' ? 'cancelled' : 'failed',
    submissionUnknown: false,
    terminalAt: new Date(),
    errorJson: { code },
  })
  return failed(code)
}

async function submit(runtime: DeriveRuntime, lease: DeriveLease) {
  const { request, write, expiresAt } = await prepareJob(runtime, lease)
  // 先记录可能已送达，断连或进程退出后只能按原键查单。
  await lease.recordTransfer(write, expiresAt, true)
  const result = await runtime.media.submitJob(request)
  if (result.kind === 'ambiguous') return
  if (result.kind === 'conflict') return reject(lease, 'conflict')
  if (result.kind === 'rate_limited') {
    await lease.update({ status: 'rate_limited', submissionUnknown: false })
    return
  }
  if (result.kind === 'rejected') {
    if (result.retryable || result.status >= 500) return
    return reject(lease, result.code)
  }
  await lease.update({ status: 'accepted', submissionUnknown: false, executionId: result.executionId })
  return result.executionId
}

async function bind(runtime: DeriveRuntime, lease: DeriveLease, cancel: boolean) {
  const { task } = lease
  if (task.executionId) return task.executionId
  if (task.submissionUnknown) {
    const lookup = await runtime.media.lookupJob(lookupOf(runtime, task))
    if (lookup.kind === 'found') {
      if (lookup.execution.assetVersionId !== task.sourceVersionId) return invalidOutput()
      const { executionId, usageId } = lookup.execution
      await lease.update({ status: 'accepted', submissionUnknown: false, executionId, usageId })
      return executionId
    }
    if (lookup.kind !== 'authoritative-not-accepted') return
    if (task.localAttempts >= 2) return reject(lease, 'failed')
  }
  if (cancel) return reject(lease, 'cancelled')
  return submit(runtime, lease)
}

async function renew(runtime: DeriveRuntime, lease: DeriveLease, id: string) {
  const { task } = lease
  const { request, write, expiresAt } = await prepareJob(runtime, lease)
  const result = await runtime.media.renewExecutionV3(
    id,
    {
      contractVersion: request.contractVersion,
      context: contextOf(runtime, task),
      transfer: request.transfer,
    },
    caller(runtime, task),
    runtime.tenantId,
  )
  if (result.kind === 'renewed') {
    await lease.recordTransfer(write, expiresAt, false)
  }
}

function verifyExecution(task: TaskRecord, execution: ExecutionV3) {
  if (execution.executionId !== task.executionId || execution.assetVersionId !== task.sourceVersionId)
    return invalidOutput()
  if (task.usageId && task.usageId !== execution.usageId) return invalidOutput()
}

async function readExecution(runtime: DeriveRuntime, lease: DeriveLease, id: string, cancel: boolean) {
  const { media, tenantId } = runtime
  const actor = caller(runtime, lease.task)
  if (cancel) await media.cancelExecutionV3(id, actor, tenantId)
  const result = await media.getExecutionV3(id, actor, tenantId)
  if (result.kind !== 'found') return
  const { execution } = result
  verifyExecution(lease.task, execution)
  await lease.update({
    usageId: execution.usageId,
    executionStatus: execution.status,
    progress: execution.progress,
    status: execution.status === 'queued' ? 'accepted' : 'running',
  })
  if (execution.status !== 'queued' && execution.status !== 'running') return execution
  return null
}

export async function executionOf(runtime: DeriveRuntime, lease: DeriveLease, cancel: boolean) {
  const resumed = lease.task.executionId !== null || lease.task.submissionUnknown
  const id = await bind(runtime, lease, cancel)
  if (!id) return
  const execution = await readExecution(runtime, lease, id, cancel)
  if (execution !== null || !resumed || cancel) return execution
  try {
    await renew(runtime, lease, id)
  } catch (error) {
    if (!(error instanceof AccessError)) throw error
    if (!['PLATFORM_REQUEST_FAILED', 'ASSET_VERSION_UNAVAILABLE'].includes(error.code)) throw error
    // 原目标被拒后只取消原执行，仍须查到终态和用量才释放预算。
    return readExecution(runtime, lease, id, true)
  }
  return
}

function verifyUsage(
  usage: Pick<ExecutionV3, 'executionId' | 'usageId' | 'assetVersionId'>,
  execution: ExecutionV3,
) {
  const { executionId, usageId, assetVersionId } = execution
  if (
    usage.usageId !== usageId ||
    usage.executionId !== executionId ||
    usage.assetVersionId !== assetVersionId
  )
    return invalidOutput()
}

export async function usageOf(
  runtime: DeriveRuntime,
  task: TaskRecord,
  execution: ExecutionV3,
): Promise<{ usage?: DeriveUsage } | undefined> {
  const { media, tenantId } = runtime
  const actor = caller(runtime, task)
  const { executionId, usageId } = execution
  const result = await media.getUsageV3(usageId, actor, tenantId)
  if (result.kind !== 'found') return
  const { usage } = result
  verifyUsage(usage, execution)
  if (usage.state === 'released' && execution.status !== 'succeeded') return {}
  if (usage.state !== 'settled' || execution.status !== 'succeeded') return
  const response = await media.getUsageDetail(usageId, actor, tenantId)
  if (response.kind !== 'found') return {}
  const { detail } = response
  verifyUsage(detail, execution)
  if (detail.state !== usage.state) return invalidOutput()
  return { usage: { usageId, executionId, measured: measuredTotals(detail.totals) } }
}

const usageUnits: ReadonlySet<string> = new Set(UNIFIED_USAGE_UNITS)

function measuredTotals(totals: readonly UsageTotal[]) {
  const seen = new Set<string>()
  const measured: Record<string, number> = {}
  for (const total of totals) {
    const { unit, measured: value, estimated, unknownCount } = total
    if (!usageUnits.has(unit) || seen.has(unit) || unknownCount !== 0) return {}
    seen.add(unit)
    // MP-010 列出全部单位。未使用项保持缺失，结算时仍须逐项匹配预留。
    if (value === null && estimated === null) continue
    if (value === null || !Number.isSafeInteger(value) || value < 0) return {}
    measured[unit] = value
  }
  return measured
}
