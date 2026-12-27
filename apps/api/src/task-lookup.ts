import { isAuthorizationInvalid } from './task-authorization.js'
import type { OutboxRecord, TaskRecord } from './task-records.js'
import { cancelIfRequested, syncExecution } from './task-execution.js'
import {
  canResubmit,
  deferredLookupDelayMs,
  recordLookupFailure,
  submitFailureCode,
} from './task-lookup-retry.js'
import { taskRequestOf } from './task-policy.js'
import {
  cancelStateSettled,
  isRecord,
  markOutboxDone,
  updateOutbox,
  type ExecutionValue,
  type TaskRuntime,
} from './task-service-shared.js'

async function adoptFoundExecution(
  runtime: TaskRuntime,
  task: TaskRecord,
  execution: ExecutionValue,
  now: Date,
): Promise<TaskRecord> {
  return runtime.store.transaction(async (tx) => {
    const updated = await tx.claimTask(
      task.id,
      task.version,
      {
        executionId: execution.executionId,
        executionStatus: execution.status,
        usageId: execution.usageId,
        status: execution.status === 'running' ? 'running' : 'accepted',
        progress: Math.max(task.progress, Math.min(100, Math.floor(execution.progress))),
        submissionUnknown: false,
        executionReboundAt: now,
        errorJson: null,
      },
      now,
      runtime.lease,
    )
    if (updated === null) return (await tx.findTask(runtime.scope, task.id)) ?? task
    await markOutboxDone(tx, task.id, 'submit', null, now)
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.lookup_found',
      {
        executionId: execution.executionId,
        status: execution.status,
        idempotencyKey: task.intentKey,
      },
      now,
    )
    return updated
  })
}

async function resumeFoundExecution(
  runtime: TaskRuntime,
  task: TaskRecord,
  execution: ExecutionValue,
  now: Date,
): Promise<void> {
  let current = await adoptFoundExecution(runtime, task, execution, now)
  if (current.cancelRequested && current.executionId !== null && !cancelStateSettled(current)) {
    current = await cancelIfRequested(runtime, current, now)
  }
  await syncExecution(runtime, current, now)
}

async function prepareNotAcceptedResubmit(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
): Promise<boolean> {
  let claimed = false
  await runtime.store.transaction(async (tx) => {
    const updated = await tx.claimTask(
      task.id,
      task.version,
      { status: 'ready', submissionUnknown: false, errorJson: null },
      now,
      runtime.lease,
    )
    if (updated === null) return
    claimed = true
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'pending', nextAttemptAt: null, lastErrorCode: null },
      now,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.lookup_not_accepted',
      { autoResubmit: true, idempotencyKey: task.intentKey },
      now,
    )
  })
  return claimed
}

type LookupDeferredCause = 'cancel_requested' | 'retry_not_allowed' | 'authorization_invalid'

type DeferredLookupSnapshot = {
  readonly attempts: number
  readonly cause: string
  readonly taskStatus: string
  readonly code: string | null
  readonly submitCode: string
}

function deferredSnapshotOf(task: TaskRecord): DeferredLookupSnapshot | null {
  if (!isRecord(task.errorJson) || !isRecord(task.errorJson.deferredLookup)) return null
  const state = task.errorJson.deferredLookup
  if (
    typeof state.attempts !== 'number' ||
    !Number.isSafeInteger(state.attempts) ||
    state.attempts < 1 ||
    typeof state.cause !== 'string' ||
    typeof state.taskStatus !== 'string' ||
    typeof state.submitCode !== 'string'
  ) {
    return null
  }
  return {
    attempts: state.attempts,
    cause: state.cause,
    taskStatus: state.taskStatus,
    code: typeof state.code === 'string' ? state.code : null,
    submitCode: state.submitCode,
  }
}

function deferCauseOf(task: TaskRecord, now: Date): LookupDeferredCause | null {
  const policy = taskRequestOf(task.requestJson).retryPolicy
  if (task.cancelRequested) return 'cancel_requested'
  if (!canResubmit(policy, task.localAttempts, submitFailureCode(task))) return 'retry_not_allowed'
  return isAuthorizationInvalid(task, now) ? 'authorization_invalid' : null
}

function deferredCodeOf(task: TaskRecord, cause: LookupDeferredCause, submitCode: string): string {
  if (cause === 'authorization_invalid') {
    return task.authorizationState === 'revoked' ? 'AUTHORIZATION_REVOKED' : 'AUTHORIZATION_EXPIRED'
  }
  if (isRecord(task.errorJson) && typeof task.errorJson.code === 'string') return task.errorJson.code
  return submitCode
}

function sameDeferredState(
  previous: DeferredLookupSnapshot | null,
  task: TaskRecord,
  cause: LookupDeferredCause,
  code: string,
  submitCode: string,
): boolean {
  return (
    previous !== null &&
    previous.cause === cause &&
    previous.taskStatus === task.status &&
    previous.code === code &&
    previous.submitCode === submitCode
  )
}

function deferredAttemptsOf(previous: DeferredLookupSnapshot | null, unchanged: boolean): number {
  if (!unchanged || previous === null) return 1
  return Math.min(previous.attempts + 1, 1_000_000)
}

