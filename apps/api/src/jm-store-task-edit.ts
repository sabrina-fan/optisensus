import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'

// Retry database edits only. Provider calls and budget settlement must stay outside this closure.
// A manual edit can advance the task version even while the per-task generation lock is held.
export async function commitTaskEdit<T>(
  client: ConnectedBusinessClient,
  taskId: string,
  edit: (transaction: BusinessModels) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await client.$transaction(async (transaction) => {
        await transaction.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`jm_generation:${taskId}`})::bigint)::text)`
        return edit(transaction)
      })
    } catch (error) {
      if (!(error instanceof JmStoreConflictError) || error.reason !== 'task_conflict' || attempt >= 2) {
        throw error
      }
    }
  }
}
