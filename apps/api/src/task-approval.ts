import type { TaskRecord, TaskScope } from './task-records.js'
import { updateOutbox } from './task-service-shared.js'
import type { TaskStore } from './task-store.js'
import { releaseBudgetInTx } from './task-usage.js'

type ApprovalInput = {
  readonly scope: TaskScope
  readonly task: TaskRecord
  readonly decision: 'approve' | 'reject'
  readonly userId: string
  readonly now: Date
}

async function recordApproved(store: TaskStore, input: ApprovalInput): Promise<void> {
  await store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      input.task.id,
      input.task.version,
      { approvalStatus: 'approved', status: 'ready' },
      input.now,
    )
    if (claimed === null) return
    await tx.insertEvent(input.scope, input.task.id, 'task.approved', { approvedBy: input.userId }, input.now)
  })
}

async function recordRejected(store: TaskStore, input: ApprovalInput): Promise<void> {
  await store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      input.task.id,
      input.task.version,
      {
        approvalStatus: 'rejected',
        status: 'failed',
        errorJson: { code: 'APPROVAL_REJECTED', retryable: false },
        terminalAt: input.now,
      },
      input.now,
    )
    if (claimed === null) return
    await updateOutbox(
      tx,
      input.task.id,
      'submit',
      { status: 'blocked', lastErrorCode: 'APPROVAL_REJECTED', nextAttemptAt: null },
      input.now,
    )
    await tx.insertEvent(input.scope, input.task.id, 'task.rejected', { rejectedBy: input.userId }, input.now)
    await releaseBudgetInTx(tx, input.scope, input.task.id, 'approval_rejected', input.now)
  })
}

export async function decideApproval(store: TaskStore, input: ApprovalInput): Promise<void> {
  if (input.decision === 'approve') await recordApproved(store, input)
  else await recordRejected(store, input)
}
