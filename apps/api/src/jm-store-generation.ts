import { archivedBudgetReader } from './jm-store-rounds.js'
import { hydrateTasks } from './jm-budget-hydrate.js'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { ACTIVE_GENERATION_STATUSES, storedGenerationState } from './jm/generation-types.js'
import type { JmGenerationState } from './jm/generation-types.js'
import { commitTaskEdit } from './jm-store-task-edit.js'
import { toJmTaskRecord } from './jm-store-records.js'
import { deactivateSegmentVersions, nextSegmentVersionNumber } from './jm-store-segment-guards.js'
import { scopeFields, toJmSegmentVersionRecord, type Row } from './jm-store-segment-records.js'
import { jsonOrNull, requiredRow } from './jm-store-task-values.js'
import { insertReleaseOutbox } from './jm-store-outbox.js'
import { mirrorUploadedSegment } from './jm/segment-state.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmTaskGenerationTx } from './jm-store-generation-types.js'
import type { JmSegmentVersionRecord } from './jm/segment-types.js'
import type { JmTaskRecord } from './jm/types.js'

type ActivationInput = Parameters<JmTaskGenerationTx['activateGeneratedSegment']>[0]

async function saveGeneration(
  transaction: BusinessModels,
  task: JmTaskRecord,
  scope: JmProjectScope,
  state: JmGenerationState,
  now: Date,
): Promise<JmTaskRecord> {
  const updated = await transaction.jmTask.updateMany({
    where: { id: task.id, ...scopeFields(scope), deletedAt: null, version: task.version },
    data: {
      generationState: state,
      version: { increment: 1 },
      updatedAt: now,
    },
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
  const row = await transaction.jmTask.findFirst({
    where: { id: task.id, ...scopeFields(scope), deletedAt: null },
  })
  return toJmTaskRecord(requiredRow(row as Row | null))
}

async function assertActivationVersion(
  transaction: BusinessModels,
  input: ActivationInput,
  task: JmTaskRecord,
): Promise<void> {
  if (!task.segments[input.segmentIndex]) throw new JmStoreConflictError('segment_not_found')
  const active = await transaction.jmSegmentVersion.findFirst({
    where: {
      taskId: input.taskId,
      segmentIndex: input.segmentIndex,
      isActive: true,
      ...scopeFields(input.scope),
    },
  })
  const conflict =
    input.baseVersionId === null ? active !== null : !active || String(active.id) !== input.baseVersionId
  if (conflict) throw new JmStoreConflictError('generation_version_conflict')
}

async function createActivationVersion(
  transaction: BusinessModels,
  input: ActivationInput,
  versionNumber: number,
): Promise<JmSegmentVersionRecord> {
  await deactivateSegmentVersions(transaction, input.taskId, input.segmentIndex, input.scope, input.now)
  const created = await transaction.jmSegmentVersion.create({
    data: {
      id: input.versionId,
      taskId: input.taskId,
      ...scopeFields(input.scope),
      segmentIndex: input.segmentIndex,
      versionNumber,
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: BigInt(input.byteSize),
      sha256: input.sha256,
      platformVersionId: input.platformVersionId,
      holderId: input.holderId,
      uploadId: `generation:${input.attemptId}`,
      isActive: true,
      createdByUserId: input.createdByUserId,
      createdAt: input.now,
      updatedAt: input.now,
    },
  })
  return toJmSegmentVersionRecord(created as Row)
}

function activationStateOf(input: ActivationInput, versionNumber: number): JmGenerationState {
  return input.generationStateForVersion
    ? input.generationStateForVersion(versionNumber)
    : input.generationState
}

async function releaseActivationOutbox(transaction: BusinessModels, input: ActivationInput): Promise<void> {
  for (const release of input.releaseOutbox ?? []) {
    await insertReleaseOutbox(transaction, {
      id: release.id,
      scope: input.scope,
      platformVersionId: release.platformVersionId,
      holderId: release.holderId,
      now: input.now,
    })
  }
}

async function activateSegment(
  transaction: BusinessModels,
  input: ActivationInput,
  task: JmTaskRecord,
  dbNull: object,
): Promise<{ task: JmTaskRecord; version: JmSegmentVersionRecord }> {
  await assertActivationVersion(transaction, input, task)
  const versionNumber = await nextSegmentVersionNumber(transaction, {
    taskId: input.taskId,
    scope: input.scope,
    segmentIndex: input.segmentIndex,
  })
  const version = await createActivationVersion(transaction, input, versionNumber)
  const nextSegments = mirrorUploadedSegment(task.segments, input.segmentIndex, version)
  // Frozen segments retain the old take's prompt until its replacement becomes active.
  const segment = nextSegments[input.segmentIndex]!
  if (
    input.baseVersionId !== null &&
    (!segment.prompt_override || segment.prompt_override === input.prompt)
  ) {
    segment.prompt = input.prompt
  }
  const updated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null, version: task.version },
    data: {
      segments: nextSegments,
      generationState: activationStateOf(input, versionNumber),
      ...(input.tailFrameState === undefined
        ? {}
        : { tailFrameState: jsonOrNull(input.tailFrameState, dbNull) }),
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
  await releaseActivationOutbox(transaction, input)
  const [latestTask, latestVersion] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: input.taskId, deletedAt: null } }),
    transaction.jmSegmentVersion.findUnique({ where: { id: input.versionId } }),
  ])
  return {
    task: toJmTaskRecord(requiredRow(latestTask as Row | null)),
    version: toJmSegmentVersionRecord(requiredRow(latestVersion as Row | null)),
  }
}

