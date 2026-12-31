import { randomUUID } from 'node:crypto'
import type { BusinessModels, BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { keepMediaLease, lateCompensationId, mediaLease, mediaLeaseExpiry } from './jm/task-media-lease.js'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmPaceMeasurementRecord, toJmTaskMediaRecord, toJmTaskRecord } from './jm-store-records.js'
import { lockRecycleTask } from './jm-store-recycle-shared.js'
import { creationDefaultLibrary } from './jm-store-library.js'
import { createTaskData, replayTask, toJmCreatedTask } from './jm-store-task-create.js'
import { createTourInitialRows, createTourUpdateRows } from './jm-store-tour.js'
import { insertReleaseOutbox, lockTaskMedia } from './jm-store-outbox.js'
import { jsonOrNull, requiredRow, taskUpdateData, type Row } from './jm-store-task-values.js'
import type {
  JmApplyLibraryMediaInput,
  JmApplyLibraryTaskInput,
  JmCreatePaceMeasurementStoreInput,
  JmCreateTaskStoreInput,
  JmCreatedTask,
  JmCreationProof,
  JmProjectScope,
  JmUpdateTaskStoreInput,
} from './jm-store-types.js'
import {
  taskMediaHolderId,
  type JmPaceMeasurementRecord,
  type JmTaskMediaRecord,
  type JmTaskRecord,
} from './jm/types.js'

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

async function applyMediaRows(
  transaction: BusinessModels,
  input: JmApplyLibraryTaskInput,
  existingRows: readonly Row[],
  media: JmApplyLibraryMediaInput,
): Promise<void> {
  const existing = existingRows.find((row) => row.role === media.role) ?? null
  const data = {
    sourceLibraryId: input.libraryId,
    sourceLibraryName: input.libraryName,
    sourceLibraryRevision: input.libraryRevision,
    platformVersionId: media.platformVersionId,
    holderId: taskMediaHolderId(input.taskId, media.role),
    fileName: media.fileName,
    contentType: media.contentType,
    byteSize: BigInt(media.byteSize),
    sha256: media.sha256,
    updatedAt: input.now,
  }
  if (!existing) {
    await transaction.jmTaskMedia.create({
      data: {
        id: `jmtm_${randomUUID()}`,
        taskId: input.taskId,
        ...input.scope,
        role: media.role,
        ...data,
        createdAt: input.now,
      },
    })
    return
  }
  const updated = await transaction.jmTaskMedia.updateMany({
    where: { id: String(existing.id) },
    data,
  })
  if (updated.count !== 1) throw new JmStoreConflictError('state_conflict')
  if (
    typeof existing.platformVersionId === 'string' &&
    existing.platformVersionId !== media.platformVersionId
  ) {
    await insertReleaseOutbox(transaction, {
      id: media.releaseOutboxId,
      scope: input.scope,
      platformVersionId: existing.platformVersionId,
      holderId:
        typeof existing.holderId === 'string'
          ? existing.holderId
          : taskMediaHolderId(input.taskId, media.role),
      now: input.now,
    })
  }
}

async function requireApplyVersion(tx: BusinessModels, input: JmApplyLibraryTaskInput) {
  const task = await tx.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope, deletedAt: null },
    select: { version: true, libraryId: true },
  })
  if (!task) throw new JmStoreConflictError('task_not_found')
  if (Number(task.version) !== input.expectedTaskVersion) throw new JmStoreConflictError('task_conflict')
  return task.libraryId
}

// 预留即失败补偿。短事务只决定谁可操作这个版本，发起平台请求前已经提交。
async function stageApplyHolds(client: ConnectedBusinessClient, input: JmApplyLibraryTaskInput) {
  return client.$transaction(async (tx) => {
    await lockTaskMedia(tx, input.taskId)
    await requireApplyVersion(tx, input)
    const current = await tx.jmTaskMedia.findMany({ where: { taskId: input.taskId, ...input.scope } })
    const changes = input.media.filter(
      (m) => !current.some((row) => row.role === m.role && row.platformVersionId === m.platformVersionId),
    )
    const lease = mediaLease()
    for (const media of changes) {
      const holderId = taskMediaHolderId(input.taskId, media.role)
      const key = { holderId, platformVersionId: media.platformVersionId }
      const busy = await tx.jmHoldOutbox.findFirst({
        where: { ...key, status: 'pending', leaseOwner: { not: null } },
      })
      if (busy) throw new JmStoreConflictError('task_conflict')
      await insertReleaseOutbox(tx, {
        id: media.compensationOutboxId,
        scope: input.scope,
        ...key,
        now: input.now,
        lease,
      })
    }
    const ids = changes.map((m) => m.compensationOutboxId)
    const fence = { leaseOwner: lease.leaseOwner, leaseToken: lease.leaseToken, status: 'pending' }
    return { changes, ids, fence, attempted: new Set<string>() }
  })
}

type ApplyHolds = Awaited<ReturnType<typeof stageApplyHolds>>

