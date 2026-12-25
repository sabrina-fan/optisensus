import type { JmProjectScope } from './jm-store-scope.js'
import type {
  JmAbortTaskPurgeInput,
  JmClaimTaskPurgeInput,
  JmDeleteTaskStoreInput,
  JmFinishTaskPurgeInput,
  JmRestoreTaskStoreInput,
  JmTaskPurgeClaim,
  JmTaskPurgeHolds,
} from './jm-store-recycle-types.js'
import type { JmTaskDeletionRecord } from './jm/recycle-types.js'
import type { JmTaskMediaRecord, JmTaskRecord } from './jm/types.js'

export type JmRecycleStore = {
  listTaskTrash(scope: JmProjectScope): Promise<JmTaskDeletionRecord[]>
  taskDeletionFor(taskId: string, scope: JmProjectScope): Promise<JmTaskDeletionRecord | null>
  deleteTask(input: JmDeleteTaskStoreInput): Promise<JmTaskDeletionRecord>
  restoreTask(input: JmRestoreTaskStoreInput): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }>
  claimTaskPurge(input: JmClaimTaskPurgeInput): Promise<JmTaskPurgeClaim>
  taskPurgeHolds(taskId: string, scope: JmProjectScope): Promise<JmTaskPurgeHolds>
  finishTaskPurge(input: JmFinishTaskPurgeInput): Promise<JmTaskDeletionRecord>
  abortTaskPurge(input: JmAbortTaskPurgeInput): Promise<JmTaskDeletionRecord>
}