export function generationStoreOperations(
  client: ConnectedBusinessClient,
  dbNull: object,
  budgetClient: BusinessModels,
) {
  return {
    async tasksWithGenerationState(): Promise<JmTaskRecord[]> {
      const rows = await client.jmTask.findMany({
        // PostgreSQL 的 JSON 包含匹配仅返回在途记录或有未处理账务的终态记录。
        where: {
          deletedAt: null,
          OR: [...ACTIVE_GENERATION_STATUSES.map((status) => ({ status })), { budgetIntent: {} }].map(
            (record) => ({ generationState: { path: ['records'], array_contains: [record] } }),
          ),
        },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toJmTaskRecord)
    },
    async withTaskGenerationLock<T>(
      taskId: string,
      scope: JmProjectScope,
      fn: (tx: JmTaskGenerationTx) => Promise<T>,
    ): Promise<T> {
      return commitTaskEdit(client, taskId, async (transaction) => {
        const row = await transaction.jmTask.findFirst({
          where: { id: taskId, ...scopeFields(scope), deletedAt: null },
        })
        const task = row ? toJmTaskRecord(row as Row) : null
        if (task) {
          storedGenerationState(task.generationState)
          await hydrateTasks(budgetClient, [task], archivedBudgetReader(transaction))
        }
        const tx: JmTaskGenerationTx = {
          async enqueuePortraitRelease(release, now) {
            await insertReleaseOutbox(transaction, { ...release, scope, now })
          },
          async readTask() {
            return task
          },
          async saveGenerationState(state, now) {
            if (!task) throw new JmStoreConflictError('task_not_found')
            const saved = await saveGeneration(transaction, task, scope, state, now)
            await hydrateTasks(budgetClient, [saved], archivedBudgetReader(transaction))
            return saved
          },
          async activateGeneratedSegment(input) {
            if (!task) throw new JmStoreConflictError('task_not_found')
            if (input.taskId !== taskId) throw new JmStoreConflictError('generation_conflict')
            const activated = await activateSegment(transaction, input, task, dbNull)
            await hydrateTasks(budgetClient, [activated.task], archivedBudgetReader(transaction))
            return activated
          },
        }
        return fn(tx)
      })
    },
  }
}
