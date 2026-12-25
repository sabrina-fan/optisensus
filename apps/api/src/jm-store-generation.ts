import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { storedGenerationState } from './jm/generation-types.js'
import type { JmGenerationState } from './jm/generation-types.js'
import { storedSegments } from './jm/segments.js'
import { toJmTaskRecord } from './jm-store-records.js'
import {
  deactivateSegmentVersions,
  nextSegmentVersionNumber,
  segmentsForSegment,
} from './jm-store-segment-guards.js'
import { scopeFields, toJmSegmentVersionRecord, type Row } from './jm-store-segment-records.js'
import { jsonOrNull, requiredRow } from './jm-store-task-values.js'
import { insertReleaseOutbox } from './jm-store-outbox.js'
import { mirrorUploadedSegment } from './jm/segment-state.js'
import type { JmProjectScope } from './jm-store-types.js'
import type { JmTaskGenerationTx } from './jm-store-generation-types.js'
import type { JmSegmentVersionRecord } from './jm/segment-types.js'
import type { JmTaskRecord } from './jm/types.js'

type RawTx = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>
}

type ActivationInput = Parameters<JmTaskGenerationTx['activateGeneratedSegment']>[0]

async function saveGeneration(
  transaction: BusinessModels,
  taskId: string,
  scope: JmProjectScope,
  state: JmGenerationState,
  now: Date,
): Promise<JmTaskRecord> {
  const updated = await transaction.jmTask.updateMany({
    where: { id: taskId, ...scopeFields(scope), deletedAt: null },
    data: {
      generationState: state,
      version: { increment: 1 },
      updatedAt: now,
    },
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_not_found')
  const row = await transaction.jmTask.findFirst({
    where: { id: taskId, ...scopeFields(scope), deletedAt: null },
  })
  return toJmTaskRecord(requiredRow(row as Row | null))
}

async function readActivationTask(
  transaction: BusinessModels,
  input: ActivationInput,
): Promise<{ segments: unknown }> {
  const task = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
  })
  if (!task) throw new JmStoreConflictError('task_not_found')
  const segments = await segmentsForSegment(transaction, input.taskId, input.scope, input.segmentIndex)
  if (input.segmentIndex >= segments.length) throw new JmStoreConflictError('segment_not_found')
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
  return { segments: task.segments }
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
  dbNull: object,
): Promise<{ task: JmTaskRecord; version: JmSegmentVersionRecord }> {
  const { segments } = await readActivationTask(transaction, input)
  const versionNumber = await nextSegmentVersionNumber(transaction, {
    taskId: input.taskId,
    scope: input.scope,
    segmentIndex: input.segmentIndex,
  })
  const version = await createActivationVersion(transaction, input, versionNumber)
  const nextSegments = mirrorUploadedSegment(storedSegments(segments), input.segmentIndex, version)
  const updated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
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
  if (updated.count !== 1) throw new JmStoreConflictError('task_not_found')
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

export function generationLockOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async withTaskGenerationLock<T>(
      taskId: string,
      scope: JmProjectScope,
      fn: (tx: JmTaskGenerationTx) => Promise<T>,
    ): Promise<T> {
      return client.$transaction(async (transaction) => {
        const raw = transaction as unknown as RawTx
        await raw.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`jm_generation:${taskId}`})::bigint)::text)`
        const tx: JmTaskGenerationTx = {
          async readTask() {
            const row = await transaction.jmTask.findFirst({
              where: { id: taskId, ...scopeFields(scope), deletedAt: null },
            })
            if (!row) return null
            const record = toJmTaskRecord(row as Row)
            storedGenerationState(record.generationState)
            return record
          },
          async saveGenerationState(state, now) {
            return saveGeneration(transaction, taskId, scope, state, now)
          },
          async activateGeneratedSegment(input) {
            if (input.taskId !== taskId) throw new JmStoreConflictError('generation_conflict')
            return activateSegment(transaction, input, dbNull)
          },
        }
        return fn(tx)
      })
    },
  }
}
