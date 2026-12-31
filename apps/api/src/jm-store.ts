import { businessDbNull, connectGeneratedClient } from '@optisensus/database'
import type { BusinessModels } from '@optisensus/database'
import { hydrateTasks } from './jm-budget-hydrate.js'
import type { JmTaskRecord } from './jm/types.js'
import { budgetLockOperations } from './jm-store-budget.js'
import { compositionStoreOperations } from './jm-store-compositions.js'
import { draftStoreOperations } from './jm-store-drafts.js'
import { generationStoreOperations } from './jm-store-generation.js'
import { libraryStoreOperations } from './jm-store-library.js'
import { outboxStoreOperations } from './jm-store-outbox.js'
import { recycleStoreOperations } from './jm-store-recycle.js'
import { referenceStoreOperations } from './jm-store-references.js'
import { archivedBudgetReader, roundStoreOperations } from './jm-store-rounds.js'
import { segmentStoreOperations } from './jm-store-segments.js'
import { taskStoreOperations } from './jm-store-task.js'
import { templateStoreOperations } from './jm-store-templates.js'
import { tourStoreOperations } from './jm-store-tour.js'
import { transcriptionStoreOperations } from './jm-store-transcription.js'
import type { JmStore } from './jm-store-types.js'

export type { JmStore } from './jm-store-types.js'

export async function connectJmStore(jmUrl: string, budgetUrl: string = jmUrl): Promise<JmStore> {
  const jmClient = await connectGeneratedClient('business', jmUrl)
  const budgetClient = await connectGeneratedClient('business', budgetUrl)
  const dbNull = await businessDbNull()
  const operations: JmStore = {
    ...libraryStoreOperations(jmClient, dbNull),
    ...outboxStoreOperations(jmClient),
    ...taskStoreOperations(jmClient, dbNull),
    ...budgetLockOperations(jmClient, budgetClient),
    ...generationStoreOperations(jmClient, dbNull, budgetClient),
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
      await Promise.allSettled([jmClient.$disconnect(), budgetClient.$disconnect()])
    },
  }
  return { ...operations, ...withTaskBudgets(operations, budgetClient, jmClient) }
}

type TaskResult = JmTaskRecord | JmTaskRecord[] | { task: JmTaskRecord } | null
type TaskMethods = {
  [K in keyof JmStore]: Awaited<ReturnType<JmStore[K]>> extends TaskResult ? K : never
}[keyof JmStore]

function tasksOf(result: TaskResult): JmTaskRecord[] {
  if (result === null) return []
  if (Array.isArray(result)) return result
  return ['task' in result ? result.task : result]
}

// 只在明确返回任务的存储接口投影账本。草稿、模型参数和其他用户 JSON 原样返回。
function withTaskBudgets(
  store: JmStore,
  client: BusinessModels,
  jmClient: BusinessModels,
): Pick<JmStore, TaskMethods> {
  function project<A extends unknown[], R extends TaskResult>(op: (...args: A) => Promise<R>) {
    return async (...args: A): Promise<R> => {
      const result = await op(...args)
      await hydrateTasks(client, tasksOf(result), archivedBudgetReader(jmClient))
      return result
    }
  }
  return {
    createTask: project(store.createTask.bind(store)),
    taskById: project(store.taskById.bind(store)),
    tasksFor: project(store.tasksFor.bind(store)),
    tasksWithGenerationState: project(store.tasksWithGenerationState.bind(store)),
    updateTask: project(store.updateTask.bind(store)),
    updateTailFrameState: project(store.updateTailFrameState.bind(store)),
    applyPaceCalibration: project(store.applyPaceCalibration.bind(store)),
    applyLibraryToTask: project(store.applyLibraryToTask.bind(store)),
    completeTranscription: project(store.completeTranscription.bind(store)),
    completeSegmentUpload: project(store.completeSegmentUpload.bind(store)),
    completeSegmentReview: project(store.completeSegmentReview.bind(store)),
    confirmSegment: project(store.confirmSegment.bind(store)),
    restoreSegmentVersion: project(store.restoreSegmentVersion.bind(store)),
    taskByIdInWorkspace: project(store.taskByIdInWorkspace.bind(store)),
    applyReferenceBinding: project(store.applyReferenceBinding.bind(store)),
    removeReference: project(store.removeReference.bind(store)),
    applyWardrobeExtraction: project(store.applyWardrobeExtraction.bind(store)),
    createAppearanceCopy: project(store.createAppearanceCopy.bind(store)),
    restoreTask: project(store.restoreTask.bind(store)),
    restartTask: project(store.restartTask.bind(store)),
    saveTaskAsTemplate: project(store.saveTaskAsTemplate.bind(store)),
  }
}
