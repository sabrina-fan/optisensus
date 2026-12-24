import type { RenewOutcome } from './mp-003-client.js'
import type { TaskRecord } from './task-records.js'
import { updateOutbox, type TaskRuntime } from './task-service-shared.js'

type AuthorizationInput = {
  readonly expiresAt: Date
  readonly state: 'active' | 'expired'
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
    if (restore) {
      data.status = 'ready'
      data.errorJson = null
    } else if (input.state !== 'active') {
      data.status = 'authorization_blocked'
    }
    await tx.updateTask(task.id, data, now)
    if (restore) {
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
      await tx.updateTask(
        task.id,
        { authorizationExpiresAt: input.expiresAt, authorizationState: input.state },
        now,
      )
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
  if (task.executionId === null) {
    await updateLocalAuthorization(runtime, task, input, now)
    return
  }
  const updatedTask: TaskRecord = { ...task, authorizationExpiresAt: input.expiresAt }
  const result = await runtime.gateway.renew(updatedTask, input.expiresAt, task.localAttempts + 1)
  await recordRenewal(runtime, task, input, result, now)
}
