import { connectGeneratedClient } from '@optisensus/database'
import { libraryStoreOperations } from './jm-store-library.js'
import { taskStoreOperations } from './jm-store-task.js'
import type { JmStore } from './jm-store-types.js'

export type { JmStore } from './jm-store-types.js'

export async function connectJmStore(jmUrl: string): Promise<JmStore> {
  const jmClient = await connectGeneratedClient('business', jmUrl)
  return {
    ...libraryStoreOperations(jmClient),
    ...taskStoreOperations(jmClient),
    async disconnect() {
      await jmClient.$disconnect().catch(() => undefined)
    },
  }
}
