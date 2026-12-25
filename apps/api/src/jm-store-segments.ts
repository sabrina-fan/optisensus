import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskRecord } from './jm-store-records.js'
import {
  deactivateSegmentVersions,
  nextSegmentVersionNumber,
  pendingUploadOf,
  segmentsForSegment,
} from './jm-store-segment-guards.js'
import { listSegmentOperations } from './jm-store-segment-reads.js'
import {
  dateValue,
  numberValue,
  requiredRow,
  scopeFields,
  text,
  toJmSegmentConfirmationRecord,
  toJmSegmentReviewRecord,
  toJmSegmentUploadRecord,
  toJmSegmentVersionRecord,
  type Row,
} from './jm-store-segment-records.js'
import {
  mirrorCheckedSegment,
  mirrorConfirmedSegment,
  mirrorRestoredSegment,
  mirrorUploadedSegment,
  objectCheck,
} from './jm/segment-state.js'
import { storedSegments } from './jm/segments.js'
import type {
  JmBeginSegmentReviewStoreInput,
  JmCompleteSegmentReviewStoreInput,
  JmCompleteSegmentUploadStoreInput,
  JmConfirmSegmentStoreInput,
  JmProjectScope,
  JmRestoreSegmentVersionStoreInput,
} from './jm-store-types.js'

async function createSegmentVersionRow(
  transaction: BusinessModels,
  input: JmCompleteSegmentUploadStoreInput,
  upload: Row,
  versionNumber: number,
) {
  return transaction.jmSegmentVersion.create({
    data: {
      id: input.versionId,
      taskId: input.taskId,
      ...scopeFields(input.scope),
      segmentIndex: input.segmentIndex,
      versionNumber,
      fileName: text(upload, 'fileName'),
      contentType: text(upload, 'contentType'),
      byteSize: upload.byteSize as bigint,
      sha256: input.sha256,
      platformVersionId: input.platformVersionId,
      holderId: input.holderId,
      uploadId: input.uploadId,
      isActive: true,
      createdByUserId: text(upload, 'createdByUserId'),
      createdAt: input.now,
      updatedAt: input.now,
    },
  })
}

async function markUploadRegistered(
  transaction: BusinessModels,
  input: JmCompleteSegmentUploadStoreInput,
): Promise<void> {
  const marked = await transaction.jmSegmentUpload.updateMany({
    where: { id: input.uploadId, status: 'pending', ...scopeFields(input.scope) },
    data: { status: 'registered', versionId: input.versionId, updatedAt: input.now },
  })
  if (marked.count !== 1) throw new JmStoreConflictError('segment_upload_not_pending')
}

async function completeUploadTransaction(
  transaction: BusinessModels,
  input: JmCompleteSegmentUploadStoreInput,
): Promise<{ task: Row; version: Row; upload: Row }> {
  const segments = await segmentsForSegment(transaction, input.taskId, input.scope, input.segmentIndex)
  const upload = await pendingUploadOf(transaction, input)
  const versionNumber = await nextSegmentVersionNumber(transaction, input)
  await deactivateSegmentVersions(transaction, input.taskId, input.segmentIndex, input.scope, input.now)
  const createdVersion = await createSegmentVersionRow(transaction, input, upload, versionNumber)
  await markUploadRegistered(transaction, input)
  const version = toJmSegmentVersionRecord(createdVersion as Row)
  const nextSegments = mirrorUploadedSegment(segments, input.segmentIndex, version)
  const taskUpdated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
    data: { segments: nextSegments, version: { increment: 1 }, updatedAt: input.now },
  })
  if (taskUpdated.count !== 1) throw new JmStoreConflictError('task_not_found')
  const [latestTask, latestVersion, latestUpload] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: input.taskId, deletedAt: null } }),
    transaction.jmSegmentVersion.findUnique({ where: { id: input.versionId } }),
    transaction.jmSegmentUpload.findUnique({ where: { id: input.uploadId } }),
  ])
  return {
    task: requiredRow(latestTask),
    version: requiredRow(latestVersion),
    upload: requiredRow(latestUpload),
  }
}

