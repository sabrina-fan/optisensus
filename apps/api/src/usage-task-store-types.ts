import type { BudgetTxOps } from './budget-lifecycle.js'
import type { ReviewMark } from './budget-reservation-policy.js'
import type { EventRecord, OutboxRecord, TaskLeaseFence, TaskRecord, TaskScope } from './task-records.js'
import type { renewalOps } from './task-store-authorization.js'
import type { Row } from './task-store-codec.js'

export type TaskTx = BudgetTxOps &
  ReturnType<typeof renewalOps> & {
    markBudgetReview(input: ReviewMark): Promise<void>
    findIntent(
      scope: TaskScope,
      operation: string,
      intentKey: string,
    ): Promise<{ readonly taskId: string } | null>
    findTask(scope: TaskScope, taskId: string): Promise<TaskRecord | null>
    updateTask(taskId: string, data: Row, now: Date): Promise<TaskRecord>
    claimTask(
      taskId: string,
      expectedVersion: number,
      data: Row,
      now: Date,
      fence?: TaskLeaseFence,
    ): Promise<TaskRecord | null>
    insertEvent(
      scope: TaskScope,
      taskId: string,
      type: string,
      payload: unknown,
      now: Date,
    ): Promise<EventRecord>
    listEvents(scope: TaskScope, taskId: string, after: number): Promise<EventRecord[]>
    listOutbox(taskId: string): Promise<OutboxRecord[]>
    findOutbox(taskId: string, operation: string): Promise<OutboxRecord | null>
    createOutbox(input: {
      readonly taskId: string
      readonly scope: TaskScope
      readonly operation: string
      readonly maxAttempts: number
      readonly now: Date
    }): Promise<OutboxRecord>
    updateOutbox(outboxId: string, data: Row, now: Date, guard?: Row): Promise<number>
  }
