import type { AccessStore } from './access-store.js'
import { budgetAccountWriter, usageAdminWriter } from './usage-target.js'
import { reservationCny } from './budget-cny.js'
import { deriveWrite, sameDerivation, type CanvasDeriveInput } from './task-store-derive-input.js'
import { randomUUID } from 'node:crypto'
import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import type {
  EventRecord,
  OutboxRecord,
  TaskLeaseFence,
  TaskLeaseRenewOptions,
  TaskRecord,
  TaskScope,
} from './task-records.ts'
import {
  listReservationsInScope,
  settleBudgetTransaction,
  budgetOps,
  type BudgetTxOps,
  type ReservationScope,
} from './budget-lifecycle.ts'
import { findActivePricingRule } from './budget-access.ts'
import { jmBudgetMethods, type JmBudgetStore } from './task-store-jm-budget.js'
import type {
  BudgetAccountRecord,
  BudgetReservationRecord,
  MeasuredUsageInput,
  PricingRuleRecord,
  SettleBudgetResult,
} from './budget-records.ts'
import {
  budgetSummary,
  createPricingRule,
  reverseReservation,
  type BudgetSummary,
  type BudgetSummaryFilter,
  type CreatePricingRuleInput,
  type ReverseReservationInput,
  type ReverseReservationResult,
  type SetBudgetAccountInput,
} from './usage-store.ts'
import {
  intentCreateData,
  taskCreateData,
  taskLeaseFenceWhere,
  taskScopeWhere,
  toEvent,
  toOutbox,
  toTask,
  uniqueViolation,
  type Row,
  type TaskCreateInput,
  type TaskWriteInput,
} from './task-store-codec.ts'
import { renewalOps } from './task-store-authorization.ts'
import { taskWorkerStoreOperations, type WorkerTaskInput } from './task-store-worker.js'
import { taskCallBudgetMethods, type TaskCallBudgetStore } from './task-budget-call-ops.ts'

type CreateResult =
  | { readonly kind: 'created' | 'replayed'; readonly task: TaskRecord }
  | { readonly kind: 'conflict' }

