import type { JsonRecord } from '../integration/safety.mts'
import { createReadyFrameJob, reconcileJob, restartAllServices, taskUsageSnapshot } from './api-helpers.mts'
import { assetAbsent } from './asset-status.mts'
import { frameJobEvents } from './business.mts'
import { outputPayloadOf } from './frame-helpers.mts'
import {
  assertRecord,
  errorCodeOf,
  prepareProviderOutput,
  providerClaim,
  providerComplete,
  providerEvents,
  providerGetExecution,
  providerProgress,
  providerReap,
} from './provider.mts'
import { check, sleep, type CreatedJob, type DrillState } from './state.mts'
import { assertTaskReleased, errorCodeOfJob, eventTypesOf, recordOf, stringOf } from './values.mts'

type ReapResult = Awaited<ReturnType<typeof providerReap>>

async function restartWithTimeout(state: DrillState): Promise<void> {
  state.env.capacityTimeoutMs = 1200
  await restartAllServices(state, 'timeout', '超时策略重启平台服务', { capacityTimeoutMs: 1200 })
}

async function submitQueueJob(state: DrillState): Promise<CreatedJob> {
  const job = await createReadyFrameJob(state, `qa-rec-timeout-queue-${state.env.runId}`)
  state.ids.frameTimeoutQueue = job.jobId
  const submitted = await reconcileJob(state, job.jobId)
  const executionId = stringOf(submitted.executionId)
  check(
    state,
    '排队超时演练任务已提交平台',
    submitted.status === 'accepted' && executionId !== undefined,
    `status=${String(submitted.status)} execution=${String(executionId)}`,
  )
  state.ids.executionTimeoutQueue = executionId ?? ''
  return job
}

function reapedFor(reap: ReapResult, executionId: string | undefined, reason: string): boolean {
  const matched = reap.reaped.some(
    (entry) => stringOf(entry.executionId) === executionId && stringOf(entry.reason) === reason,
  )
  return reap.status === 200 && matched
}

function executionFailedWith(body: JsonRecord, code: string): boolean {
  return body.status === 'failed' && stringOf(recordOf(body.error)?.code) === code
}

async function reapQueueTimeout(state: DrillState): Promise<JsonRecord> {
  await sleep(1500)
  const reap = await providerReap({ env: state.env, caller: state.caller })
  check(
    state,
    '队列超时执行被回收为 queue_timeout',
    reapedFor(reap, state.ids.executionTimeoutQueue, 'queue_timeout'),
    `status=${reap.status} reaped=${JSON.stringify(reap.reaped)}`,
  )
  const execution = await providerGetExecution({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionTimeoutQueue ?? '',
    traceId: 'qa-rec-trace-timeout-queue',
  })
  const body = assertRecord(execution.json, '队列超时执行')
  check(
    state,
    '队列超时执行终态为 failed/QUEUE_TIMEOUT',
    executionFailedWith(body, 'QUEUE_TIMEOUT'),
    `status=${String(body.status)} error=${JSON.stringify(body.error)}`,
  )
  const events = await providerEvents({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionTimeoutQueue ?? '',
  })
  check(
    state,
    '队列超时写入 timed_out 审计事件',
    eventTypesOf(events).includes('timed_out'),
    `types=${[...new Set(eventTypesOf(events))].join(',')}`,
  )
  return reap
}

function releasedWithoutSettle(events: readonly JsonRecord[]): boolean {
  const types = eventTypesOf(events)
  return (
    types.filter((type) => type === 'task.budget_released').length === 1 &&
    !types.includes('task.budget_settled')
  )
}

function failedJobNoAsset(job: JsonRecord, code: string, assetAbsentOk: boolean): boolean {
  return job.status === 'failed' && errorCodeOfJob(job) === code && job.output === null && assetAbsentOk
}

