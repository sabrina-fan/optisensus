import type {
  AnnotationStatus,
  ConflictResolution,
  EditAnnotationAttachment,
  EditAnnotationRecord,
  EditPatchRecord,
  EditRevisionRecord,
  EditRevisionScope,
  PatchModelTrace,
  PatchPreviewSnapshot,
  PatchStatus,
  RecipePatchDiffEntry,
  RecipePatchOperation,
  RevisionAction,
  RevisionRecipeSnapshot,
} from './types.ts'

type Row = Record<string, unknown>

const ACTIONS: readonly RevisionAction[] = ['initial', 'patch_apply', 'undo']
const PATCH_STATUSES: readonly PatchStatus[] = ['preview', 'applied', 'rejected', 'superseded']
const ANN_STATUSES: readonly AnnotationStatus[] = ['active', 'resolved', 'archived']
const CONFLICTS: readonly ConflictResolution[] = ['switch_to_current', 'keep_historical']

function textOf(row: Row, key: string): string {
  const value = row[key]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`修订记录缺少 ${key}`)
  return value
}

function nullableText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`修订记录 ${key} 无效`)
  return value
}

function intOf(row: Row, key: string): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error(`修订记录缺少 ${key}`)
  return value
}

function nullableInt(row: Row, key: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error(`修订记录 ${key} 无效`)
  return value
}

function isoOf(value: unknown, key: string): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`修订记录缺少 ${key}`)
}

function nullableIso(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return value instanceof Date ? value.toISOString() : typeof value === 'string' ? value : null
}

function enumOf<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T
  throw new Error(`修订记录 ${label} 无效`)
}

function scopeOf(row: Row): EditRevisionScope {
  if (row.workbench !== 'cy') throw new Error('修订记录工作台无效')
  return {
    workspaceId: textOf(row, 'workspaceId'),
    ownerNamespace: textOf(row, 'ownerNamespace'),
    workbench: 'cy',
    projectId: textOf(row, 'projectId'),
  }
}

