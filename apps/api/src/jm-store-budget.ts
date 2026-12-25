import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskRecord } from './jm-store-records.js'
import type { JmProjectScope, JmTaskBudgetTx } from './jm-store-types.js'
import type { ConnectedBusinessClient } from '@optisensus/database'

type RawTx = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>
}

export function budgetLockOperations(client: ConnectedBusinessClient) {
  return {
    async withTaskBudgetLock<T>(
      taskId: string,
      scope: JmProjectScope,
      fn: (tx: JmTaskBudgetTx) => Promise<T>,
    ): Promise<T> {
      return client.$transaction(async (transaction) => {
        const raw = transaction as unknown as RawTx
        await raw.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`jm_budget:${taskId}`})::bigint)::text)`
        const tx: JmTaskBudgetTx = {
          async readTask() {
            const row = await transaction.jmTask.findFirst({
              where: { id: taskId, ...scope, deletedAt: null },
            })
            return row ? toJmTaskRecord(row) : null
          },
          async saveBudgetState(input) {
            const updated = await transaction.jmTask.updateMany({
              where: { id: taskId, ...scope, deletedAt: null },
              data: {
                budgetRequests: [...input.budgetRequests],
                spent: input.spent,
                ...(input.budget === undefined ? {} : { budget: input.budget }),
                version: { increment: 1 },
                updatedAt: input.now,
              },
            })
            if (updated.count !== 1) throw new JmStoreConflictError('task_not_found')
            const row = await transaction.jmTask.findFirst({
              where: { id: taskId, ...scope, deletedAt: null },
            })
            if (!row) throw new JmStoreConflictError('state_conflict')
            return toJmTaskRecord(row)
          },
        }
        return fn(tx)
      })
    },
  }
}
