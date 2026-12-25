import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { requiredRow, scopeFields, type Row } from './jm-store-segment-records.js'
import { insertReleaseOutbox } from './jm-store-outbox.js'
import { createTourInitialRows } from './jm-store-tour.js'
import { toJmTaskRecord } from './jm-store-records.js'
import {
  isUniqueViolation,
  projectScopeOf,
  referenceMatchesVersion,
  toCopyRecord,
  toReferenceRecord,
  toUploadRecord,
  toWardrobeRecord,
} from './jm-store-reference-rows.js'
import {
  appearanceCopyCreateData,
  appearanceMediaCreateData,
  appearanceReferenceCreateData,
  appearanceTaskCreateData,
  referenceCreateData,
  referenceUpdateData,
  referenceUploadCreateData,
  registeredUploadWhere,
  releaseOutboxInput,
  removedReferenceUpdateData,
  segmentsUpdateData,
  taskWorkspaceWhere,
  uploadRegisteredData,
  wardrobeRowCreateData,
} from './jm-store-reference-payloads.js'
import type { JmProjectScope, JmScope } from './jm-store-types.js'
import type {
  JmApplyReferenceBindingInput,
  JmApplyWardrobeExtractionInput,
  JmAppearanceCopyRecord,
  JmCreateAppearanceCopyStoreInput,
  JmCreateReferenceUploadStoreInput,
  JmReferenceScope,
  JmReferenceUploadRecord,
  JmRemoveReferenceStoreInput,
  JmTaskReferenceRecord,
  JmWardrobeExtractionRecord,
} from './jm/reference-types.js'
import type { JmTaskRecord } from './jm/types.js'

async function readTaskRow(
  client: Pick<BusinessModels, 'jmTask'>,
  taskId: string,
  scope: JmReferenceScope,
): Promise<Row> {
  const row = await client.jmTask.findFirst({
    where: { id: taskId, ...scopeFields(scope) },
  })
  if (!row) throw new JmStoreConflictError('task_not_found')
  return row as Row
}

async function assertTaskVersion(
  transaction: BusinessModels,
  taskId: string,
  scope: JmReferenceScope,
  expectedVersion: number,
): Promise<void> {
  const taskRow = await readTaskRow(transaction, taskId, scope)
  if (Number(taskRow.version) !== expectedVersion) {
    throw new JmStoreConflictError('task_conflict')
  }
}

async function updateTaskSegments(
  transaction: BusinessModels,
  input: {
    taskId: string
    scope: JmReferenceScope
    expectedVersion: number
    segments: readonly Record<string, unknown>[]
    now: Date
  },
): Promise<void> {
  const updated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...scopeFields(input.scope), version: input.expectedVersion },
    data: segmentsUpdateData(input.segments, input.now),
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
}

async function readBindingResult(
  transaction: BusinessModels,
  taskId: string,
  role: JmApplyReferenceBindingInput['role'],
): Promise<{ task: JmTaskRecord; reference: JmTaskReferenceRecord }> {
  const [taskLatest, referenceLatest] = await Promise.all([
    transaction.jmTask.findUnique({ where: { id: taskId } }),
    transaction.jmTaskReference.findFirst({ where: { taskId, role } }),
  ])
  return {
    task: toJmTaskRecord(requiredRow(taskLatest)),
    reference: toReferenceRecord(requiredRow(referenceLatest)),
  }
}

async function registerUploadIfNeeded(
  transaction: BusinessModels,
  input: JmApplyReferenceBindingInput,
): Promise<void> {
  if (input.uploadId === null) return
  const upload = await transaction.jmReferenceUpload.findFirst({
    where: { id: input.uploadId, taskId: input.taskId, ...scopeFields(input.scope) },
  })
  if (!upload) throw new JmStoreConflictError('upload_not_found')
  const status = String((upload as Row).status)
  if (status !== 'pending') throw new JmStoreConflictError('upload_not_pending')
  await transaction.jmReferenceUpload.updateMany({
    where: { id: input.uploadId },
    data: uploadRegisteredData(input),
  })
}

function assertReferenceScopeMatches(existing: Row, scope: JmReferenceScope): void {
  if (
    existing.workspaceId !== scope.workspaceId ||
    existing.ownerNamespace !== scope.ownerNamespace ||
    existing.projectId !== scope.projectId
  ) {
    throw new JmStoreConflictError('reference_conflict')
  }
}

async function applyReferenceBindingTransaction(
  transaction: BusinessModels,
  input: JmApplyReferenceBindingInput,
): Promise<{ task: JmTaskRecord; reference: JmTaskReferenceRecord }> {
  await assertTaskVersion(transaction, input.taskId, input.scope, input.expectedVersion)
  await registerUploadIfNeeded(transaction, input)
  const existing = (await transaction.jmTaskReference.findFirst({
    where: { taskId: input.taskId, role: input.role },
  })) as Row | null
  if (existing) {
    assertReferenceScopeMatches(existing, input.scope)
    await transaction.jmTaskReference.updateMany({
      where: { id: String(existing.id) },
      data: referenceUpdateData(input),
    })
  } else {
    await transaction.jmTaskReference.create({ data: referenceCreateData(input) })
  }
  await updateTaskSegments(transaction, {
    taskId: input.taskId,
    scope: input.scope,
    expectedVersion: input.expectedVersion,
    segments: input.segments,
    now: input.now,
  })
  if (input.release) {
    await insertReleaseOutbox(
      transaction,
      releaseOutboxInput(input.release, projectScopeOf(input.scope), input.now),
    )
  }
  return readBindingResult(transaction, input.taskId, input.role)
}

