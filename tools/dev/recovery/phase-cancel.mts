import type { JsonRecord } from '../integration/safety.mts'
import { assetAbsent } from './asset-status.mts'
import { createReadyFrameJob, reconcileJob, taskUsageSnapshot } from './api-helpers.mts'
import { frameJobAction, frameJobEvents } from './business.mts'
import { outputPayloadOf } from './frame-helpers.mts'
import {
  errorCodeOf,
  prepareProviderOutput,
  providerClaim,
  providerComplete,
  providerGetExecution,
} from './provider.mts'
import { check, type CreatedJob, type DrillState } from './state.mts'
import {
  assertEventTypes,
  assertTaskReleased,
  errorCodeOfJob,
  jobOfResponse,
  recordOf,
  recordsOf,
  stringOf,
} from './values.mts'

type CancelClaim = Awaited<ReturnType<typeof providerClaim>>

async function submitCancellableJob(
  state: DrillState,
): Promise<{ readonly job: CreatedJob; readonly claim: CancelClaim }> {
  const job = await createReadyFrameJob(state, `qa-rec-cancel-${state.env.runId}`)
  state.ids.frameCancel = job.jobId
  const submitted = await reconcileJob(state, job.jobId)
  const executionId = stringOf(submitted.executionId)
  check(
    state,
    '取消演练任务已提交平台',
    submitted.status === 'accepted' && executionId !== undefined,
    `status=${String(submitted.status)} execution=${String(executionId)}`,
  )
  state.ids.executionCancel = executionId ?? ''
  const claim = await providerClaim({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionCancel,
    leaseOwner: 'provider-cancel',
    leaseTtlMs: 30_000,
  })
  check(
    state,
    '取消演练任务已被模拟供应商认领',
    claim.status === 200 && claim.attempt !== undefined,
    `status=${claim.status}`,
  )
  return { job, claim }
}

async function cancelInFlight(state: DrillState, job: CreatedJob): Promise<JsonRecord> {
  const cancelResponse = await frameJobAction(state.biz, job.jobId, 'cancel')
  const cancelled = jobOfResponse(cancelResponse, '取消在途取帧任务', [200])
  check(
    state,
    '取消在途任务返回已取消终态',
    cancelled.status === 'cancelled' && cancelled.cancelRequested === true,
    `status=${String(cancelled.status)} cancelRequested=${String(cancelled.cancelRequested)}`,
  )
  const platformCancelled = await providerGetExecution({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionCancel ?? '',
    traceId: 'qa-rec-trace-cancel',
  })
  check(
    state,
    '平台执行同步取消',
    platformCancelled.status === 200 && recordOf(platformCancelled.json)?.status === 'cancelled',
    `status=${String(recordOf(platformCancelled.json)?.status)}`,
  )
  return cancelled
}

async function attemptLateCompletionAfterCancel(
  state: DrillState,
  job: CreatedJob,
  claim: CancelClaim,
): Promise<Awaited<ReturnType<typeof providerComplete>>> {
  const latePrepared = await prepareProviderOutput({
    env: state.env,
    caller: state.caller,
    bytes: state.media.outputJpeg.bytes,
    mode: 'write-grant',
    fileName: `qa-rec-cancel-late-${job.jobId}.jpg`,
  })
  const lateComplete = await providerComplete({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionCancel ?? '',
    attempt: claim.attempt!,
    output: outputPayloadOf({
      output: latePrepared,
      sourceObjectVersion: state.source.v2.versionId,
      actual: { ...state.requestPoint },
      width: state.media.outputJpeg.width,
      height: state.media.outputJpeg.height,
    }),
  })
  check(
    state,
    '取消后迟到的完成被拒绝且不覆盖取消终态',
    lateComplete.status === 409,
    `status=${lateComplete.status} code=${errorCodeOf(lateComplete) ?? ''}`,
  )
  const cancelledAfter = await providerGetExecution({
    env: state.env,
    caller: state.caller,
    executionId: state.ids.executionCancel ?? '',
    traceId: 'qa-rec-trace-cancel-after',
  })
  check(
    state,
    '迟到完成尝试后平台仍为已取消',
    recordOf(cancelledAfter.json)?.status === 'cancelled',
    `status=${String(recordOf(cancelledAfter.json)?.status)}`,
  )
  return lateComplete
}

