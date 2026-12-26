import { emptyGenerationState, storedGenerationState } from './jm/generation-types.js'
import { commitTaskEdit } from './jm-store-task-edit.js'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import { toJmTaskRecord } from './jm-store-records.js'
import {
  deactivateSegmentVersions,
  nextSegmentVersionNumber,
  pendingUploadOf,
  segmentsForSegment,
  taskSegmentsForSegment,
  updateTaskSegments,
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
  segmentPromptOf,
  versionPromptOf,
} from './jm/segment-state.js'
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
  const { task, segments } = await taskSegmentsForSegment(
    transaction,
    input.taskId,
    input.scope,
    input.segmentIndex,
  )
  const upload = await pendingUploadOf(transaction, input)
  const versionNumber = await nextSegmentVersionNumber(transaction, input)
  await deactivateSegmentVersions(transaction, input.taskId, input.segmentIndex, input.scope, input.now)
  const createdVersion = await createSegmentVersionRow(transaction, input, upload, versionNumber)
  await markUploadRegistered(transaction, input)
  const version = toJmSegmentVersionRecord(createdVersion as Row)
  const nextSegments = mirrorUploadedSegment(segments, input.segmentIndex, version)
  // An import retains the prompt in effect at upload, independently of pending edits.
  const prompt = segments[input.segmentIndex]!.prompt
  const state = storedGenerationState(task.generationState) ?? emptyGenerationState()
  const snapshot =
    typeof prompt === 'string'
      ? { ...state, versionPrompts: { ...state.versionPrompts, [version.id]: prompt } }
      : undefined
  const latestTask = await updateTaskSegments(transaction, input, task, nextSegments, snapshot)
  const [latestVersion, latestUpload] = await Promise.all([
    transaction.jmSegmentVersion.findUnique({ where: { id: input.versionId } }),
    transaction.jmSegmentUpload.findUnique({ where: { id: input.uploadId } }),
  ])
  return {
    task: latestTask,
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
  const segmentIndex = numberValue(review as Row, 'segmentIndex')
  const { task, segments } = await taskSegmentsForSegment(
    transaction,
    input.taskId,
    input.scope,
    segmentIndex,
  )
  const active = await transaction.jmSegmentVersion.findFirst({
    where: {
      taskId: input.taskId,
      segmentIndex,
      isActive: true,
      ...scopeFields(input.scope),
    },
  })
  let latestTask = task
  if (active && String(active.id) === String(review.versionId)) {
    const nextSegments = mirrorCheckedSegment(segments, segmentIndex, input.check)
    latestTask = await updateTaskSegments(transaction, input, task, nextSegments)
  }
  const latestReview = await transaction.jmSegmentReview.findUnique({ where: { id: input.id } })
  return { task: latestTask, review: requiredRow(latestReview as Row | null) }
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
  const { task, segments } = await taskSegmentsForSegment(
    transaction,
    input.taskId,
    input.scope,
    input.segmentIndex,
  )
  await activeConfirmVersion(transaction, input)
  const confirmationRow = await upsertConfirmation(transaction, input)
  const latestReview = await latestCompletedReviewOf(transaction, input.versionId, input.scope)
  const latestCheck = latestReview ? objectCheck(latestReview.checkJson) : null
  const confirmedAt = dateValue(confirmationRow.confirmedAt ?? input.confirmedAt, 'confirmedAt')
  const nextSegments = mirrorConfirmedSegment(segments, input.segmentIndex, latestCheck, confirmedAt)
  const latestTask = await updateTaskSegments(transaction, input, task, nextSegments)
  const latestConfirmation = await transaction.jmSegmentConfirmation.findUnique({
    where: { id: String(confirmationRow.id) },
  })
  return { task: latestTask, confirmation: requiredRow(latestConfirmation as Row | null) }
}

async function restoreTransaction(
  transaction: BusinessModels,
  input: JmRestoreSegmentVersionStoreInput,
): Promise<{ task: Row; version: Row }> {
  const { task, segments } = await taskSegmentsForSegment(
    transaction,
    input.taskId,
    input.scope,
    input.segmentIndex,
  )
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
  // A concurrent edit belongs to the draft. Review always reads the selected version's own prompt.
  const current = segmentPromptOf(segments[input.segmentIndex])
  const prompt =
    current === input.observedPrompt
      ? versionPromptOf(storedGenerationState(task.generationState), version)
      : current
  const nextSegments = mirrorRestoredSegment(
    segments,
    version,
    latestReview ? objectCheck(latestReview.checkJson) : null,
    confirmation ? dateValue(confirmation.confirmedAt, 'confirmedAt') : null,
    prompt,
  )
  const latestTask = await updateTaskSegments(transaction, input, task, nextSegments)
  const latestVersion = await transaction.jmSegmentVersion.findUnique({
    where: { id: input.versionId },
  })
  return { task: latestTask, version: requiredRow(latestVersion as Row | null) }
}

export function segmentStoreOperations(client: ConnectedBusinessClient, dbNull: object) {
  return {
    ...listSegmentOperations(client),
    async completeSegmentUpload(input: JmCompleteSegmentUploadStoreInput) {
      const result = await commitTaskEdit(client, input.taskId, (transaction) =>
        completeUploadTransaction(transaction, input),
      )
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
      const result = await commitTaskEdit(client, input.taskId, (transaction) =>
        completeReviewTransaction(transaction, input),
      )
      return {
        task: toJmTaskRecord(result.task),
        review: toJmSegmentReviewRecord(result.review),
      }
    },
    async confirmSegment(input: JmConfirmSegmentStoreInput) {
      const result = await commitTaskEdit(client, input.taskId, (transaction) =>
        confirmTransaction(transaction, input),
      )
      return {
        task: toJmTaskRecord(result.task),
        confirmation: toJmSegmentConfirmationRecord(result.confirmation),
      }
    },
    async restoreSegmentVersion(input: JmRestoreSegmentVersionStoreInput) {
      const result = await commitTaskEdit(client, input.taskId, (transaction) =>
        restoreTransaction(transaction, input),
      )
      return {
        task: toJmTaskRecord(result.task),
        version: toJmSegmentVersionRecord(result.version),
      }
    },
  }
}