async function removeReferenceTransaction(
  transaction: BusinessModels,
  input: JmRemoveReferenceStoreInput,
): Promise<{ task: JmTaskRecord; reference: JmTaskReferenceRecord }> {
  await assertTaskVersion(transaction, input.taskId, input.scope, input.expectedVersion)
  const existing = (await transaction.jmTaskReference.findFirst({
    where: { taskId: input.taskId, role: input.role, ...scopeFields(input.scope) },
  })) as Row | null
  if (!existing || String(existing.status) !== 'active') {
    throw new JmStoreConflictError('state_conflict')
  }
  await transaction.jmTaskReference.updateMany({
    where: { id: String(existing.id) },
    data: removedReferenceUpdateData(input),
  })
  await updateTaskSegments(transaction, {
    taskId: input.taskId,
    scope: input.scope,
    expectedVersion: input.expectedVersion,
    segments: input.segments,
    now: input.now,
  })
  return readBindingResult(transaction, input.taskId, input.role)
}

async function insertWardrobeRow(
  transaction: BusinessModels,
  record: JmWardrobeExtractionRecord,
): Promise<JmWardrobeExtractionRecord> {
  try {
    const created = await transaction.jmWardrobeExtraction.create({
      data: wardrobeRowCreateData(record),
    })
    return toWardrobeRecord(created as Row)
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const existing = await transaction.jmWardrobeExtraction.findUnique({
      where: { cacheKey: record.cacheKey },
    })
    if (!existing) throw new JmStoreConflictError('wardrobe_conflict')
    return toWardrobeRecord(existing as Row)
  }
}

async function applyWardrobeExtractionTransaction(
  transaction: BusinessModels,
  input: JmApplyWardrobeExtractionInput,
): Promise<{ task: JmTaskRecord; extraction: JmWardrobeExtractionRecord | null }> {
  const extraction = input.create ? await insertWardrobeRow(transaction, input.create) : null
  await assertTaskVersion(transaction, input.taskId, input.scope, input.expectedVersion)
  if (input.segments !== null) {
    await updateTaskSegments(transaction, {
      taskId: input.taskId,
      scope: input.scope,
      expectedVersion: input.expectedVersion,
      segments: input.segments,
      now: input.now,
    })
  }
  const latest = await transaction.jmTask.findUnique({ where: { id: input.taskId } })
  return { task: toJmTaskRecord(requiredRow(latest)), extraction }
}

async function createAppearanceCopyTransaction(
  transaction: BusinessModels,
  input: JmCreateAppearanceCopyStoreInput,
  dbNull: object,
): Promise<{ task: JmTaskRecord; copy: JmAppearanceCopyRecord }> {
  const task = input.task
  const created = await transaction.jmTask.create({
    data: appearanceTaskCreateData(task, dbNull),
  })
  if (task.tour) {
    await createTourInitialRows({
      transaction,
      taskId: task.id,
      scope: projectScopeOf(task.scope),
      tour: task.tour as never,
      now: task.now,
      dbNull,
    })
  }
  for (const reference of input.references) {
    await transaction.jmTaskReference.create({
      data: appearanceReferenceCreateData(task, reference),
    })
  }
  for (const media of input.media) {
    await transaction.jmTaskMedia.create({
      data: appearanceMediaCreateData(task, media),
    })
  }
  const copyRow = await transaction.jmAppearanceCopy.create({
    data: appearanceCopyCreateData(input),
  })
  return { task: toJmTaskRecord(created as Row), copy: toCopyRecord(copyRow as Row) }
}

function taskReferenceOperations(client: ConnectedBusinessClient) {
  return {
    async taskByIdInWorkspace(taskId: string, scope: JmScope): Promise<JmTaskRecord | null> {
      const row = await client.jmTask.findFirst({ where: taskWorkspaceWhere(taskId, scope) })
      return row ? toJmTaskRecord(row as Row) : null
    },
    async taskReferences(taskId: string, scope: JmProjectScope): Promise<JmTaskReferenceRecord[]> {
      const rows = await client.jmTaskReference.findMany({
        where: { taskId, ...scopeFields(scope) },
        orderBy: [{ role: 'asc' }],
      })
      return rows.map((row) => toReferenceRecord(row as Row))
    },
    async referenceUploadById(
      uploadId: string,
      taskId: string,
      scope: JmProjectScope,
    ): Promise<JmReferenceUploadRecord | null> {
      const row = await client.jmReferenceUpload.findFirst({
        where: { id: uploadId, taskId, ...scopeFields(scope) },
      })
      return row ? toUploadRecord(row as Row) : null
    },
  }
}

