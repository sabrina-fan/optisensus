import type { BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { releaseBudgetInScope, settleBudgetInTransaction } from './budget-lifecycle.js'
import { markBudgetReview } from './budget-reservation-refs.js'
import type { BudgetReservationRecord, LedgerEntryRecord, PricingRuleRecord } from './budget-records.js'
import { hydrateTasks } from './jm-budget-hydrate.js'
import {
  saveUnheld,
  postVideo,
  findActiveJmPricingRules,
  findJmReservationForTaskKey,
  listJmLedgerEntriesByTaskKeys,
  listJmReservationsByTaskKeys,
  reserveJmBudgetInTransaction,
  reserveJmBudgetTransaction,
  updateJmReservationMetadata,
  type JmBudgetLedgerTx,
  type JmBudgetLockScope,
  type JmLedgerScope,
  type ReserveJmBudgetInput,
  type ReserveJmBudgetResult,
} from './jm-budget-ledger.js'
import { reverseReservationInTransaction } from './usage-store.js'

function jmBudgetTransaction(
  transaction: BusinessTransaction,
  jmTaskId: string,
  scope: JmBudgetLockScope,
): JmBudgetLedgerTx {
  const ledgerScope: JmLedgerScope = {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
  return {
    postVideo: (task, order, prior, now) => postVideo(transaction, task, order, prior, now),
    saveUnheld: (task, order, now) => saveUnheld(transaction, task, order, now),
    lockGeneration: async () => {
      await transaction.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`jm_generation:${jmTaskId}`})::bigint)::text)`
    },
    reservationForTaskKey: (ledgerTaskKey) => findJmReservationForTaskKey(transaction, ledgerTaskKey),
    findActivePricingRules: () => findActiveJmPricingRules(transaction, ledgerScope),
    reserveJmBudget: (input) =>
      reserveJmBudgetInTransaction(transaction, { ...input, jmTaskId: input.jmTaskId ?? jmTaskId }),
    settleTaskBudget: (ledgerTaskKey, input) =>
      settleBudgetInTransaction(transaction, ledgerTaskKey, {
        ...input,
        scope: input.scope ?? scope,
      }),
    releaseTaskBudget: (ledgerTaskKey, reason, now, tag) =>
      releaseBudgetInScope(transaction, ledgerTaskKey, scope, reason, { now, tag }),
    reverseReservation: (input) => reverseReservationInTransaction(transaction, input),
    markBudgetReview: (ledgerTaskKey, reason, input) =>
      markBudgetReview(transaction, ledgerTaskKey, scope, reason, input),
    updateReservationMetadata: (ledgerTaskKey, patch, now) =>
      updateJmReservationMetadata(transaction, ledgerTaskKey, patch, now),
    hydrateTask: async (task) => {
      await hydrateTasks(transaction, [task], 'projected')
      return task
    },
  }
}

export type JmBudgetStore = {
  withJmBudgetLock<T>(
    jmTaskId: string,
    scope: JmBudgetLockScope,
    fn: (tx: JmBudgetLedgerTx) => Promise<T>,
  ): Promise<T>
  findActiveJmPricingRules(scope: JmLedgerScope): Promise<PricingRuleRecord[]>
  reserveJmBudget(input: ReserveJmBudgetInput): Promise<ReserveJmBudgetResult>
  listJmReservationsByTaskKeys(
    scope: JmLedgerScope,
    ledgerTaskKeys: readonly string[],
  ): Promise<BudgetReservationRecord[]>
  listJmLedgerEntriesByTaskKeys(
    scope: JmLedgerScope,
    ledgerTaskKeys: readonly string[],
  ): Promise<LedgerEntryRecord[]>
}

export function jmBudgetMethods(client: ConnectedBusinessClient): JmBudgetStore {
  return {
    withJmBudgetLock: <T>(
      jmTaskId: string,
      scope: JmBudgetLockScope,
      fn: (tx: JmBudgetLedgerTx) => Promise<T>,
    ) =>
      client.$transaction(async (transaction) => {
        await transaction.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`jm_budget:${jmTaskId}`})::bigint)::text)`
        return fn(jmBudgetTransaction(transaction, jmTaskId, scope))
      }),
    findActiveJmPricingRules: (scope: JmLedgerScope) => findActiveJmPricingRules(client, scope),
    reserveJmBudget: (input: ReserveJmBudgetInput) => reserveJmBudgetTransaction(client, input),
    listJmReservationsByTaskKeys: (scope: JmLedgerScope, keys: readonly string[]) =>
      listJmReservationsByTaskKeys(client, scope, keys),
    listJmLedgerEntriesByTaskKeys: (scope: JmLedgerScope, keys: readonly string[]) =>
      listJmLedgerEntriesByTaskKeys(client, scope, keys),
  }
}
