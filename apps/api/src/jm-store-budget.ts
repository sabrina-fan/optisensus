import { archivedBudgetReader } from './jm-store-rounds.js'
import { hydrateTasks } from './jm-budget-hydrate.ts'
import { JmStoreConflictError } from './jm/errors.ts'
import { toJmTaskRecord } from './jm-store-records.ts'
import type { JmProjectScope, JmTaskBudgetTx } from './jm-store-types.ts'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'

export function budgetLockOperations(client: ConnectedBusinessClient, budgetClient: BusinessModels) {
  return {
    async withTaskBudgetLock<T>(
      taskId: string,
      scope: JmProjectScope,
      fn: (tx: JmTaskBudgetTx) => Promise<T>,
    ): Promise<T> {
      return client.$transaction(async (transaction) => {
        await transaction.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`jm_budget:${taskId}`})::bigint)::text)`
        const readTask = async () => {
          const row = await transaction.jmTask.findFirst({
            where: { id: taskId, ...scope, deletedAt: null },
          })
          if (!row) return null
          const task = toJmTaskRecord(row)
          await hydrateTasks(budgetClient, [task], archivedBudgetReader(transaction))
          return task
        }
        const tx: JmTaskBudgetTx = {
          readTask,
          async updateTaskBudget(input) {
            const updated = await transaction.jmTask.updateMany({
              where: { id: taskId, ...scope, deletedAt: null },
              data: {
                budget: input.budget,
                ...(input.feeCurrency && { feeCurrency: input.feeCurrency }),
                ...(input.creditBudget === undefined ? {} : { creditBudget: input.creditBudget }),
                version: { increment: 1 },
                updatedAt: input.now,
              },
            })
            if (updated.count !== 1) throw new JmStoreConflictError('task_not_found')
            const task = await readTask()
            if (!task) throw new JmStoreConflictError('state_conflict')
            return task
          },
        }
        return fn(tx)
      })
    },
    async bumpTaskVersion(taskId: string, scope: JmProjectScope, now: Date): Promise<boolean> {
      const updated = await client.jmTask.updateMany({
        where: { id: taskId, ...scope, deletedAt: null },
        data: { version: { increment: 1 }, updatedAt: now },
      })
      return updated.count === 1
    },
  }
}
