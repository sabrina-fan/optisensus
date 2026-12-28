import { scopeFields, type Row } from './jm-store-segment-records.js'
import { historyToRow, processedToRow, projectScopeOf, sourceToRow } from './jm-store-reference-rows.js'
import { taskTimingData } from './jm-store-task-values.js'
import type {
  JmApplyReferenceBindingInput,
  JmCreateAppearanceCopyReferenceSeed,
  JmCreateAppearanceCopyStoreInput,
  JmCreateReferenceUploadStoreInput,
  JmRemoveReferenceStoreInput,
  JmWardrobeExtractionRecord,
} from './jm/reference-types.js'
import type { JmProjectScope, JmScope } from './jm-store-scope-types.js'

export function taskWorkspaceWhere(taskId: string, scope: JmScope) {
  return {
    id: taskId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

export function registeredUploadWhere(versionId: string, scope: JmProjectScope, userId: string) {
  return {
    platformVersionId: versionId,
    ...scopeFields(scope),
    createdByUserId: userId,
    status: 'registered',
  }
}

export function uploadRegisteredData(input: JmApplyReferenceBindingInput): Row {
  return {
    status: 'registered',
    platformVersionId: input.uploadSourceVersionId,
    sha256: input.uploadSha256,
    updatedAt: input.now,
  }
}

export function referenceUpdateData(input: JmApplyReferenceBindingInput): Row {
  return {
    revision: input.revision,
    status: 'active',
    source: sourceToRow(input.source),
    processed: processedToRow(input.processed),
    history: historyToRow(input.history),
    updatedByUserId: input.actorUserId,
    updatedAt: input.now,
  }
}

export function referenceCreateData(input: JmApplyReferenceBindingInput): Row {
  return {
    id: input.referenceId,
    taskId: input.taskId,
    ...scopeFields(input.scope),
    role: input.role,
    revision: input.revision,
    status: 'active',
    source: sourceToRow(input.source),
    processed: processedToRow(input.processed),
    history: historyToRow(input.history),
    createdByUserId: input.actorUserId,
    updatedByUserId: input.actorUserId,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

export function referenceUploadCreateData(input: JmCreateReferenceUploadStoreInput): Row {
  return {
    id: input.id,
    taskId: input.taskId,
    ...scopeFields(projectScopeOf(input.scope)),
    role: input.role,
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: BigInt(input.byteSize),
    status: 'pending',
    platformVersionId: null,
    sha256: null,
    createdByUserId: input.createdByUserId,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

export function removedReferenceUpdateData(input: JmRemoveReferenceStoreInput): Row {
  return {
    status: 'removed',
    history: historyToRow(input.history),
    updatedByUserId: input.actorUserId,
    updatedAt: input.now,
  }
}

export function segmentsUpdateData(segments: readonly Record<string, unknown>[], now: Date): Row {
  return {
    segments: [...segments],
    version: { increment: 1 },
    updatedAt: now,
  }
}

export function releaseOutboxInput(
  release: { id: string; platformVersionId: string; holderId: string },
  scope: JmProjectScope,
  now: Date,
): { id: string; scope: JmProjectScope; platformVersionId: string; holderId: string; now: Date } {
  return {
    id: release.id,
    scope,
    platformVersionId: release.platformVersionId,
    holderId: release.holderId,
    now,
  }
}

export function wardrobeRowCreateData(record: JmWardrobeExtractionRecord): Row {
  return {
    id: record.id,
    cacheKey: record.cacheKey,
    taskId: record.taskId,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    projectId: record.projectId,
    userId: record.userId,
    sourceVersionId: record.sourceVersionId,
    sourceSha256: record.sourceSha256,
    cropVersion: record.cropVersion,
    cropRegion: record.cropRegion,
    platformVersionId: record.platformVersionId,
    holderId: record.holderId,
    imageSha256: record.imageSha256,
    byteSize: BigInt(record.byteSize),
    width: record.width,
    height: record.height,
    quality: record.quality,
    executionId: record.executionId,
    extractedAt: new Date(record.extractedAt),
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export function appearanceTaskCreateData(
  task: JmCreateAppearanceCopyStoreInput['task'],
  dbNull: object,
): Row {
  return {
    id: task.id,
    ...scopeFields(projectScopeOf(task.scope)),
    name: task.name,
    kind: task.kind,
    script: task.script,
    scene: task.scene,
    speed: task.speed,
    budget: task.budget,
    feeCurrency: task.feeCurrency ?? null,
    spent: task.spent,
    segments: [...task.segments],
    ...taskTimingData(task as never, dbNull),
    libraryId: task.libraryId,
    libraryName: task.libraryName,
    materialRevision: task.materialRevision,
    roundNumber: task.roundNumber ?? 1,
    roundKey: task.roundKey ?? 'r1',
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters,
    createdByUserId: task.createdByUserId,
    version: 1,
    createdAt: task.now,
    updatedAt: task.now,
  }
}

export function appearanceReferenceCreateData(
  task: JmCreateAppearanceCopyStoreInput['task'],
  reference: JmCreateAppearanceCopyReferenceSeed,
): Row {
  return {
    id: reference.id,
    taskId: task.id,
    ...scopeFields(projectScopeOf(task.scope)),
    role: reference.role,
    revision: reference.revision,
    status: 'active',
    source: sourceToRow(reference.source),
    processed: processedToRow(reference.processed),
    history: historyToRow(reference.history),
    createdByUserId: task.createdByUserId,
    updatedByUserId: task.createdByUserId,
    createdAt: task.now,
    updatedAt: task.now,
  }
}

export function appearanceMediaCreateData(
  task: JmCreateAppearanceCopyStoreInput['task'],
  media: JmCreateAppearanceCopyStoreInput['media'][number],
): Row {
  return {
    id: media.id,
    taskId: task.id,
    ...scopeFields(projectScopeOf(task.scope)),
    role: media.role,
    sourceLibraryId: media.sourceLibraryId,
    sourceLibraryName: media.sourceLibraryName,
    sourceLibraryRevision: media.sourceLibraryRevision,
    platformVersionId: media.platformVersionId,
    holderId: media.holderId,
    fileName: media.fileName,
    contentType: media.contentType,
    byteSize: BigInt(media.byteSize),
    sha256: media.sha256,
    createdAt: task.now,
    updatedAt: task.now,
  }
}

export function appearanceCopyCreateData(input: JmCreateAppearanceCopyStoreInput): Row {
  const task = input.task
  const copy = input.copy
  return {
    id: copy.id,
    sourceTaskId: copy.sourceTaskId,
    targetTaskId: copy.targetTaskId,
    ...scopeFields(projectScopeOf(task.scope)),
    createdByUserId: copy.createdByUserId,
    sourceReferences: copy.sourceReferences,
    targetReferences: copy.targetReferences,
    promptHistory: copy.promptHistory,
    budget: copy.budget,
    segmentMap: copy.segmentMap,
    createdAt: task.now,
    updatedAt: task.now,
  }
}