type DeferredErrorState = {
  readonly code: string
  readonly submitCode: string
  readonly attempts: number
  readonly nextLookupAt: Date
}

function deferredErrorJson(
  task: TaskRecord,
  cause: LookupDeferredCause,
  state: DeferredErrorState,
): Record<string, unknown> {
  return {
    ...(isRecord(task.errorJson) ? task.errorJson : {}),
    ...(cause === 'authorization_invalid'
      ? { code: state.code, submitCode: state.submitCode, retryable: false }
      : {}),
    nextLookupAt: state.nextLookupAt.toISOString(),
    deferredLookup: {
      attempts: state.attempts,
      cause,
      taskStatus: task.status,
      code: state.code,
      submitCode: state.submitCode,
    },
  }
}

type DeferredPlan = {
  readonly unchanged: boolean
  readonly attempts: number
  readonly code: string
  readonly nextLookupAt: Date
  readonly errorJson: Record<string, unknown>
}

function deferredPlanOf(task: TaskRecord, cause: LookupDeferredCause, now: Date): DeferredPlan {
  const submitCode = submitFailureCode(task)
  const code = deferredCodeOf(task, cause, submitCode)
  const previous = deferredSnapshotOf(task)
  const unchanged = sameDeferredState(previous, task, cause, code, submitCode)
  const attempts = deferredAttemptsOf(previous, unchanged)
  const nextLookupAt = new Date(now.getTime() + deferredLookupDelayMs(attempts))
  const errorJson = deferredErrorJson(task, cause, { code, submitCode, attempts, nextLookupAt })
  return { unchanged, attempts, code, nextLookupAt, errorJson }
}

async function deferNotAccepted(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
  cause: LookupDeferredCause,
): Promise<boolean> {
  // 自然过期和显式失效必须进入同一个可续签状态，同时保留迟到原单的查单依据。
  const blocked =
    cause === 'authorization_invalid'
      ? ({
          status: 'authorization_blocked',
          authorizationState: task.authorizationState === 'revoked' ? 'revoked' : 'expired',
        } as const)
      : undefined
  const deferredTask = blocked ? { ...task, ...blocked } : task
  const plan = deferredPlanOf(deferredTask, cause, now)
  return runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      { ...blocked, submissionUnknown: true, errorJson: plan.errorJson },
      now,
      runtime.lease,
    )
    if (claimed === null) return false
    if (!plan.unchanged) {
      await tx.insertEvent(
        runtime.scope,
        task.id,
        'task.lookup_deferred',
        {
          reason: 'submit_outcome_unknown',
          cause,
          idempotencyKey: task.intentKey,
          submissionUnknown: true,
          taskStatus: deferredTask.status,
          code: plan.code,
          attempt: plan.attempts,
          nextLookupAt: plan.nextLookupAt.toISOString(),
        },
        now,
      )
    }
    return true
  })
}

export type LookupResumeResult = 'done' | 'resubmit' | 'deferred'

function submitStillInFlight(submit: OutboxRecord | null | undefined, now: Date): boolean {
  return (
    submit?.status === 'sending' &&
    submit.nextAttemptAt !== null &&
    submit.nextAttemptAt.getTime() > now.getTime()
  )
}

function externalTaskLeaseActive(runtime: TaskRuntime, task: TaskRecord, now: Date): boolean {
  return (
    runtime.lease === undefined &&
    task.leaseOwner !== null &&
    task.leaseExpiresAt !== null &&
    task.leaseExpiresAt.getTime() > now.getTime()
  )
}

async function resolveNotAccepted(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
): Promise<LookupResumeResult> {
  const cause = deferCauseOf(task, now)
  if (cause !== null) {
    await deferNotAccepted(runtime, task, now, cause)
    return 'deferred'
  }
  const claimed = await prepareNotAcceptedResubmit(runtime, task, now)
  return claimed ? 'resubmit' : 'done'
}

async function recordKeyLookupFailure(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
  notFound: boolean,
): Promise<void> {
  await recordLookupFailure({
    runtime,
    task,
    now,
    code: notFound ? 'LOOKUP_NOT_FOUND' : 'LOOKUP_UNAVAILABLE',
    reason: notFound ? 'lookup_404' : 'timeout-or-unavailable',
    via: 'key',
  })
}

export async function lookupAndResume(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
  submitOutbox?: OutboxRecord | null,
): Promise<LookupResumeResult> {
  const lookup = await runtime.gateway.lookup(task)
  if (lookup.kind === 'found') {
    await resumeFoundExecution(runtime, task, lookup.execution, now)
    return 'done'
  }
  // 查到原单可以立即接管。发送仍在途时，负面查单不能替代原请求的结果。
  const submit =
    submitOutbox === undefined
      ? await runtime.store.transaction((tx) => tx.findOutbox(task.id, 'submit'))
      : submitOutbox
  if (
    !task.cancelRequested &&
    (submitStillInFlight(submit, now) || externalTaskLeaseActive(runtime, task, now))
  ) {
    return 'deferred'
  }
  if (lookup.kind === 'authoritative-not-accepted') {
    return resolveNotAccepted(runtime, task, now)
  }
  await recordKeyLookupFailure(runtime, task, now, lookup.kind === 'not-found')
  return 'done'
}