export type TaskTx = BudgetTxOps &
  ReturnType<typeof renewalOps> & {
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

function intentOps(client: BusinessModels): Pick<TaskTx, 'findIntent'> {
  return {
    async findIntent(scope, operation, intentKey) {
      const row = await client.businessTaskIntent.findFirst({
        where: {
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          workbench: scope.workbench,
          projectId: scope.projectId,
          operation,
          intentKey,
        },
      })
      return row === null ? null : { taskId: String(row.taskId) }
    },
  }
}

function taskOps(client: BusinessModels): Pick<TaskTx, 'findTask' | 'updateTask' | 'claimTask'> {
  const taskDelegate = client.businessTask
  return {
    async findTask(scope, taskId) {
      const row = await taskDelegate.findFirst({ where: { id: taskId, ...taskScopeWhere(scope) } })
      return row === null ? null : toTask(row)
    },
    async updateTask(taskId, data, now) {
      const row = await taskDelegate.update({
        where: { id: taskId },
        data: { ...data, updatedAt: now, version: { increment: 1 } },
      })
      return toTask(row)
    },
    async claimTask(taskId, expectedVersion, data, now, fence) {
      const changed = await taskDelegate.updateMany({
        where: { id: taskId, version: expectedVersion, ...taskLeaseFenceWhere(fence) },
        data: { ...data, updatedAt: now, version: { increment: 1 } },
      })
      if (changed.count === 0) return null
      const row = await taskDelegate.findUnique({ where: { id: taskId } })
      return row === null ? null : toTask(row)
    },
  }
}

function eventOps(client: BusinessModels): Pick<TaskTx, 'insertEvent' | 'listEvents'> {
  const eventDelegate = client.businessTaskEvent
  return {
    async insertEvent(scope, taskId, type, payload, now) {
      const last = await eventDelegate.findFirst({ where: { taskId }, orderBy: { seq: 'desc' } })
      const seq = (last === null ? 0 : Number(last.seq)) + 1
      const row = await eventDelegate.create({
        data: {
          id: `tevt_${randomUUID()}`,
          taskId,
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          seq,
          type,
          payload: payload ?? {},
          createdAt: now,
        },
      })
      return toEvent(row)
    },
    async listEvents(scope, taskId, after) {
      const rows = await eventDelegate.findMany({
        where: {
          taskId,
          workspaceId: scope.workspaceId,
          ownerNamespace: scope.ownerNamespace,
          seq: { gt: after },
        },
        orderBy: { seq: 'asc' },
      })
      return rows.map(toEvent)
    },
  }
}

function outboxOps(
  client: BusinessModels,
): Pick<TaskTx, 'listOutbox' | 'findOutbox' | 'createOutbox' | 'updateOutbox'> {
  const outboxDelegate = client.businessTaskOutbox
  return {
    async listOutbox(taskId) {
      const rows = await outboxDelegate.findMany({
        where: { taskId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toOutbox)
    },
    async findOutbox(taskId, operation) {
      const row = await outboxDelegate.findFirst({ where: { taskId, operation } })
      return row === null ? null : toOutbox(row)
    },
    async createOutbox(input) {
      const row = await outboxDelegate.create({
        data: {
          id: `tout_${randomUUID()}`,
          taskId: input.taskId,
          workspaceId: input.scope.workspaceId,
          ownerNamespace: input.scope.ownerNamespace,
          operation: input.operation,
          status: 'pending',
          attempts: 0,
          maxAttempts: input.maxAttempts,
          nextAttemptAt: null,
          lastErrorCode: null,
          createdAt: input.now,
          updatedAt: input.now,
          completedAt: null,
        },
      })
      return toOutbox(row)
    },
    async updateOutbox(outboxId, data, now, guard) {
      const changed = await outboxDelegate.updateMany({
        where: { id: outboxId, ...guard },
        data: { ...data, updatedAt: now },
      })
      return changed.count
    },
  }
}

function txOps(client: BusinessModels): TaskTx {
  return {
    ...intentOps(client),
    ...taskOps(client),
    ...renewalOps(client.businessTask),
    ...eventOps(client),
    ...outboxOps(client),
    ...budgetOps(client),
  }
}

export type TaskStore = TaskCallBudgetStore &
  JmBudgetStore & {
    createCanvasDerive(input: CanvasDeriveInput): Promise<CreateResult>
    createOrGet(input: TaskCreateInput): Promise<CreateResult>
    findTask(scope: TaskScope, taskId: string): Promise<TaskRecord | null>
    findIntent(scope: TaskScope, operation: string, intentKey: string): Promise<string | null>
    listTasks(scope: TaskScope): Promise<TaskRecord[]>
    listOutbox(taskId: string): Promise<OutboxRecord[]>
    listEvents(scope: TaskScope, taskId: string, after: number): Promise<EventRecord[]>
    transaction<T>(fn: (tx: TaskTx) => Promise<T>): Promise<T>
    listReservations(taskId: string): Promise<BudgetReservationRecord[]>
    listScopedReservations(taskId: string, scope: ReservationScope): Promise<BudgetReservationRecord[]>
    settleTaskBudget(taskId: string, input: MeasuredUsageInput): Promise<SettleBudgetResult>
    setBudgetAccount(input: SetBudgetAccountInput): Promise<BudgetAccountRecord>
    createPricingRule(input: CreatePricingRuleInput): Promise<PricingRuleRecord>
    findPricingRule(
      scope: Pick<TaskScope, 'workspaceId' | 'ownerNamespace' | 'workbench'>,
      taskKind: string,
      operation: string,
      model?: string,
    ): Promise<PricingRuleRecord | null>
    reverseReservation(input: ReverseReservationInput): Promise<ReverseReservationResult>
    budgetSummary(filter: BudgetSummaryFilter): Promise<BudgetSummary>
    listWorkerCandidates(input: WorkerTaskInput): Promise<TaskRecord[]>
    claimTaskLease(taskId: string, owner: string, now: Date, expiresAt: Date): Promise<TaskRecord | null>
    renewTaskLease(id: string, owner: string, at: Date, opts?: TaskLeaseRenewOptions): Promise<boolean>
    releaseTaskLease(taskId: string, owner: string, token?: string | null): Promise<void>
    disconnect(): Promise<void>
  }

async function findExistingTask(tx: TaskTx, input: TaskWriteInput): Promise<CreateResult | null> {
  const intent = await tx.findIntent(input.scope, input.request.operation, input.intentKey)
  if (intent === null) return null
  const task = await tx.findTask(input.scope, intent.taskId)
  if (task === null) throw new Error('任务意图缺少对应业务单')
  if ('requestJson' in input && !sameDerivation(task, input)) return { kind: 'conflict' }
  const kind = task.requestDigest === input.digest ? 'replayed' : 'conflict'
  return kind === 'conflict' ? { kind } : { kind, task }
}

async function createNewTask(
  transaction: BusinessModels,
  tx: TaskTx,
  input: TaskWriteInput,
): Promise<CreateResult> {
  const request = input.request
  const taskRow = await transaction.businessTask.create({ data: taskCreateData(input) })
  await transaction.businessTaskIntent.create({ data: intentCreateData(input) })
  if (request.operation === 'media.frame')
    await tx.createOutbox({
      taskId: input.taskId,
      scope: input.scope,
      operation: 'submit',
      maxAttempts: request.retryPolicy.maxAttempts,
      now: input.now,
    })
  await tx.insertEvent(
    input.scope,
    input.taskId,
    'task.created',
    {
      taskKind: request.taskKind,
      operation: request.operation,
      requiresApproval: request.requiresApproval,
      intentKey: input.intentKey,
    },
    input.now,
  )
  const reservations = await tx.reserveBudget({
    scope: input.scope,
    userId: input.userId,
    taskId: input.taskId,
    request,
    now: input.now,
  })
  if (reservations.length > 0) {
    await tx.insertEvent(
      input.scope,
      input.taskId,
      'task.budget_reserved',
      {
        model: reservations[0]?.model,
        reservations: reservations.map((entry) => ({
          reservationId: entry.id,
          unit: entry.unit,
          estimatedAmount: entry.estimatedAmount,
          ...reservationCny(entry),
          multiplierNumerator: entry.multiplierNumerator,
          multiplierDenominator: entry.multiplierDenominator,
        })),
      },
      input.now,
    )
  }
  return { kind: 'created', task: toTask(taskRow) }
}

async function replayAfterUniqueViolation(
  client: ConnectedBusinessClient,
  input: TaskWriteInput,
  original: unknown,
): Promise<CreateResult> {
  return client.$transaction(async (transaction) => {
    const existing = await findExistingTask(txOps(transaction), input)
    if (existing === null) throw original
    return existing
  })
}

async function createOrGetTask(
  client: ConnectedBusinessClient,
  input: TaskWriteInput,
): Promise<CreateResult> {
  try {
    return await client.$transaction(async (transaction) => {
      const tx = txOps(transaction)
      const existing = await findExistingTask(tx, input)
      return existing ?? createNewTask(transaction, tx, input)
    })
  } catch (error) {
    if (!uniqueViolation(error)) throw error
    return replayAfterUniqueViolation(client, input, error)
  }
}

type OpenAccess = () => Promise<AccessStore>

function connectTaskStore(client: ConnectedBusinessClient, openAccess?: OpenAccess): TaskStore {
  const ops = txOps(client)
  const worker = taskWorkerStoreOperations(client)
  const writeUsage = usageAdminWriter(client, openAccess)
  const writeBudget = budgetAccountWriter(client, openAccess)
  return {
    createCanvasDerive: async (input) => createOrGetTask(client, deriveWrite(input)),
    createOrGet: (input) => createOrGetTask(client, input),
    findTask: (scope, taskId) => ops.findTask(scope, taskId),
    findIntent: async (scope, operation, intentKey) => {
      const found = await ops.findIntent(scope, operation, intentKey)
      return found === null ? null : found.taskId
    },
    listTasks: async (scope) => {
      const rows = await client.businessTask.findMany({
        where: { ...taskScopeWhere(scope), operation: 'media.frame' },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      })
      return rows.map(toTask)
    },
    listOutbox: (taskId) => ops.listOutbox(taskId),
    listEvents: (scope, taskId, after) => ops.listEvents(scope, taskId, after),
    transaction: (fn) => client.$transaction(async (transaction) => fn(txOps(transaction))),
    listReservations: (taskId) => ops.listReservations(taskId),
    listScopedReservations: (taskId, scope) => listReservationsInScope(client, taskId, scope),
    ...taskCallBudgetMethods(client),
    settleTaskBudget: (taskId, input) => settleBudgetTransaction(client, taskId, input),
    setBudgetAccount: writeBudget,
    createPricingRule: (input) => createPricingRule(writeUsage, input),
    findPricingRule: (scope, taskKind, operation, model) =>
      findActivePricingRule(client, scope, taskKind, operation, model),
    reverseReservation: (input) => reverseReservation(writeUsage, input),
    budgetSummary: (filter) => budgetSummary(client, filter),
    ...jmBudgetMethods(client),
    ...worker,
    disconnect: async () => {
      await client.$disconnect().catch(() => undefined)
    },
  }
}

export async function connectTaskDatabase(assetsUrl: string, openAccess?: OpenAccess): Promise<TaskStore> {
  const client = await connectGeneratedClient('business', assetsUrl)
  return connectTaskStore(client, openAccess)
}
