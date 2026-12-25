import { businessDbNull, connectGeneratedClient } from '@optisensus/database'
import { budgetLockOperations } from './jm-store-budget.js'
import { compositionStoreOperations } from './jm-store-compositions.js'
import { draftStoreOperations } from './jm-store-drafts.js'
import { generationLockOperations } from './jm-store-generation.js'
import { libraryStoreOperations } from './jm-store-library.js'
import { outboxStoreOperations } from './jm-store-outbox.js'
import { recycleStoreOperations } from './jm-store-recycle.js'
import { referenceStoreOperations } from './jm-store-references.js'
import { roundStoreOperations } from './jm-store-rounds.js'
import { segmentStoreOperations } from './jm-store-segments.js'
import { taskStoreOperations } from './jm-store-task.js'
import { templateStoreOperations } from './jm-store-templates.js'
import { tourStoreOperations } from './jm-store-tour.js'
import { transcriptionStoreOperations } from './jm-store-transcription.js'
import type { JmStore } from './jm-store-types.js'

export type { JmStore } from './jm-store-types.js'

export async function connectJmStore(jmUrl: string): Promise<JmStore> {
  const jmClient = await connectGeneratedClient('business', jmUrl)
  const dbNull = await businessDbNull()
  return {
    ...libraryStoreOperations(jmClient),
    ...outboxStoreOperations(jmClient),
    ...taskStoreOperations(jmClient, dbNull),
    ...budgetLockOperations(jmClient),
    ...generationLockOperations(jmClient, dbNull),
    ...transcriptionStoreOperations(jmClient, dbNull),
    ...segmentStoreOperations(jmClient, dbNull),
    ...tourStoreOperations(jmClient),
    ...compositionStoreOperations(jmClient),
    ...recycleStoreOperations(jmClient),
    ...referenceStoreOperations(jmClient, dbNull),
    ...draftStoreOperations(jmClient),
    ...roundStoreOperations(jmClient, dbNull),
    ...templateStoreOperations(jmClient),
    async disconnect() {
      await jmClient.$disconnect().catch(() => undefined)
    },
  }
}
