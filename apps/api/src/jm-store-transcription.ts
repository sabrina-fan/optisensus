import type { BusinessModels, BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskBenchmarkRecord, toJmTranscriptionRecord } from './jm-store-transcription-records.js'
import { dateValue, toJmTaskRecord } from './jm-store-records.js'
import { insertReleaseOutbox, lockTaskMedia } from './jm-store-outbox.js'
import { appendScriptBackup, isActiveTranscription } from './jm/transcription-policy.js'
import type {
  JmBeginTranscriptionStoreInput,
  JmCompleteBenchmarkStoreInput,
  JmCompleteTranscriptionStoreInput,
  JmCreateBenchmarkUploadStoreInput,
  JmProjectScope,
  JmUpdateTranscriptionStoreInput,
} from './jm-store-types.js'
import { taskBenchmarkHolderId, type JmTranscriptionRecord } from './jm/types.js'
import { commitTaskEdit } from './jm-store-task-edit.js'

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

function requiredRow(row: Row | null): Row {
  if (!row) throw new JmStoreConflictError('state_conflict')
  return row
}

// 对标片在任务素材锁内排序，转写用 updatedAt 做条件更新。两者都不能复用旧毫秒版本。
function nextWriteTime(now: Date, previous: string): Date {
  return new Date(Math.max(now.getTime(), Date.parse(previous) + 1))
}

function benchmarkRegistrationTime(now: Date, upload: Row, previous: Row | null): Date {
  const earliest = new Date(Math.max(now.getTime(), Date.parse(dateValue(upload, 'createdAt'))))
  return previous ? nextWriteTime(earliest, dateValue(previous, 'updatedAt')) : earliest
}

function updateTranscriptionData(input: JmUpdateTranscriptionStoreInput, dbNull: object): Row {
  const data: Row = { updatedAt: nextWriteTime(input.now, input.expectedUpdatedAt) }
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

function emptyTranscript(dbNull: object) {
  return {
    originalText: null,
    rawText: null,
    beforePunctuation: null,
    segments: [],
    punctuationChanges: [],
    timelineSummary: dbNull,
    timeline: dbNull,
    reviewCount: 0,
    note: '',
  }
}

// 换片清空旧片回听信息，保留任务文案及跨次备份。并发重识别抢先占位则回滚换片。
async function clearTranscript(transaction: BusinessModels, row: Row, dbNull: object, now: Date) {
  const cleared = await transaction.jmTranscription.updateMany({
    where: { id: row.id, status: row.status, updatedAt: row.updatedAt },
    data: {
      ...emptyTranscript(dbNull),
      profileKey: null,
      platformTranscriptionId: null,
      status: 'cancelled',
      updatedAt: nextWriteTime(now, dateValue(row, 'updatedAt')),
      progress: dbNull,
      error: dbNull,
    },
  })
  if (cleared.count !== 1) throw new JmStoreConflictError('transcription_active')
}

async function completeBenchmarkTransaction(
  transaction: BusinessTransaction,
  input: JmCompleteBenchmarkStoreInput,
  dbNull: object,
): Promise<Row> {
  await lockTaskMedia(transaction, input.taskId)
  const transcription = await transaction.jmTranscription.findFirst({
    where: { taskId: input.taskId, ...scopeFields(input.scope) },
  })
  if (transcription && isActiveTranscription(String(transcription.status))) {
    throw new JmStoreConflictError('transcription_active')
  }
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
  const updatedAt = benchmarkRegistrationTime(input.now, upload, previous)
  const marked = await transaction.jmTaskBenchmark.updateMany({
    where: { id: input.uploadId, taskId: input.taskId, ...scopeFields(input.scope), status: 'pending' },
    data: {
      status: 'registered',
      platformVersionId: input.platformVersionId,
      sha256: input.sha256,
      updatedAt,
    },
  })
  if (marked.count !== 1) throw new JmStoreConflictError('benchmark_not_pending')
  if (transcription) await clearTranscript(transaction, transcription, dbNull, updatedAt)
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

function queuedFields(input: JmBeginTranscriptionStoreInput, dbNull: object) {
  return {
    id: input.id,
    createdByUserId: input.createdByUserId,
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
}

async function reactivateTranscription(
  transaction: BusinessModels,
  input: JmBeginTranscriptionStoreInput,
  existing: Row,
  dbNull: object,
): Promise<Row> {
  if (isActiveTranscription(String(existing.status))) {
    throw new JmStoreConflictError('transcription_active')
  }
  const data = queuedFields(input, dbNull)
  data.updatedAt = nextWriteTime(input.now, dateValue(existing, 'updatedAt'))
  const updated = await transaction.jmTranscription.updateMany({
    where: {
      id: String(existing.id),
      ...scopeFields(input.scope),
      status: String(existing.status),
      platformTranscriptionId: existing.platformTranscriptionId,
      updatedAt: existing.updatedAt as Date,
    },
    data,
  })
  const latest = await transaction.jmTranscription.findUnique({ where: { taskId: input.taskId } })
  if (updated.count !== 1) {
    if (latest && isActiveTranscription(String(latest.status))) {
      throw new JmStoreConflictError('transcription_active')
    }
    throw new JmStoreConflictError('state_conflict')
  }
  return requiredRow(latest as Row | null)
}

async function beginTranscriptionTransaction(
  transaction: BusinessTransaction,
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
  // 已有记录通过状态和版本互斥，首次创建与换片共用任务素材锁。
  if (!existing) await lockTaskMedia(transaction, input.taskId)
  const benchmark = await transaction.jmTaskBenchmark.findFirst({
    where: { taskId: input.taskId, ...scopeFields(input.scope), status: 'registered' },
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
  })
  if (!benchmark || !input.id.endsWith(':' + String(benchmark.id))) {
    throw new JmStoreConflictError('state_conflict')
  }
  if (existing) return reactivateTranscription(transaction, input, existing as Row, dbNull)
  const created = await transaction.jmTranscription.create({
    data: {
      taskId: input.taskId,
      ...scopeFields(input.scope),
      ...queuedFields(input, dbNull),
      ...emptyTranscript(dbNull),
      backups: [],
      createdAt: input.now,
    },
  })
  return created as Row
}

async function saveCompletedTranscription(
  transaction: BusinessModels,
  input: JmCompleteTranscriptionStoreInput,
  existing: Row,
  backups: ReturnType<typeof appendScriptBackup>,
  dbNull: object,
): Promise<void> {
  const updated = await transaction.jmTranscription.updateMany({
    where: {
      id: String(existing.id),
      ...scopeFields(input.scope),
      status: 'saving',
      platformTranscriptionId: input.platformTranscriptionId,
    },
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
      backups: [...backups],
      progress: input.progress,
      error: dbNull,
      completedAt: input.now,
      updatedAt: nextWriteTime(input.now, dateValue(existing, 'updatedAt')),
    },
  })
  // The transaction is retried from the latest task and transcription. A replay of the same
  // completed receipt is idempotent, while a different attempt must still be rejected.
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
}

async function completeTranscriptionTransaction(
  transaction: BusinessModels,
  input: JmCompleteTranscriptionStoreInput,
  dbNull: object,
): Promise<{ task: Row; transcription: Row }> {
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
    return { task: task as Row, transcription: existing as Row }
  }
  if (existing.status !== 'saving') throw new JmStoreConflictError('state_conflict')
  const existingRecord = toJmTranscriptionRecord(existing as Row)
  const currentScript = typeof task.script === 'string' ? task.script : ''
  const backups = appendScriptBackup(existingRecord.backups, currentScript, input.now, input.backupHex)
  await saveCompletedTranscription(transaction, input, existing, backups, dbNull)
  const taskUpdated = await transaction.jmTask.updateMany({
    where: {
      id: input.taskId,
      ...scopeFields(input.scope),
      deletedAt: null,
      version: Number(task.version),
    },
    data: { script: input.originalText, version: { increment: 1 }, updatedAt: input.now },
  })
  if (taskUpdated.count !== 1) throw new JmStoreConflictError('task_conflict')
  const [latestTask, latestTranscription] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: input.taskId, deletedAt: null } }),
    transaction.jmTranscription.findUnique({ where: { id: String(existing.id) } }),
  ])
  return {
    task: requiredRow(latestTask as Row | null),
    transcription: requiredRow(latestTranscription as Row | null),
  }
}