async function beginReviewTransaction(
  transaction: BusinessModels,
  input: JmBeginSegmentReviewStoreInput,
  dbNull: object,
): Promise<Row> {
  await segmentsForSegment(transaction, input.taskId, input.scope, input.segmentIndex)
  const active = await transaction.jmSegmentVersion.findFirst({
    where: {
      id: input.versionId,
      taskId: input.taskId,
      segmentIndex: input.segmentIndex,
      isActive: true,
      ...scopeFields(input.scope),
    },
  })
  if (!active) throw new JmStoreConflictError('segment_version_not_found')
  const reviewing = await transaction.jmSegmentReview.findFirst({
    where: {
      taskId: input.taskId,
      segmentIndex: input.segmentIndex,
      versionId: input.versionId,
      status: 'reviewing',
      ...scopeFields(input.scope),
    },
  })
  if (reviewing) throw new JmStoreConflictError('review_active')
  const created = await transaction.jmSegmentReview.create({
    data: {
      id: input.id,
      taskId: input.taskId,
      ...scopeFields(input.scope),
      segmentIndex: input.segmentIndex,
      versionId: input.versionId,
      status: 'reviewing',
      reviewTrigger: input.reviewTrigger,
      profileKey: input.profileKey,
      modelParameters: input.modelParameters,
      analysisProfileKey: input.analysisProfileKey,
      analysisParameters: input.analysisParameters,
      platformTranscriptionId: null,
      platformAnalysisId: null,
      checkJson: dbNull,
      createdByUserId: input.createdByUserId,
      createdAt: input.now,
      updatedAt: input.now,
      completedAt: null,
    },
  })
  return created as Row
}

async function completeReviewTransaction(
  transaction: BusinessModels,
  input: JmCompleteSegmentReviewStoreInput,
): Promise<{ task: Row; review: Row }> {
  const review = await transaction.jmSegmentReview.findFirst({
    where: { id: input.id, taskId: input.taskId, ...scopeFields(input.scope) },
  })
  if (!review) throw new JmStoreConflictError('segment_review_not_found')
  if (review.status !== 'reviewing') throw new JmStoreConflictError('review_conflict')
  const updated = await transaction.jmSegmentReview.updateMany({
    where: { id: input.id, status: 'reviewing', ...scopeFields(input.scope) },
    data: {
      status: input.status,
      checkJson: input.check,
      platformTranscriptionId: input.platformTranscriptionId,
      platformAnalysisId: input.platformAnalysisId,
      completedAt: input.now,
      updatedAt: input.now,
    },
  })
  if (updated.count !== 1) throw new JmStoreConflictError('review_conflict')
  const task = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
  })
  if (!task) throw new JmStoreConflictError('task_not_found')
  const segments = mirrorCheckedSegment(
    storedSegments(task.segments),
    numberValue(review as Row, 'segmentIndex'),
    input.check,
  )
  const taskUpdated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
    data: { segments, version: { increment: 1 }, updatedAt: input.now },
  })
  if (taskUpdated.count !== 1) throw new JmStoreConflictError('task_not_found')
  const [latestTask, latestReview] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: input.taskId, deletedAt: null } }),
    transaction.jmSegmentReview.findUnique({ where: { id: input.id } }),
  ])
  return { task: requiredRow(latestTask), review: requiredRow(latestReview) }
}

async function activeConfirmVersion(
  transaction: BusinessModels,
  input: JmConfirmSegmentStoreInput,
): Promise<void> {
  const version = await transaction.jmSegmentVersion.findFirst({
    where: {
      id: input.versionId,
      taskId: input.taskId,
      segmentIndex: input.segmentIndex,
      isActive: true,
      ...scopeFields(input.scope),
    },
  })
  if (!version) throw new JmStoreConflictError('segment_version_not_found')
}

async function upsertConfirmation(
  transaction: BusinessModels,
  input: JmConfirmSegmentStoreInput,
): Promise<Row> {
  const existing = await transaction.jmSegmentConfirmation.findFirst({
    where: { versionId: input.versionId, ...scopeFields(input.scope) },
  })
  if (existing) {
    const updated = await transaction.jmSegmentConfirmation.update({
      where: { id: String(existing.id) },
      data: {
        confirmedByUserId: input.confirmedByUserId,
        confirmedAt: input.confirmedAt,
        updatedAt: input.now,
      },
    })
    return updated as Row
  }
  const created = await transaction.jmSegmentConfirmation.create({
    data: {
      id: input.id,
      taskId: input.taskId,
      ...scopeFields(input.scope),
      segmentIndex: input.segmentIndex,
      versionId: input.versionId,
      confirmedByUserId: input.confirmedByUserId,
      confirmedAt: input.confirmedAt,
      createdAt: input.now,
      updatedAt: input.now,
    },
  })
  return created as Row
}