function referenceUploadOperations(client: ConnectedBusinessClient) {
  return {
    async createReferenceUpload(input: JmCreateReferenceUploadStoreInput): Promise<JmReferenceUploadRecord> {
      const row = await client.jmReferenceUpload.create({
        data: referenceUploadCreateData(input),
      })
      return toUploadRecord(row as Row)
    },
    async registeredReferenceUploadByVersion(
      versionId: string,
      scope: JmProjectScope,
      userId: string,
    ): Promise<JmReferenceUploadRecord | null> {
      const row = await client.jmReferenceUpload.findFirst({
        where: registeredUploadWhere(versionId, scope, userId),
      })
      return row ? toUploadRecord(row as Row) : null
    },
    async taskReferenceByVersion(
      versionId: string,
      scope: JmProjectScope,
      userId: string,
    ): Promise<JmTaskReferenceRecord | null> {
      const rows = await client.jmTaskReference.findMany({
        where: { ...scopeFields(scope), createdByUserId: userId },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      })
      for (const row of rows) {
        const record = toReferenceRecord(row as Row)
        if (referenceMatchesVersion(record, versionId)) return record
      }
      return null
    },
  }
}

function wardrobeReadOperations(client: ConnectedBusinessClient) {
  return {
    async latestWardrobeExtraction(
      taskId: string,
      scope: JmProjectScope,
    ): Promise<JmWardrobeExtractionRecord | null> {
      const row = await client.jmWardrobeExtraction.findFirst({
        where: { taskId, ...scopeFields(scope) },
        orderBy: [{ extractedAt: 'desc' }, { id: 'desc' }],
      })
      return row ? toWardrobeRecord(row as Row) : null
    },
    async latestWardrobeExtractionForSource(
      taskId: string,
      scope: JmProjectScope,
      sourceSha256: string,
    ): Promise<JmWardrobeExtractionRecord | null> {
      const row = await client.jmWardrobeExtraction.findFirst({
        where: { taskId, ...scopeFields(scope), sourceSha256 },
        orderBy: [{ extractedAt: 'desc' }, { id: 'desc' }],
      })
      return row ? toWardrobeRecord(row as Row) : null
    },
    async wardrobeExtractionByCacheKey(cacheKey: string): Promise<JmWardrobeExtractionRecord | null> {
      const row = await client.jmWardrobeExtraction.findUnique({ where: { cacheKey } })
      return row ? toWardrobeRecord(row as Row) : null
    },
    async wardrobeExtractionById(id: string): Promise<JmWardrobeExtractionRecord | null> {
      const row = await client.jmWardrobeExtraction.findUnique({ where: { id } })
      return row ? toWardrobeRecord(row as Row) : null
    },
  }
}

function referenceBindingOperations(client: ConnectedBusinessClient) {
  return {
    async applyReferenceBinding(
      input: JmApplyReferenceBindingInput,
    ): Promise<{ task: JmTaskRecord; reference: JmTaskReferenceRecord }> {
      try {
        return await client.$transaction((transaction) =>
          applyReferenceBindingTransaction(transaction, input),
        )
      } catch (error) {
        if (isUniqueViolation(error)) throw new JmStoreConflictError('reference_conflict')
        throw error
      }
    },
    async removeReference(
      input: JmRemoveReferenceStoreInput,
    ): Promise<{ task: JmTaskRecord; reference: JmTaskReferenceRecord }> {
      return client.$transaction((transaction) => removeReferenceTransaction(transaction, input))
    },
    async applyWardrobeExtraction(
      input: JmApplyWardrobeExtractionInput,
    ): Promise<{ task: JmTaskRecord; extraction: JmWardrobeExtractionRecord | null }> {
      return client.$transaction((transaction) => applyWardrobeExtractionTransaction(transaction, input))
    },
  }
}

function appearanceCopyOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async appearanceCopiesForTask(taskId: string, scope: JmProjectScope): Promise<JmAppearanceCopyRecord[]> {
      const rows = await client.jmAppearanceCopy.findMany({
        where: { targetTaskId: taskId, ...scopeFields(scope) },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      })
      return rows.map((row) => toCopyRecord(row as Row))
    },
    async createAppearanceCopy(
      input: JmCreateAppearanceCopyStoreInput,
    ): Promise<{ task: JmTaskRecord; copy: JmAppearanceCopyRecord }> {
      try {
        return await client.$transaction((transaction) =>
          createAppearanceCopyTransaction(transaction, input, dbNull),
        )
      } catch (error) {
        if (isUniqueViolation(error)) throw new JmStoreConflictError('reference_conflict')
        throw error
      }
    },
  }
}

export function referenceStoreOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    ...taskReferenceOperations(client),
    ...referenceUploadOperations(client),
    ...wardrobeReadOperations(client),
    ...referenceBindingOperations(client),
    ...appearanceCopyOperations(client, dbNull),
  }
}
