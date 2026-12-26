import type { ConnectedBusinessClient } from '@optisensus/database'
import {
  listReservationsInScope,
  releaseBudgetInScope,
  reserveBudget,
  type ReserveInput,
  type ReservationScope,
} from './budget-lifecycle.ts'
import {
  bindReservationReferences,
  listReservationsByReference,
  markBudgetReview,
} from './budget-reservation-refs.ts'
import type { BudgetReservationRecord } from './budget-records.ts'
import { uniqueViolation } from './task-store-codec.ts'

type ReferenceInput = {
  readonly executionId: string | null
  readonly usageId: string | null
  readonly now: Date
}

export type TaskCallBudgetStore = {
  reserveCallBudget(input: ReserveInput): Promise<BudgetReservationRecord[]>
  releaseTaskBudgetInScope(
    taskId: string,
    scope: ReservationScope,
    reason: string,
    now: Date,
  ): Promise<BudgetReservationRecord[]>
  bindReservationReferences(
    taskId: string,
    scope: ReservationScope,
    input: ReferenceInput,
  ): Promise<BudgetReservationRecord[]>
  markBudgetReview(
    taskId: string,
    scope: ReservationScope,
    reason: string,
    input: ReferenceInput,
  ): Promise<void>
  listReservationsByReference(
    reference: { readonly usageId?: string; readonly executionId?: string },
    scope: ReservationScope,
  ): Promise<BudgetReservationRecord[]>
}

export function taskCallBudgetMethods(client: ConnectedBusinessClient): TaskCallBudgetStore {
  return {
    reserveCallBudget: async (input) => {
      try {
        return await client.$transaction((transaction) => reserveBudget(transaction, input))
      } catch (error) {
        if (!uniqueViolation(error)) throw error
        const existing = await listReservationsInScope(client, input.taskId, input.scope)
        if (existing.length === 0) throw error
        return existing
      }
    },
    releaseTaskBudgetInScope: (taskId, scope, reason, now) =>
      client.$transaction((transaction) => releaseBudgetInScope(transaction, taskId, scope, reason, { now })),
    bindReservationReferences: (taskId, scope, input) =>
      client.$transaction((transaction) => bindReservationReferences(transaction, taskId, scope, input)),
    markBudgetReview: (taskId, scope, reason, input) =>
      client.$transaction((transaction) => markBudgetReview(transaction, taskId, scope, reason, input)),
    listReservationsByReference: (reference, scope) => listReservationsByReference(client, reference, scope),
  }
}