function cleanupRecordPreserved(cleanup: JsonRecord | undefined, before: readonly JsonRecord[]): boolean {
  if (cleanup === undefined || !Array.isArray(cleanup.deleted)) return false
  if (cleanup.deleted.length !== 0) return false
  const sourceEntries = before.filter((entry) => entry.role === 'source_original')
  const sourcesRetained = sourceEntries.every(
    (entry) => entry.retain === true && entry.cleanupEligible === false,
  )
  return (
    sourceEntries.length >= 1 &&
    sourcesRetained &&
    Array.isArray(cleanup.retained) &&
    cleanup.retained.length >= 2
  )
}

async function verifyCancelAuditAndCleanup(
  state: DrillState,
  job: CreatedJob,
): Promise<{
  readonly cleanup: JsonRecord | undefined
  readonly usage: Awaited<ReturnType<typeof taskUsageSnapshot>>
}> {
  const events = await frameJobEvents(state.biz, job.jobId)
  assertEventTypes(state, '取消任务审计与清理记录完整', events, [
    'task.cancel_requested',
    'task.cancel_accepted',
    'task.terminal',
    'task.budget_released',
    'frame.cleanup_recorded',
  ])
  const cleanupEvent = events.find((event) => stringOf(event.type) === 'frame.cleanup_recorded')
  const cleanupPayload = recordOf(cleanupEvent?.payload)
  const cleanup = recordOf(cleanupPayload?.cleanup)
  const beforeEntries = recordsOf(cleanupPayload?.before)
  check(
    state,
    '取消清理记录保留源对象与历史登记对象且未执行删除',
    cleanupRecordPreserved(cleanup, beforeEntries),
    `cleanup=${JSON.stringify(cleanup).slice(0, 300)}`,
  )
  const usage = await taskUsageSnapshot(state, job.jobId)
  assertTaskReleased(state, '取消任务释放预算且不结算', usage, 'execution_cancelled')
  const absent = await assetAbsent(state, `ast_${job.jobId}`)
  check(state, '取消任务未登记输出素材', absent.ok, absent.detail)
  await reconcileJob(state, job.jobId)
  const usageAgain = await taskUsageSnapshot(state, job.jobId)
  const unchanged =
    usageAgain.ledgerCount === usage.ledgerCount && (usageAgain.ledgerKinds.release ?? 0) === 2
  check(
    state,
    '取消终态重复对账保持取消且不重复释放',
    unchanged,
    `ledger=${usage.ledgerCount}->${usageAgain.ledgerCount}`,
  )
  return { cleanup, usage }
}

async function verifyLocalCancel(state: DrillState) {
  const localJob = await createReadyFrameJob(state, `qa-rec-cancel-local-${state.env.runId}`)
  state.ids.frameCancelLocal = localJob.jobId
  const localCancel = await frameJobAction(state.biz, localJob.jobId, 'cancel')
  const localCancelled = jobOfResponse(localCancel, '取消未派发取帧任务', [200])
  check(
    state,
    '未派发任务取消直接落取消终态',
    localCancelled.status === 'cancelled' && errorCodeOfJob(localCancelled) === 'CANCELLED_BEFORE_DISPATCH',
    `status=${String(localCancelled.status)} error=${JSON.stringify(localCancelled.error)}`,
  )
  const localEvents = await frameJobEvents(state.biz, localJob.jobId)
  assertEventTypes(state, '未派发取消记录审计与清理', localEvents, [
    'task.cancel_requested',
    'task.cancelled',
    'task.budget_released',
    'frame.cleanup_recorded',
  ])
  const usage = await taskUsageSnapshot(state, localJob.jobId)
  assertTaskReleased(state, '未派发取消释放预算且不结算', usage, 'cancelled_before_dispatch')
  return { jobId: localJob.jobId, status: stringOf(localCancelled.status) ?? '', usage }
}

export async function phaseCancelAndCleanup(state: DrillState): Promise<void> {
  const { job, claim } = await submitCancellableJob(state)
  const cancelled = await cancelInFlight(state, job)
  const lateComplete = await attemptLateCompletionAfterCancel(state, job, claim)
  const audit = await verifyCancelAuditAndCleanup(state, job)
  const local = await verifyLocalCancel(state)
  state.phases.cancel = {
    status: 'ok',
    inFlight: {
      jobId: job.jobId,
      executionId: state.ids.executionCancel,
      status: stringOf(cancelled.status) ?? '',
      lateCompleteStatus: lateComplete.status,
      cleanupRetained: Array.isArray(audit.cleanup?.retained) ? audit.cleanup.retained.length : 0,
      usage: audit.usage,
    },
    local,
  }
}