function benchmarkOperations(client: ConnectedBusinessClient, dbNull: object) {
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
      const row = await client.$transaction((transaction) =>
        completeBenchmarkTransaction(transaction, input, dbNull),
      )
      return toJmTaskBenchmarkRecord(row)
    },
  }
}

async function updateTranscriptionTransaction(
  transaction: BusinessModels,
  input: JmUpdateTranscriptionStoreInput,
  dbNull: object,
): Promise<Row> {
  // A concurrent attempt can win the compare-and-set. Return its current state without replaying the old receipt.
  await transaction.jmTranscription.updateMany({
    where: {
      taskId: input.taskId,
      ...scopeFields(input.scope),
      status: input.expectedStatus,
      platformTranscriptionId: input.expectedPlatformTranscriptionId,
      updatedAt: new Date(input.expectedUpdatedAt),
    },
    data: updateTranscriptionData(input, dbNull),
  })
  const row = await transaction.jmTranscription.findFirst({
    where: { taskId: input.taskId, ...scopeFields(input.scope) },
  })
  if (!row) throw new JmStoreConflictError('state_conflict')
  return row
}

function transcriptionOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    async transcriptionForTask(taskId: string, scope: JmProjectScope) {
      const row = await client.jmTranscription.findFirst({
        where: { taskId, ...scopeFields(scope) },
      })
      if (row?.status === 'cancelled' && row.profileKey === null) return null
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
      const row = await client.$transaction((transaction) =>
        updateTranscriptionTransaction(transaction, input, dbNull),
      )
      return toJmTranscriptionRecord(row)
    },
    async completeTranscription(input: JmCompleteTranscriptionStoreInput) {
      const result = await commitTaskEdit(client, input.taskId, (transaction) =>
        completeTranscriptionTransaction(transaction, input, dbNull),
      )
      return {
        task: toJmTaskRecord(result.task),
        transcription: toJmTranscriptionRecord(result.transcription),
      }
    },
  }
}

export function transcriptionStoreOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    ...benchmarkOperations(client, dbNull),
    ...transcriptionOperations(client, dbNull),
  }
}