function liveHolds(holds: ApplyHolds) {
  return { ...holds.fence, id: { in: holds.ids }, leaseExpiresAt: { gt: new Date() } }
}

async function acquireApplyHolds(
  client: ConnectedBusinessClient,
  input: JmApplyLibraryTaskInput,
  holds: ApplyHolds,
) {
  if (!holds.ids.length) return
  const renew = async (leaseExpiresAt: Date) => {
    const updated = await client.jmHoldOutbox.updateMany({
      where: liveHolds(holds),
      data: { leaseExpiresAt },
    })
    return updated.count === holds.ids.length
  }
  const stop = keepMediaLease(renew)
  try {
    for (const media of holds.changes) {
      if (!(await renew(mediaLeaseExpiry()))) throw new JmStoreConflictError('task_conflict')
      holds.attempted.add(media.compensationOutboxId)
      await input.acquireHold(media.platformVersionId, taskMediaHolderId(input.taskId, media.role))
    }
  } finally {
    stop()
  }
}

async function rollbackApplyHolds(
  client: ConnectedBusinessClient,
  input: JmApplyLibraryTaskInput,
  holds: ApplyHolds,
) {
  await client.$transaction(async (tx) => {
    await lockTaskMedia(tx, input.taskId)
    for (const media of holds.changes) {
      const id = media.compensationOutboxId
      const where = { ...holds.fence, id }
      if (!holds.attempted.has(id)) {
        await tx.jmHoldOutbox.deleteMany({ where })
        continue
      }
      const changed = await tx.jmHoldOutbox.updateMany({
        where,
        data: { leaseOwner: null, leaseToken: null, leaseExpiresAt: null },
      })
      // 租约被接管后，旧补偿可能早于迟到的获取完成。另记补偿，不覆盖接管者。
      if (!changed.count) {
        await insertReleaseOutbox(tx, {
          id: lateCompensationId(id),
          scope: input.scope,
          now: new Date(),
          platformVersionId: media.platformVersionId,
          holderId: taskMediaHolderId(input.taskId, media.role),
        })
      }
    }
  })
}

async function applyLibraryTransaction(
  transaction: BusinessModels,
  input: JmApplyLibraryTaskInput,
  holds: ApplyHolds,
  dbNull: object,
): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }> {
  const previousLibraryId = await requireApplyVersion(transaction, input)
  const libraryRow = await transaction.jmLibrary.findUnique({ where: { id: input.libraryId } })
  if (
    !libraryRow ||
    libraryRow.workspaceId !== input.scope.workspaceId ||
    libraryRow.ownerNamespace !== input.scope.ownerNamespace ||
    libraryRow.workbench !== input.scope.workbench
  ) {
    throw new JmStoreConflictError('library_not_found')
  }
  if (libraryRow.status !== 'active') throw new JmStoreConflictError('library_deleted')
  if (libraryRow.assetRevision !== input.libraryRevision) throw new JmStoreConflictError('state_conflict')
  const updated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...input.scope, deletedAt: null, version: input.expectedTaskVersion },
    data: {
      libraryId: input.libraryId,
      libraryName: input.libraryName,
      materialRevision: input.materialRevision,
      createDefaultLibraryId: null,
      ...(previousLibraryId !== input.libraryId || holds.changes.some((media) => media.role === 'voice')
        ? { paceProfile: libraryRow.paceProfile ?? dbNull, paceAnalysis: dbNull }
        : {}),
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
  const existingRows = await transaction.jmTaskMedia.findMany({
    where: { taskId: input.taskId, ...input.scope },
  })
  const consumed = await transaction.jmHoldOutbox.deleteMany({ where: liveHolds(holds) })
  if (consumed.count !== holds.ids.length) throw new JmStoreConflictError('task_conflict')
  for (const media of input.media) {
    await applyMediaRows(transaction, input, existingRows, media)
  }
  const [latestTask, latestMedia] = await Promise.all([
    transaction.jmTask.findFirst({
      where: { id: input.taskId, ...input.scope, deletedAt: null },
    }),
    transaction.jmTaskMedia.findMany({
      where: { taskId: input.taskId, ...input.scope },
      orderBy: [{ role: 'asc' }, { id: 'asc' }],
    }),
  ])
  return {
    task: toJmTaskRecord(requiredRow(latestTask)),
    media: latestMedia.map(toJmTaskMediaRecord),
  }
}

// 与删除、恢复及永久清理共用事务锁。即使主行已清除，原意图也不能再次建单。
async function readCreation(
  tx: BusinessTransaction,
  taskId: string,
  scope: JmProjectScope,
  proof: JmCreationProof,
): Promise<JmCreatedTask | null> {
  await lockRecycleTask(tx, taskId)
  const deletion = await tx.jmTaskDeletion.findFirst({ where: { taskId, ...scope }, select: { state: true } })
  const task = await tx.jmTask.findFirst({ where: { id: taskId, ...scope } })
  return replayTask(task, deletion, proof)
}

