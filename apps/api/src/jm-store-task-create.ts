import { JmStoreConflictError } from './jm/errors.js'
import { optionalText, toJmTaskRecord } from './jm-store-records.js'
import { taskTimingData, type Row } from './jm-store-task-values.js'
import type { JmCreatedTask, JmCreateTaskStoreInput, JmCreationProof } from './jm-store-types.js'

export function createTaskData(
  input: JmCreateTaskStoreInput,
  dbNull: object,
  defaultLibraryId: string | null = null,
) {
  return {
    id: input.id,
    createRequestDigest: input.createRequestDigest ?? null,
    createDefaultLibraryId: defaultLibraryId,
    ...input.scope,
    name: input.name,
    kind: input.kind,
    script: input.script,
    scene: input.scene,
    speed: input.speed,
    budget: input.budget,
    ...(input.feeCurrency && { feeCurrency: input.feeCurrency }),
    spent: input.spent,
    segments: [...input.segments],
    ...taskTimingData(input, dbNull),
    libraryId: null,
    libraryName: null,
    materialRevision: null,
    modelProfileKey: input.modelProfileKey,
    modelConfigVersion: input.modelConfigVersion,
    modelParameters: input.modelParameters,
    createdByUserId: input.createdByUserId,
    version: 1,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

export function toJmCreatedTask(row: Row): JmCreatedTask {
  const task = toJmTaskRecord(row)
  return { ...task, createDefaultLibraryId: optionalText(row, 'createDefaultLibraryId') }
}

export function replayTask(task: Row | null, deletion: Row | null, proof: JmCreationProof) {
  if (deletion && deletion.state !== 'restored') throw new JmStoreConflictError('task_conflict')
  if (!task && !deletion) return null
  if (
    !task ||
    task.deletedAt !== null ||
    task.createdByUserId !== proof.createdByUserId ||
    task.createRequestDigest !== proof.createRequestDigest
  )
    throw new JmStoreConflictError('task_conflict')
  return toJmCreatedTask(task)
}