function latestCompletedReviewOf(transaction: BusinessModels, versionId: string, scope: JmProjectScope) {
  return transaction.jmSegmentReview.findFirst({
    where: {
      versionId,
      status: { in: ['passed', 'review'] },
      ...scopeFields(scope),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
}

async function confirmTransaction(
  transaction: BusinessModels,
  input: JmConfirmSegmentStoreInput,
): Promise<{ task: Row; confirmation: Row }> {
  const segments = await segmentsForSegment(transaction, input.taskId, input.scope, input.segmentIndex)
  await activeConfirmVersion(transaction, input)
  const confirmationRow = await upsertConfirmation(transaction, input)
  const latestReview = await latestCompletedReviewOf(transaction, input.versionId, input.scope)
  const latestCheck = latestReview ? objectCheck(latestReview.checkJson) : null
  const confirmedAt = dateValue(confirmationRow.confirmedAt ?? input.confirmedAt, 'confirmedAt')
  const nextSegments = mirrorConfirmedSegment(segments, input.segmentIndex, latestCheck, confirmedAt)
  const taskUpdated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
    data: { segments: nextSegments, version: { increment: 1 }, updatedAt: input.now },
  })
  if (taskUpdated.count !== 1) throw new JmStoreConflictError('task_not_found')
  const [latestTask, latestConfirmation] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: input.taskId, deletedAt: null } }),
    transaction.jmSegmentConfirmation.findUnique({ where: { id: String(confirmationRow.id) } }),
  ])
  return { task: requiredRow(latestTask), confirmation: requiredRow(latestConfirmation) }
}

async function restoreTransaction(
  transaction: BusinessModels,
  input: JmRestoreSegmentVersionStoreInput,
): Promise<{ task: Row; version: Row }> {
  const segments = await segmentsForSegment(transaction, input.taskId, input.scope, input.segmentIndex)
  const target = await transaction.jmSegmentVersion.findFirst({
    where: {
      id: input.versionId,
      taskId: input.taskId,
      segmentIndex: input.segmentIndex,
      ...scopeFields(input.scope),
    },
  })
  if (!target) throw new JmStoreConflictError('segment_version_not_found')
  await deactivateSegmentVersions(transaction, input.taskId, input.segmentIndex, input.scope, input.now)
  await transaction.jmSegmentVersion.updateMany({
    where: { id: input.versionId, ...scopeFields(input.scope) },
    data: { isActive: true, updatedAt: input.now },
  })
  const latestReview = await latestCompletedReviewOf(transaction, input.versionId, input.scope)
  const confirmation = await transaction.jmSegmentConfirmation.findFirst({
    where: { versionId: input.versionId, ...scopeFields(input.scope) },
  })
  const version = toJmSegmentVersionRecord(target as Row)
  const nextSegments = mirrorRestoredSegment(
    segments,
    input.segmentIndex,
    version,
    latestReview ? objectCheck(latestReview.checkJson) : null,
    confirmation ? dateValue(confirmation.confirmedAt, 'confirmedAt') : null,
  )
  const taskUpdated = await transaction.jmTask.updateMany({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
    data: { segments: nextSegments, version: { increment: 1 }, updatedAt: input.now },
  })
  if (taskUpdated.count !== 1) throw new JmStoreConflictError('task_not_found')
  const [latestTask, latestVersion] = await Promise.all([
    transaction.jmTask.findFirst({ where: { id: input.taskId, deletedAt: null } }),
    transaction.jmSegmentVersion.findUnique({ where: { id: input.versionId } }),
  ])
  return { task: requiredRow(latestTask), version: requiredRow(latestVersion) }
}

export function segmentStoreOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    ...listSegmentOperations(client),
    async completeSegmentUpload(input: JmCompleteSegmentUploadStoreInput) {
      const result = await client.$transaction((transaction) => completeUploadTransaction(transaction, input))
      return {
        task: toJmTaskRecord(result.task),
        version: toJmSegmentVersionRecord(result.version),
        upload: toJmSegmentUploadRecord(result.upload),
      }
    },
    async beginSegmentReview(input: JmBeginSegmentReviewStoreInput) {
      const row = await client.$transaction((transaction) =>
        beginReviewTransaction(transaction, input, dbNull),
      )
      return toJmSegmentReviewRecord(row)
    },
    async completeSegmentReview(input: JmCompleteSegmentReviewStoreInput) {
      const result = await client.$transaction((transaction) => completeReviewTransaction(transaction, input))
      return {
        task: toJmTaskRecord(result.task),
        review: toJmSegmentReviewRecord(result.review),
      }
    },
    async confirmSegment(input: JmConfirmSegmentStoreInput) {
      const result = await client.$transaction((transaction) => confirmTransaction(transaction, input))
      return {
        task: toJmTaskRecord(result.task),
        confirmation: toJmSegmentConfirmationRecord(result.confirmation),
      }
    },
    async restoreSegmentVersion(input: JmRestoreSegmentVersionStoreInput) {
      const result = await client.$transaction((transaction) => restoreTransaction(transaction, input))
      return {
        task: toJmTaskRecord(result.task),
        version: toJmSegmentVersionRecord(result.version),
      }
    },
  }
}