async function createTaskTransaction(
  transaction: BusinessTransaction,
  input: JmCreateTaskStoreInput,
  dbNull: object,
): Promise<JmCreatedTask> {
  if (input.createRequestDigest !== undefined) {
    const existing = await readCreation(transaction, input.id, input.scope, {
      createdByUserId: input.createdByUserId,
      createRequestDigest: input.createRequestDigest,
    })
    if (existing) return { ...existing, replayed: true }
  }
  const defaultLibraryId =
    input.createRequestDigest === undefined ? null : await creationDefaultLibrary(transaction, input.scope)
  const created = await transaction.jmTask.create({ data: createTaskData(input, dbNull, defaultLibraryId) })
  if (input.tour) {
    await createTourInitialRows({
      transaction,
      taskId: input.id,
      scope: input.scope,
      tour: input.tour,
      now: input.now,
      dbNull,
    })
  }
  return toJmCreatedTask(created)
}

async function updateTaskTransaction(
  transaction: BusinessModels,
  input: JmUpdateTaskStoreInput,
  dbNull: object,
): Promise<JmTaskRecord> {
  const updated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...input.scope, deletedAt: null, version: input.expectedVersion },
    data: taskUpdateData(input, dbNull),
  })
  if (updated.count !== 1) {
    const existing = await transaction.jmTask.findFirst({
      where: { id: input.taskId, ...input.scope, deletedAt: null },
      select: { id: true },
    })
    throw new JmStoreConflictError(existing ? 'task_conflict' : 'task_not_found')
  }
  if (input.tour) {
    await createTourUpdateRows({
      transaction,
      taskId: input.taskId,
      scope: input.scope,
      tour: input.tour,
      now: input.now,
      dbNull,
    })
  }
  const row = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...input.scope, deletedAt: null },
  })
  return toJmTaskRecord(requiredRow(row))
}

export function taskCreateOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async createTask(input: JmCreateTaskStoreInput): Promise<JmCreatedTask> {
      return client.$transaction((transaction) => createTaskTransaction(transaction, input, dbNull))
    },
    async taskById(
      taskId: string,
      scope: JmProjectScope,
      proof?: JmCreationProof,
    ): Promise<JmCreatedTask | null> {
      if (proof) return client.$transaction((tx) => readCreation(tx, taskId, scope, proof))
      const row = await client.jmTask.findFirst({
        where: { id: taskId, ...scope, deletedAt: null },
      })
      return row ? toJmCreatedTask(row) : null
    },
    async tasksFor(scope: JmProjectScope): Promise<JmTaskRecord[]> {
      const rows = await client.jmTask.findMany({
        where: { ...scope, deletedAt: null },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      })
      return rows.map(toJmTaskRecord)
    },
    async taskMediaFor(taskId: string, scope: JmProjectScope): Promise<JmTaskMediaRecord[]> {
      const rows = await client.jmTaskMedia.findMany({
        where: { taskId, ...scope },
        orderBy: [{ role: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toJmTaskMediaRecord)
    },
    async taskMediaForProject(scope: JmProjectScope): Promise<JmTaskMediaRecord[]> {
      const rows = await client.jmTaskMedia.findMany({
        where: { ...scope },
        orderBy: [{ taskId: 'asc' }, { role: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toJmTaskMediaRecord)
    },
  }
}

export function taskEditOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async updateTask(input: JmUpdateTaskStoreInput): Promise<JmTaskRecord> {
      return client.$transaction((transaction) => updateTaskTransaction(transaction, input, dbNull))
    },
    async createPaceMeasurement(input: JmCreatePaceMeasurementStoreInput): Promise<JmPaceMeasurementRecord> {
      const row = await client.jmPaceMeasurement.create({
        data: {
          id: input.id,
          taskId: input.taskId,
          ...input.scope,
          analysisId: input.analysisId,
          status: input.status,
          profileKey: input.profileKey,
          speed: input.speed,
          spokenCharacters: input.spokenCharacters,
          effectiveMs: input.effectiveMs,
          errorCode: input.errorCode,
          errorMessage: input.errorMessage,
          evidence: jsonOrNull(input.evidence, dbNull),
          createdByUserId: input.createdByUserId,
          createdAt: input.now,
        },
      })
      return toJmPaceMeasurementRecord(row)
    },
    async paceMeasurementsFor(taskId: string, scope: JmProjectScope): Promise<JmPaceMeasurementRecord[]> {
      const rows = await client.jmPaceMeasurement.findMany({
        where: { taskId, ...scope },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 20,
      })
      return rows.map(toJmPaceMeasurementRecord)
    },
    async applyLibraryToTask(
      input: JmApplyLibraryTaskInput,
    ): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[] }> {
      const holds = await stageApplyHolds(client, input)
      try {
        await acquireApplyHolds(client, input, holds)
        return await client.$transaction(async (transaction) => {
          await lockTaskMedia(transaction, input.taskId)
          return applyLibraryTransaction(transaction, input, holds, dbNull)
        })
      } catch (error) {
        await rollbackApplyHolds(client, input, holds).catch(() => undefined)
        if (isUniqueViolation(error)) throw new JmStoreConflictError('state_conflict')
        throw error
      }
    },
  }
}
