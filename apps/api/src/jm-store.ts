import { businessDbNull, connectGeneratedClient } from '@optisensus/database'
import { budgetLockOperations } from './jm-store-budget.js'
import { libraryStoreOperations } from './jm-store-library.js'
import { recycleStoreOperations } from './jm-store-recycle.js'
import { segmentStoreOperations } from './jm-store-segments.js'
import { taskStoreOperations } from './jm-store-task.js'
import { transcriptionStoreOperations } from './jm-store-transcription.js'
import type { JmStore } from './jm-store-types.js'

export type { JmStore } from './jm-store-types.js'

export async function connectJmStore(jmUrl: string): Promise<JmStore> {
  const jmClient = await connectGeneratedClient('business', jmUrl)
  const dbNull = await businessDbNull()
  return {
    ...libraryStoreOperations(jmClient),
    ...taskStoreOperations(jmClient, dbNull),
    ...budgetLockOperations(jmClient),
    ...transcriptionStoreOperations(jmClient, dbNull),
    ...segmentStoreOperations(jmClient, dbNull),
    ...recycleStoreOperations(jmClient),
    async disconnect() {
      await jmClient.$disconnect().catch(() => undefined)
    },
  }
}
