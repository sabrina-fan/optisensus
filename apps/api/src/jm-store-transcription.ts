import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskBenchmarkRecord, toJmTranscriptionRecord } from './jm-store-transcription-records.js'
import { toJmTaskRecord } from './jm-store-records.js'
import { insertReleaseOutbox } from './jm-store-outbox.js'
import { isActiveTranscription } from './jm/transcription-policy.js'
import type {
  JmBeginTranscriptionStoreInput,
  JmCompleteBenchmarkStoreInput,
  JmCompleteTranscriptionStoreInput,
  JmCreateBenchmarkUploadStoreInput,
  JmProjectScope,
  JmUpdateTranscriptionStoreInput,
} from './jm-store-types.js'
import { taskBenchmarkHolderId, type JmTranscriptionRecord } from './jm/types.js'

type Row = Record<string, unknown>

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

function scopeFields(scope: JmProjectScope): JmProjectScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function toJmTaskRecordFromRow(row: Row) {
  return toJmTaskRecord(row)
}

function requiredRow(row: Row | null): Row {
  if (!row) throw new JmStoreConflictError('state_conflict')
  return row
}

function updateTranscriptionData(input: JmUpdateTranscriptionStoreInput, dbNull: object): Row {
  const data: Row = { updatedAt: input.now }
  if (input.status !== undefined) data.status = input.status
  if (input.platformTranscriptionId !== undefined)
    data.platformTranscriptionId = input.platformTranscriptionId
  if (input.progress !== undefined) data.progress = input.progress === null ? dbNull : input.progress
  if (input.error !== undefined) data.error = input.error === null ? dbNull : input.error
  if (input.completedAt !== undefined) {
    data.completedAt = input.completedAt === null ? null : new Date(input.completedAt)
  }
  return data
}

async function completeBenchmarkTransaction(
  transaction: BusinessModels,
  input: JmCompleteBenchmarkStoreInput,
): Promise<Row> {
  const upload = await transaction.jmTaskBenchmark.findFirst({
    where: { id: input.uploadId, taskId: input.taskId, ...scopeFields(input.scope) },
  })
  if (!upload) throw new JmStoreConflictError('benchmark_not_found')
  if (upload.status !== 'pending') throw new JmStoreConflictError('benchmark_not_pending')
  const previous = await transaction.jmTaskBenchmark.findFirst({
    where: {
      taskId: input.taskId,
      ...scopeFields(input.scope),
      status: 'registered',
      id: { not: input.uploadId },
    },
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
  })
  const marked = await transaction.jmTaskBenchmark.updateMany({
    where: { id: input.uploadId, taskId: input.taskId, ...scopeFields(input.scope), status: 'pending' },
    data: {
      status: 'registered',
      platformVersionId: input.platformVersionId,
      sha256: input.sha256,
      updatedAt: input.now,
    },
  })
  if (marked.count !== 1) throw new JmStoreConflictError('benchmark_not_pending')
  if (
    previous &&
    typeof previous.platformVersionId === 'string' &&
    previous.platformVersionId !== input.platformVersionId
  ) {
    await insertReleaseOutbox(transaction, {
      id: input.releaseOutboxId,
      scope: scopeFields(input.scope),
      platformVersionId: previous.platformVersionId,
      holderId: taskBenchmarkHolderId(input.taskId),
      now: input.now,
    })
  }
  return requiredRow(await transaction.jmTaskBenchmark.findUnique({ where: { id: input.uploadId } }))
}

async function beginTranscriptionTransaction(
  transaction: BusinessModels,
  input: JmBeginTranscriptionStoreInput,
  dbNull: object,
): Promise<Row> {
  const task = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
  })
  if (!task) throw new JmStoreConflictError('task_not_found')
  const existing = await transaction.jmTranscription.findFirst({
    where: { taskId: input.taskId, ...scopeFields(input.scope) },
  })
  const data = {
    status: 'queued',
    profileKey: input.profileKey,
    modelParameters: input.modelParameters,
    transcribeModel: input.transcribeModel,
    keywords: input.keywords,
    platformTranscriptionId: null,
    progress: input.progress,
    error: dbNull,
    completedAt: null,
    updatedAt: input.now,
  }
  if (existing) {
    if (isActiveTranscription(String(existing.status))) {
      throw new JmStoreConflictError('transcription_active')
    }
    const updated = await transaction.jmTranscription.updateMany({
      where: { id: String(existing.id), ...scopeFields(input.scope) },
      data,
    })
    if (updated.count !== 1) throw new JmStoreConflictError('state_conflict')
    return requiredRow(await transaction.jmTranscription.findUnique({ where: { id: String(existing.id) } }))
  }
  const created = await transaction.jmTranscription.create({
    data: {
      id: input.id,
      taskId: input.taskId,
      ...scopeFields(input.scope),
      ...data,
      originalText: null,
      rawText: null,
      beforePunctuation: null,
      segments: [],
      punctuationChanges: [],
      timelineSummary: dbNull,
      timeline: dbNull,
      reviewCount: 0,
      note: '',
      backups: [],
      createdByUserId: input.createdByUserId,
      createdAt: input.now,
    },
  })
  return created as Row
}