async function verifyQueueBusinessOutcome(
  state: DrillState,
  job: CreatedJob,
): Promise<{
  readonly queueJobAfter: JsonRecord
  readonly queueUsage: Awaited<ReturnType<typeof taskUsageSnapshot>>
}> {
  const jobAfter = await reconcileJob(state, job.jobId)
  const absent = await assetAbsent(state, `ast_${job.jobId}`)
  check(
    state,
    '业务对账队列超时为失败且不登记输出',
    failedJobNoAsset(jobAfter, 'QUEUE_TIMEOUT', absent.ok),
    `status=${String(jobAfter.status)} error=${JSON.stringify(jobAfter.error)} ${absent.detail}`,
  )
  const events = await frameJobEvents(state.biz, job.jobId)
  check(
    state,
    '队列超时任务释放预算且不结算',
    releasedWithoutSettle(events),
    `types=${[...new Set(eventTypesOf(events))].join(',')}`,
  )
  const usage = await taskUsageSnapshot(state, job.jobId)
  assertTaskReleased(state, '队列超时任务预算释放', usage)
  const lateClaim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionTimeoutQueue ?? '',
    leaseOwner: 'provider-too-late',
  })
  check(
    state,
    '队列超时终态不可再次认领',
    lateClaim.status === 409 && errorCodeOf(lateClaim.response) === 'ALREADY_TERMINAL',
    `status=${lateClaim.status} code=${errorCodeOf(lateClaim.response) ?? ''}`,
  )
  return { queueJobAfter: jobAfter, queueUsage: usage }
}

async function submitExecJob(
  state: DrillState,
  label: 'Exec' | 'Restart',
): Promise<{
  readonly executionId: string
  readonly job: CreatedJob
  readonly attempt: NonNullable<Awaited<ReturnType<typeof providerClaim>>['attempt']>
}> {
  const job = await createReadyFrameJob(state, `qa-rec-timeout-${label.toLowerCase()}-${state.env.runId}`)
  state.ids[`frameTimeout${label}`] = job.jobId
  const submitted = await reconcileJob(state, job.jobId)
  const executionId = stringOf(submitted.executionId)
  check(
    state,
    '执行超时演练任务已提交平台',
    submitted.status === 'accepted' && executionId !== undefined,
    `status=${String(submitted.status)} execution=${String(executionId)}`,
  )
  state.ids[`executionTimeout${label}`] = executionId ?? ''
  const claim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: executionId ?? '',
    leaseOwner: 'provider-timeout',
    leaseTtlMs: 30_000,
  })
  check(
    state,
    '执行超时演练任务已认领为 active',
    claim.status === 200 && claim.attempt !== undefined,
    `status=${claim.status}`,
  )
  return { job, executionId: executionId ?? '', attempt: claim.attempt! }
}

async function reapExecTimeout(state: DrillState): Promise<ReapResult> {
  await sleep(1500)
  const reap = await providerReap({ env: state.env, caller: state.caller })
  check(
    state,
    '执行超时被回收为 execution_timeout',
    reapedFor(reap, state.ids.executionTimeoutExec, 'execution_timeout'),
    `status=${reap.status} reaped=${JSON.stringify(reap.reaped)}`,
  )
  const execution = await providerGetExecution({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionTimeoutExec ?? '',
    traceId: 'qa-rec-trace-timeout-exec',
  })
  const body = assertRecord(execution.json, '执行超时执行')
  check(
    state,
    '执行超时终态为 failed/EXECUTION_TIMEOUT',
    executionFailedWith(body, 'EXECUTION_TIMEOUT'),
    `status=${String(body.status)} error=${JSON.stringify(body.error)}`,
  )
  return reap
}

async function prepareLateTimeoutOutput(state: DrillState, job: CreatedJob): Promise<JsonRecord> {
  const prepared = await prepareProviderOutput({
    env: state.env,
    caller: state.caller,
    bytes: state.media.outputJpeg.bytes,
    mode: 'write-grant',
    fileName: `qa-rec-timeout-late-${job.jobId}.jpg`,
  })
  return outputPayloadOf({
    output: prepared,
    sourceObjectVersion: state.source.v2.versionId,
    actual: { ...state.requestPoint },
    width: state.media.outputJpeg.width,
    height: state.media.outputJpeg.height,
  })
}

async function verifyExecLateRejected(
  state: DrillState,
  job: CreatedJob,
  attempt: NonNullable<Awaited<ReturnType<typeof providerClaim>>['attempt']>,
): Promise<{ readonly progress: number; readonly complete: number }> {
  const output = await prepareLateTimeoutOutput(state, job)
  const progress = await providerProgress({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionTimeoutExec ?? '',
    attempt,
    progress: 80,
  })
  const complete = await providerComplete({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionTimeoutExec ?? '',
    attempt,
    output,
  })
  check(
    state,
    '超时终态后迟到进度与完成均被拒绝',
    progress.status === 409 && complete.status === 409,
    `progress=${progress.status}/${errorCodeOf(progress) ?? ''} complete=${complete.status}/${errorCodeOf(complete) ?? ''}`,
  )
  const events = await providerEvents({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionTimeoutExec ?? '',
  })
  check(
    state,
    '执行超时写入 timed_out 审计事件',
    eventTypesOf(events).includes('timed_out'),
    `types=${[...new Set(eventTypesOf(events))].join(',')}`,
  )
  return { progress: progress.status, complete: complete.status }
}

