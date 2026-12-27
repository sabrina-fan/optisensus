import type { RenewOutcome } from './mp-003-client.js'
import type { TaskRecord } from './task-records.js'
import { failure, updateOutbox, type TaskRuntime } from './task-service-shared.js'

type AuthorizationInput = {
  readonly expiresAt: Date
  readonly state: 'active' | 'expired'
}

export function isAuthorizationInvalid(task: TaskRecord, now: Date): boolean {
  return task.authorizationState !== 'active' || task.authorizationExpiresAt.getTime() <= now.getTime()
}

export async function markAuthorizationBlocked(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
): Promise<void> {
  const code = task.authorizationState === 'revoked' ? 'AUTHORIZATION_REVOKED' : 'AUTHORIZATION_EXPIRED'
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        status: 'authorization_blocked',
        authorizationState: 'expired',
        submissionUnknown: false,
        errorJson: { code, retryable: false },
      },
      now,
      runtime.lease,
    )
    if (claimed === null) return
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'blocked', lastErrorCode: code, nextAttemptAt: null },
      now,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.dispatch_blocked',
      { reason: 'authorization_invalid', code },
      now,
    )
  })
}

function shouldRestore(task: TaskRecord, state: 'active' | 'expired'): boolean {
  if (state !== 'active' || task.approvalStatus === 'rejected' || task.cancelRequested) return false
  return task.status === 'authorization_blocked' || task.status === 'ready' || task.status === 'rate_limited'
}

async function updateLocalAuthorization(
  runtime: TaskRuntime,
  task: TaskRecord,
  input: AuthorizationInput,
  now: Date,
): Promise<void> {
  const restore = shouldRestore(task, input.state)
  await runtime.store.transaction(async (tx) => {
    const data: Record<string, unknown> = {
      authorizationExpiresAt: input.expiresAt,
      authorizationState: input.state,
    }
    // 续签只能恢复授权。原提交未决时保留查单依据、发送租约和重试上限。
    if (restore && task.submissionUnknown) {
      data.status = 'dispatching'
    } else if (restore) {
      data.status = 'ready'
      data.errorJson = null
      data.submissionUnknown = false
    } else if (input.state !== 'active') {
      data.status = 'authorization_blocked'
    }
    const claimed = await tx.claimTask(task.id, task.version, data, now, runtime.lease)
    if (claimed === null) failure('AUTHORIZATION_CONFLICT')
    if (restore && !task.submissionUnknown) {
      await updateOutbox(
        tx,
        task.id,
        'submit',
        { status: 'pending', nextAttemptAt: null, lastErrorCode: null },
        now,
      )
    }
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.authorization_updated',
      {
        authorizationState: input.state,
        authorizationExpiresAt: input.expiresAt.toISOString(),
        restored: restore,
      },
      now,
    )
  })
}

async function recordRenewal(
  runtime: TaskRuntime,
  task: TaskRecord,
  input: AuthorizationInput,
  result: RenewOutcome,
  now: Date,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    if (result.kind === 'renewed') {
      const claimed = await tx.claimRenewal(runtime.scope, task, input, now, runtime.lease)
      if (!claimed) failure('AUTHORIZATION_CONFLICT')
      await tx.insertEvent(
        runtime.scope,
        task.id,
        'task.authorization_updated',
        {
          authorizationState: input.state,
          authorizationExpiresAt: input.expiresAt.toISOString(),
        },
        now,
      )
      await tx.insertEvent(
        runtime.scope,
        task.id,
        'task.authorization_renewed',
        { authorizationExpiresAt: result.authorizationExpiresAt },
        now,
      )
      return
    }
    const fresh = await tx.findTask(runtime.scope, task.id)
    if (fresh === null || fresh.executionId !== task.executionId) return
    const claimed = await tx.claimTask(fresh.id, fresh.version, {}, now, runtime.lease)
    if (claimed === null) return
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.authorization_renew_failed',
      {
        requestedExpiresAt: input.expiresAt.toISOString(),
        code: result.code,
        retryable: result.retryable,
      },
      now,
    )
  })
}

export async function applyAuthorizationUpdate(
  runtime: TaskRuntime,
  task: TaskRecord,
  input: AuthorizationInput,
  now: Date,
): Promise<void> {
  if (task.cancelRequested || task.authorizationState === 'revoked') failure('AUTHORIZATION_CONFLICT')
  if (task.executionId === null) {
    await updateLocalAuthorization(runtime, task, input, now)
    return
  }
  const updatedTask: TaskRecord = { ...task, authorizationExpiresAt: input.expiresAt }
  const result = await runtime.gateway.renew(updatedTask, input.expiresAt, Math.max(1, task.localAttempts))
  await recordRenewal(runtime, task, input, result, now)
  if (result.kind !== 'renewed') failure('AUTHORIZATION_CONFLICT')
}