async function completeTranscriptionTransaction(
  transaction: BusinessModels,
  input: JmCompleteTranscriptionStoreInput,
  dbNull: object,
): Promise<{ task: Row; transcription: Row; alreadyCompleted: boolean }> {
  const task = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
  })
  if (!task) throw new JmStoreConflictError('task_not_found')
  const existing = await transaction.jmTranscription.findFirst({
    where: { taskId: input.taskId, ...scopeFields(input.scope) },
  })
  if (!existing) throw new JmStoreConflictError('state_conflict')
  if (existing.platformTranscriptionId !== input.platformTranscriptionId) {
    throw new JmStoreConflictError('state_conflict')
  }
  if (existing.status === 'succeeded') {
    return { task, transcription: existing, alreadyCompleted: true }
  }
  const updated = await transaction.jmTranscription.updateMany({
    where: { id: String(existing.id), ...scopeFields(input.scope) },
    data: {
      status: 'succeeded',
      originalText: input.originalText,
      rawText: input.rawText,
      beforePunctuation: input.beforePunctuation,
      segments: [...input.segments],
      punctuationChanges: [...input.punctuationChanges],
      timelineSummary: input.timelineSummary,
      timeline: input.timeline,
      reviewCount: input.reviewCount,
      note: input.note,
      backups: [...input.backups],
      progress: input.progress,
      error: dbNull,
      completedAt: input.now,
      updatedAt: input.now,
    },
  })
  if (updated.count !== 1) throw new JmStoreConflictError('state_conflict')
  const taskUpdated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
    data: { script: input.originalText, version: { increment: 1 }, updatedAt: input.now },
  })
  if (taskUpdated.count !== 1) throw new JmStoreConflictError('task_not_found')
  const [latestTask, latestTranscription] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: input.taskId, deletedAt: null } }),
    transaction.jmTranscription.findUnique({ where: { id: String(existing.id) } }),
  ])
  return {
    task: requiredRow(latestTask),
    transcription: requiredRow(latestTranscription),
    alreadyCompleted: false,
  }
}

function benchmarkOperations(client: ConnectedBusinessClient) {
  return {
    async benchmarkUploadById(uploadId: string, taskId: string, scope: JmProjectScope) {
      const row = await client.jmTaskBenchmark.findFirst({
        where: { id: uploadId, taskId, ...scopeFields(scope) },
      })
      return row ? toJmTaskBenchmarkRecord(row as Row) : null
    },
    async createBenchmarkUpload(input: JmCreateBenchmarkUploadStoreInput) {
      const created = await client.jmTaskBenchmark.create({
        data: {
          id: input.id,
          taskId: input.taskId,
          ...scopeFields(input.scope),
          fileName: input.fileName,
          contentType: input.contentType,
          byteSize: BigInt(input.byteSize),
          status: 'pending',
          platformVersionId: null,
          sha256: null,
          createdByUserId: input.createdByUserId,
          createdAt: input.now,
          updatedAt: input.now,
        },
      })
      return toJmTaskBenchmarkRecord(created as Row)
    },
    async latestBenchmark(taskId: string, scope: JmProjectScope) {
      const row = await client.jmTaskBenchmark.findFirst({
        where: { taskId, ...scopeFields(scope), status: 'registered' },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      })
      return row ? toJmTaskBenchmarkRecord(row as Row) : null
    },
    async completeBenchmark(input: JmCompleteBenchmarkStoreInput) {
      const row = await client.$transaction((transaction) => completeBenchmarkTransaction(transaction, input))
      return toJmTaskBenchmarkRecord(row)
    },
  }
}

function transcriptionOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async transcriptionForTask(taskId: string, scope: JmProjectScope) {
      const row = await client.jmTranscription.findFirst({
        where: { taskId, ...scopeFields(scope) },
      })
      return row ? toJmTranscriptionRecord(row as Row) : null
    },
    async beginTranscription(input: JmBeginTranscriptionStoreInput) {
      try {
        const row = await client.$transaction((transaction) =>
          beginTranscriptionTransaction(transaction, input, dbNull),
        )
        return toJmTranscriptionRecord(row)
      } catch (error) {
        if (isUniqueViolation(error)) throw new JmStoreConflictError('transcription_active')
        throw error
      }
    },
    async updateTranscription(input: JmUpdateTranscriptionStoreInput): Promise<JmTranscriptionRecord> {
      const updated = await client.jmTranscription.updateMany({
        where: { taskId: input.taskId, ...scopeFields(input.scope) },
        data: updateTranscriptionData(input, dbNull),
      })
      if (updated.count !== 1) throw new JmStoreConflictError('state_conflict')
      const row = await client.jmTranscription.findFirst({
        where: { taskId: input.taskId, ...scopeFields(input.scope) },
      })
      return toJmTranscriptionRecord(requiredRow(row))
    },
    async completeTranscription(input: JmCompleteTranscriptionStoreInput) {
      const result = await client.$transaction((transaction) =>
        completeTranscriptionTransaction(transaction, input, dbNull),
      )
      return {
        task: toJmTaskRecordFromRow(result.task),
        transcription: toJmTranscriptionRecord(result.transcription),
      }
    },
  }
}

export function transcriptionStoreOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    ...benchmarkOperations(client),
    ...transcriptionOperations(client, dbNull),
  }
}
