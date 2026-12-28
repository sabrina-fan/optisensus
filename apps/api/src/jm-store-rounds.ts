import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskRoundRecord } from './jm-store-round-records.js'
import { toJmTaskRecord } from './jm-store-records.js'
import { jsonOrNull } from './jm-store-task-values.js'
import type { JmProjectScope } from './jm-store-types.js'
import type {
  JmCreateTaskRoundStoreInput,
  JmRestartTaskStoreInput,
  JmTaskRoundRecord,
} from './jm/round-types.js'

type Row = Record<string, unknown>
function scopeFields(scope: JmProjectScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function roundCreateData(input: JmCreateTaskRoundStoreInput, dbNull: object): Row {
  return {
    id: input.id,
    taskId: input.taskId,
    ...scopeFields(input.scope),
    roundNumber: input.roundNumber,
    roundKey: input.roundKey,
    name: input.name,
    status: input.status,
    archivedAt: input.archivedAt,
    budget: input.budget,
    feeCurrency: input.feeCurrency ?? null,
    spent: input.spent,
    authorized: input.authorized,
    output: jsonOrNull(input.output, dbNull),
    snapshot: input.snapshot,
    requestKey: input.requestKey,
    createdByUserId: input.createdByUserId,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

function hasBudgetLines(value: unknown): value is { budget_requests: readonly unknown[] } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'budget_requests' in value &&
    Array.isArray(value.budget_requests)
  )
}

// 只有旧账本缺少显式轮号时才查询历史。仅向对账逻辑返回原先归档的用量，不暴露完整任务快照。
export function archivedBudgetReader(client: Pick<BusinessModels, 'jmTaskRound'>) {
  return async (task: JmProjectScope & { id: string; roundNumber: number }): Promise<unknown[]> => {
    const rounds = await client.jmTaskRound.findMany({
      where: { taskId: task.id, ...scopeFields(task), roundNumber: { lt: task.roundNumber } },
      select: { snapshot: true },
    })
    return rounds.flatMap<unknown>(({ snapshot }) =>
      hasBudgetLines(snapshot) ? snapshot.budget_requests : [],
    )
  }
}

async function roundsOf(
  client: Pick<BusinessModels, 'jmTaskRound'>,
  taskId: string,
  scope: JmProjectScope,
): Promise<JmTaskRoundRecord[]> {
  const rows = await client.jmTaskRound.findMany({
    where: { taskId, ...scopeFields(scope) },
    orderBy: [{ roundNumber: 'asc' }, { id: 'asc' }],
  })
  return rows.map((row) => toJmTaskRoundRecord(row as Row))
}

async function findRoundByRequestKey(
  client: Pick<BusinessModels, 'jmTaskRound'>,
  taskId: string,
  requestKey: string,
  scope: JmProjectScope,
): Promise<JmTaskRoundRecord | null> {
  const row = await client.jmTaskRound.findFirst({
    where: { taskId, requestKey, ...scopeFields(scope) },
  })
  return row ? toJmTaskRoundRecord(row as Row) : null
}

async function findRoundByKey(
  client: Pick<BusinessModels, 'jmTaskRound'>,
  taskId: string,
  roundKey: string,
  scope: JmProjectScope,
): Promise<JmTaskRoundRecord | null> {
  const row = await client.jmTaskRound.findFirst({
    where: { taskId, roundKey, ...scopeFields(scope) },
    orderBy: [{ roundNumber: 'desc' }, { id: 'desc' }],
  })
  return row ? toJmTaskRoundRecord(row as Row) : null
}

async function requireTaskRow(
  transaction: Pick<BusinessModels, 'jmTask'>,
  taskId: string,
  scope: JmProjectScope,
): Promise<Row> {
  const row = await transaction.jmTask.findFirst({
    where: { id: taskId, ...scopeFields(scope), deletedAt: null },
  })
  if (!row) throw new JmStoreConflictError('task_not_found')
  return row as Row
}

async function replayOutcome(transaction: BusinessModels, input: JmRestartTaskStoreInput) {
  const taskRow = await requireTaskRow(transaction, input.taskId, input.scope)
  return {
    unchanged: true,
    task: toJmTaskRecord(taskRow),
    rounds: await roundsOf(transaction, input.taskId, input.scope),
  }
}

function restartUpdateData(input: JmRestartTaskStoreInput, dbNull: object): Row {
  const update = input.update
  return {
    name: update.name,
    script: update.script,
    scene: update.scene,
    speed: update.speed,
    budget: update.budget,
    feeCurrency: update.feeCurrency ?? null,
    spent: 0,
    segments: [...update.segments],
    durationSource: update.durationSource,
    expectedSeconds: update.expectedSeconds,
    timing: jsonOrNull(update.timing, dbNull),
    shootingMode: update.shootingMode,
    wardrobe: update.wardrobe,
    tourSettings: jsonOrNull(update.tourSettings, dbNull),
    tailFrameState: dbNull,
    generationState: dbNull,
    promptHistory: [...update.promptHistory],
    budgetRequests: [],
    roundNumber: input.round.roundNumber + 1,
    roundKey: input.requestKey,
    version: { increment: 1 },
    updatedAt: input.now,
  }
}

async function restartTransaction(
  transaction: BusinessModels,
  input: JmRestartTaskStoreInput,
  dbNull: object,
) {
  const existing = await findRoundByRequestKey(transaction, input.taskId, input.requestKey, input.scope)
  if (existing) return replayOutcome(transaction, input)
  const taskRow = await requireTaskRow(transaction, input.taskId, input.scope)
  if (input.expectedVersion !== null && Number(taskRow.version) !== input.expectedVersion) {
    throw new JmStoreConflictError('task_conflict')
  }
  await transaction.jmTaskRound.create({ data: roundCreateData(input.round, dbNull) })
  await transaction.jmSegmentVersion.updateMany({
    where: { taskId: input.taskId, ...scopeFields(input.scope), isActive: true },
    data: { isActive: false, updatedAt: input.now },
  })
  const updated = await transaction.jmTask.updateMany({
    where: {
      id: input.taskId,
      ...scopeFields(input.scope),
      deletedAt: null,
      ...(input.expectedVersion === null ? {} : { version: input.expectedVersion }),
    },
    data: restartUpdateData(input, dbNull) as never,
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
  const latest = await requireTaskRow(transaction, input.taskId, input.scope)
  return {
    unchanged: false,
    task: toJmTaskRecord(latest),
    rounds: await roundsOf(transaction, input.taskId, input.scope),
  }
}

export function roundStoreOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    roundsForTask(taskId: string, scope: JmProjectScope) {
      return roundsOf(client, taskId, scope)
    },
    roundByRequestKey(taskId: string, requestKey: string, scope: JmProjectScope) {
      return findRoundByRequestKey(client, taskId, requestKey, scope)
    },
    roundByKey(taskId: string, roundKey: string, scope: JmProjectScope) {
      return findRoundByKey(client, taskId, roundKey, scope)
    },
    async restartTask(input: JmRestartTaskStoreInput) {
      return client.$transaction((transaction) => restartTransaction(transaction, input, dbNull))
    },
  }
}