async function verifyExecBusinessOutcome(
  state: DrillState,
  job: CreatedJob,
): Promise<{
  readonly execJobAfter: JsonRecord
  readonly execUsage: Awaited<ReturnType<typeof taskUsageSnapshot>>
}> {
  const jobAfter = await reconcileJob(state, job.jobId)
  const absent = await assetAbsent(state, `ast_${job.jobId}`)
  check(
    state,
    '业务对账执行超时为失败且不登记输出',
    failedJobNoAsset(jobAfter, 'EXECUTION_TIMEOUT', absent.ok),
    `status=${String(jobAfter.status)} error=${JSON.stringify(jobAfter.error)} ${absent.detail}`,
  )
  const usage = await taskUsageSnapshot(state, job.jobId)
  assertTaskReleased(state, '执行超时任务预算释放', usage)
  const events = await frameJobEvents(state.biz, job.jobId)
  check(
    state,
    '执行超时任务释放预算且不结算',
    releasedWithoutSettle(events),
    `types=${[...new Set(eventTypesOf(events))].join(',')}`,
  )
  return { execJobAfter: jobAfter, execUsage: usage }
}

async function verifyAutomaticRecovery(state: DrillState) {
  const { job, executionId } = await submitExecJob(state, 'Restart')
  await sleep(1500)
  await restartAllServices(state, 'timeout', '带过期执行重启平台服务')
  const input = { env: state.env, caller: state.caller, executionId }
  const execution = await providerGetExecution({ ...input, traceId: 'qa-rec-trace-timeout-restart' })
  const body = assertRecord(execution.json, '重启自动回收')
  check(
    state,
    '重启自动将过期执行置为失败，未调用手动回收',
    execution.status === 200 && executionFailedWith(body, 'EXECUTION_TIMEOUT'),
    `status=${String(body.status)} error=${JSON.stringify(body.error)}`,
  )
  const repeated = await providerReap(input)
  const events = await providerEvents(input)
  const timeouts = events.filter((e) => e.type === 'timed_out')
  const reason = recordOf(timeouts[0]?.payload)?.reason
  check(
    state,
    '手动复查无二次回收，原单仅有一条 execution_timeout 事件',
    repeated.status === 200 &&
      repeated.reaped.length === 0 &&
      timeouts.length === 1 &&
      reason === 'execution_timeout',
    `status=${repeated.status} reaped=${repeated.reaped.length} events=${timeouts.length} reason=${String(reason)}`,
  )
  const outcome = await verifyExecBusinessOutcome(state, job)
  return { jobId: job.jobId, executionId, timeouts: timeouts.length, reason, usage: outcome.execUsage }
}

export async function phaseTimeoutAndReap(state: DrillState): Promise<void> {
  await restartWithTimeout(state)
  const queueJob = await submitQueueJob(state)
  const queueReap = await reapQueueTimeout(state)
  const queueOutcome = await verifyQueueBusinessOutcome(state, queueJob)
  const exec = await submitExecJob(state, 'Exec')
  const execReap = await reapExecTimeout(state)
  const late = await verifyExecLateRejected(state, exec.job, exec.attempt)
  const execOutcome = await verifyExecBusinessOutcome(state, exec.job)
  state.phases.timeoutReap = {
    status: 'ok',
    capacityTimeoutMs: 1200,
    queue: {
      jobId: queueJob.jobId,
      executionId: state.ids.executionTimeoutQueue,
      reaped: queueReap.reaped,
      status: stringOf(queueOutcome.queueJobAfter.status) ?? '',
      error: errorCodeOfJob(queueOutcome.queueJobAfter) ?? null,
      usage: queueOutcome.queueUsage,
    },
    automatic: await verifyAutomaticRecovery(state),
    execution: {
      jobId: exec.job.jobId,
      executionId: state.ids.executionTimeoutExec,
      reaped: execReap.reaped,
      status: stringOf(execOutcome.execJobAfter.status) ?? '',
      error: errorCodeOfJob(execOutcome.execJobAfter) ?? null,
      lateProgressStatus: late.progress,
      lateCompleteStatus: late.complete,
      usage: execOutcome.execUsage,
    },
  }
}