function scopeCols(scope: EditRevisionScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function annotationRow(record: EditAnnotationRecord): Row {
  return {
    id: record.id,
    ...scopeCols(record.scope),
    editFlowId: record.editFlowId,
    targetRevision: record.targetRevision,
    targetFlowVersion: record.targetFlowVersion,
    targetSnapshotId: record.targetSnapshotId,
    targetSnapshotDigest: record.targetSnapshotDigest,
    body: record.body,
    attachmentsJson: record.attachments,
    historicalOnly: record.historicalOnly,
    conflictResolution: record.conflictResolution,
    status: record.status,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedByUserId: record.updatedByUserId,
    updatedAt: new Date(record.updatedAt),
  }
}

export function annotationRecord(row: Row): EditAnnotationRecord {
  const conflict = nullableText(row, 'conflictResolution')
  return {
    id: textOf(row, 'id'),
    scope: scopeOf(row),
    editFlowId: textOf(row, 'editFlowId'),
    targetRevision: intOf(row, 'targetRevision'),
    targetFlowVersion: intOf(row, 'targetFlowVersion'),
    targetSnapshotId: textOf(row, 'targetSnapshotId'),
    targetSnapshotDigest: textOf(row, 'targetSnapshotDigest'),
    body: typeof row.body === 'string' ? row.body : '',
    attachments: (Array.isArray(row.attachmentsJson)
      ? row.attachmentsJson
      : []) as EditAnnotationAttachment[],
    historicalOnly: Boolean(row.historicalOnly),
    conflictResolution: conflict === null ? null : enumOf(conflict, CONFLICTS, 'conflictResolution'),
    status: enumOf(row.status, ANN_STATUSES, 'status'),
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoOf(row.createdAt, 'createdAt'),
    updatedByUserId: textOf(row, 'updatedByUserId'),
    updatedAt: isoOf(row.updatedAt, 'updatedAt'),
  }
}

export function revisionRow(record: EditRevisionRecord): Row {
  return {
    id: record.id,
    ...scopeCols(record.scope),
    editFlowId: record.editFlowId,
    revision: record.revision,
    parentRevision: record.parentRevision,
    action: record.action,
    sourcePatchId: record.sourcePatchId,
    restoredFromRevision: record.restoredFromRevision,
    flowVersion: record.flowVersion,
    animationSnapshotId: record.animationSnapshotId,
    animationSnapshotDigest: record.animationSnapshotDigest,
    templateId: record.templateId,
    templateVersion: record.templateVersion,
    templateSnapshotHash: record.templateSnapshotHash,
    assetId: record.assetId,
    assetVersionId: record.assetVersionId,
    assetSha256: record.assetSha256,
    assetFileName: record.assetFileName,
    recipeJson: record.recipe,
    summary: record.summary,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

export function revisionRecord(row: Row): EditRevisionRecord {
  return {
    id: textOf(row, 'id'),
    scope: scopeOf(row),
    editFlowId: textOf(row, 'editFlowId'),
    revision: intOf(row, 'revision'),
    parentRevision: nullableInt(row, 'parentRevision'),
    action: enumOf(row.action, ACTIONS, 'action'),
    sourcePatchId: nullableText(row, 'sourcePatchId'),
    restoredFromRevision: nullableInt(row, 'restoredFromRevision'),
    flowVersion: intOf(row, 'flowVersion'),
    animationSnapshotId: textOf(row, 'animationSnapshotId'),
    animationSnapshotDigest: textOf(row, 'animationSnapshotDigest'),
    templateId: textOf(row, 'templateId'),
    templateVersion: intOf(row, 'templateVersion'),
    templateSnapshotHash: textOf(row, 'templateSnapshotHash'),
    assetId: textOf(row, 'assetId'),
    assetVersionId: textOf(row, 'assetVersionId'),
    assetSha256: textOf(row, 'assetSha256'),
    assetFileName: textOf(row, 'assetFileName'),
    recipe: row.recipeJson as RevisionRecipeSnapshot,
    summary: textOf(row, 'summary'),
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoOf(row.createdAt, 'createdAt'),
  }
}

export function patchRow(record: EditPatchRecord): Row {
  return {
    id: record.id,
    ...scopeCols(record.scope),
    editFlowId: record.editFlowId,
    baseRevision: record.baseRevision,
    baseFlowVersion: record.baseFlowVersion,
    baseSnapshotId: record.baseSnapshotId,
    baseSnapshotDigest: record.baseSnapshotDigest,
    templateId: record.templateId,
    templateVersion: record.templateVersion,
    templateSnapshotHash: record.templateSnapshotHash,
    prompt: record.prompt,
    annotationIdsJson: record.annotationIds,
    idempotencyKey: record.idempotencyKey,
    modelProfileKey: record.modelProfileKey,
    modelInvocationJson: record.modelInvocation,
    operationsJson: record.operations,
    diffJson: record.diff,
    previewSnapshotJson: record.previewSnapshot,
    summary: record.summary,
    status: record.status,
    decisionReason: record.decisionReason,
    appliedRevision: record.appliedRevision,
    appliedFlowVersion: record.appliedFlowVersion,
    appliedSnapshotId: record.appliedSnapshotId,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    decidedByUserId: record.decidedByUserId,
    decidedAt: record.decidedAt === null ? null : new Date(record.decidedAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export function patchRecord(row: Row): EditPatchRecord {
  return {
    id: textOf(row, 'id'),
    scope: scopeOf(row),
    editFlowId: textOf(row, 'editFlowId'),
    baseRevision: intOf(row, 'baseRevision'),
    baseFlowVersion: intOf(row, 'baseFlowVersion'),
    baseSnapshotId: textOf(row, 'baseSnapshotId'),
    baseSnapshotDigest: textOf(row, 'baseSnapshotDigest'),
    templateId: textOf(row, 'templateId'),
    templateVersion: intOf(row, 'templateVersion'),
    templateSnapshotHash: textOf(row, 'templateSnapshotHash'),
    prompt: textOf(row, 'prompt'),
    annotationIds: (Array.isArray(row.annotationIdsJson) ? row.annotationIdsJson : []) as string[],
    idempotencyKey: textOf(row, 'idempotencyKey'),
    modelProfileKey: textOf(row, 'modelProfileKey'),
    modelInvocation: row.modelInvocationJson as PatchModelTrace,
    operations: (Array.isArray(row.operationsJson) ? row.operationsJson : []) as RecipePatchOperation[],
    diff: (Array.isArray(row.diffJson) ? row.diffJson : []) as RecipePatchDiffEntry[],
    previewSnapshot: row.previewSnapshotJson as PatchPreviewSnapshot,
    summary: textOf(row, 'summary'),
    status: enumOf(row.status, PATCH_STATUSES, 'status'),
    decisionReason: nullableText(row, 'decisionReason'),
    appliedRevision: nullableInt(row, 'appliedRevision'),
    appliedFlowVersion: nullableInt(row, 'appliedFlowVersion'),
    appliedSnapshotId: nullableText(row, 'appliedSnapshotId'),
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoOf(row.createdAt, 'createdAt'),
    decidedByUserId: nullableText(row, 'decidedByUserId'),
    decidedAt: nullableIso(row.decidedAt),
    updatedAt: isoOf(row.updatedAt, 'updatedAt'),
  }
}
