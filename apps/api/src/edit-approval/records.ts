import type {
  CheckpointSelection,
  EditApprovalCheckpointRecord,
  EditApprovalCheckpointStatus,
  EditApprovalEventDraft,
  EditApprovalEventRecord,
  EditApprovalFlowRecord,
  EditApprovalScope,
  EditApprovalStage,
  EditEventStage,
  EditFlowAction,
  EditFlowOutcome,
  EditScreenshotMode,
} from './types.ts'

type Row = Record<string, unknown>

const STAGES: readonly EditApprovalStage[] = ['screenshots', 'sample', 'final']
const EVENT_STAGES: readonly EditEventStage[] = ['flow', 'screenshots', 'sample', 'final']
const ACTIONS: readonly EditFlowAction[] = ['create', 'rechoose', 'revise', 'approve', 'reject', 'revoke']
const OUTCOMES: readonly EditFlowOutcome[] = ['recorded', 'approved', 'rejected', 'revoked']
const MODES: readonly EditScreenshotMode[] = ['layouts', 'reference']

function objectValue(value: unknown, field: string): Row {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Row
  throw new Error(`审批记录缺少 ${field}`)
}

function textValue(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`审批记录缺少 ${field}`)
  return value
}

function optionalText(row: Row, field: string): string | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`审批记录缺少 ${field}`)
  return value
}

function isoValue(value: unknown, field: string): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`审批记录缺少 ${field}`)
}

function optionalIso(row: Row, field: string): string | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  return isoValue(value, field)
}

function integerValue(row: Row, field: string): number {
  const value = row[field]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`审批记录缺少 ${field}`)
  }
  return value
}

function scopeOf(row: Row): EditApprovalScope {
  if (row.workbench !== 'cy') throw new Error('审批记录工作台无效')
  return {
    workspaceId: textValue(row, 'workspaceId'),
    ownerNamespace: textValue(row, 'ownerNamespace'),
    workbench: 'cy',
    projectId: textValue(row, 'projectId'),
  }
}

function scopeColumns(scope: EditApprovalScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function enumValue<T extends string>(value: unknown, allowed: readonly T[], message: string): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T
  throw new Error(message)
}

export function editApprovalFlowRecord(row: Row): EditApprovalFlowRecord {
  const state = objectValue(row.stateJson, 'stateJson') as unknown as EditApprovalFlowRecord['state']
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    animationSnapshotId: textValue(row, 'animationSnapshotId'),
    animationSnapshotDigest: textValue(row, 'animationSnapshotDigest'),
    proposalId: textValue(row, 'proposalId'),
    proposalRevision: integerValue(row, 'proposalRevision'),
    proposalBindingKey: textValue(row, 'proposalBindingKey'),
    screenshotMode: enumValue(row.screenshotMode, MODES, '审批记录模式无效'),
    stage: enumValue(row.stage, STAGES, '审批记录阶段无效'),
    version: integerValue(row, 'version'),
    state,
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt, 'createdAt'),
    updatedByUserId: textValue(row, 'updatedByUserId'),
    updatedAt: isoValue(row.updatedAt, 'updatedAt'),
  }
}

export function editApprovalFlowRow(record: EditApprovalFlowRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    animationSnapshotId: record.animationSnapshotId,
    animationSnapshotDigest: record.animationSnapshotDigest,
    proposalId: record.proposalId,
    proposalRevision: record.proposalRevision,
    proposalBindingKey: record.proposalBindingKey,
    screenshotMode: record.screenshotMode,
    stage: record.stage,
    version: record.version,
    stateJson: record.state,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedByUserId: record.updatedByUserId,
    updatedAt: new Date(record.updatedAt),
  }
}

export type EditApprovalEventIdentity = {
  id: string
  scope: EditApprovalScope
  flowId: string
}

export function editApprovalEventRecord(row: Row): EditApprovalEventRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    flowId: textValue(row, 'flowId'),
    flowVersion: integerValue(row, 'flowVersion'),
    stage: enumValue(row.stage, EVENT_STAGES, '审批事件阶段无效'),
    action: enumValue(row.action, ACTIONS, '审批事件动作无效'),
    outcome: enumValue(row.outcome, OUTCOMES, '审批事件结果无效'),
    actorUserId: textValue(row, 'actorUserId'),
    reason: optionalText(row, 'reason'),
    snapshotDigest: optionalText(row, 'snapshotDigest'),
    sampleRenderId: optionalText(row, 'sampleRenderId'),
    finalRenderId: optionalText(row, 'finalRenderId'),
    detail: objectValue(row.detailJson, 'detailJson'),
    createdAt: isoValue(row.createdAt, 'createdAt'),
  }
}

export function editApprovalEventRow(
  identity: EditApprovalEventIdentity,
  draft: EditApprovalEventDraft,
): Row {
  return {
    id: identity.id,
    ...scopeColumns(identity.scope),
    flowId: identity.flowId,
    flowVersion: draft.flowVersion,
    stage: draft.stage,
    action: draft.action,
    outcome: draft.outcome,
    actorUserId: draft.actorUserId,
    reason: draft.reason,
    snapshotDigest: draft.snapshotDigest,
    sampleRenderId: draft.sampleRenderId,
    finalRenderId: draft.finalRenderId,
    detailJson: draft.detail,
    createdAt: new Date(draft.createdAt),
  }
}

const CHECKPOINT_STATUSES: readonly EditApprovalCheckpointStatus[] = ['active', 'consumed', 'superseded']

function checkpointSelectionOf(value: unknown): CheckpointSelection | null {
  if (value === null || value === undefined) return null
  const row = objectValue(value, 'selectionJson')
  const result: CheckpointSelection = {}
  if (row.slot !== undefined) {
    result.slot = enumValue(row.slot, ['A', 'B', 'C'] as const, '检查点排版选择无效')
  }
  if (row.frameIndices !== undefined) {
    if (!Array.isArray(row.frameIndices)) throw new Error('检查点关键帧选择无效')
    const indices = row.frameIndices.map((entry) => {
      if (typeof entry !== 'number' || !Number.isSafeInteger(entry) || entry < 0) {
        throw new Error('检查点关键帧选择无效')
      }
      return entry
    })
    result.frameIndices = indices
  }
  return result
}

export function editApprovalCheckpointRecord(row: Row): EditApprovalCheckpointRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    flowId: textValue(row, 'flowId'),
    flowVersion: integerValue(row, 'flowVersion'),
    stage: enumValue(row.stage, STAGES, '检查点阶段无效'),
    targetStage: enumValue(row.targetStage, STAGES, '检查点目标阶段无效'),
    selection: checkpointSelectionOf(row.selectionJson),
    stateDigest: textValue(row, 'stateDigest'),
    status: enumValue(row.status, CHECKPOINT_STATUSES, '检查点状态无效'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt, 'createdAt'),
    consumedByUserId: optionalText(row, 'consumedByUserId'),
    consumedAt: optionalIso(row, 'consumedAt'),
    consumedFlowVersion: optionalInteger(row, 'consumedFlowVersion'),
    resumeCount: integerValue(row, 'resumeCount'),
    updatedAt: isoValue(row.updatedAt, 'updatedAt'),
  }
}

function optionalInteger(row: Row, field: string): number | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`审批记录缺少 ${field}`)
  }
  return value
}

export function editApprovalCheckpointCreateRow(record: EditApprovalCheckpointRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    flowId: record.flowId,
    flowVersion: record.flowVersion,
    stage: record.stage,
    targetStage: record.targetStage,
    selectionJson: record.selection,
    stateDigest: record.stateDigest,
    status: record.status,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    consumedByUserId: record.consumedByUserId,
    consumedAt: record.consumedAt === null ? null : new Date(record.consumedAt),
    consumedFlowVersion: record.consumedFlowVersion,
    resumeCount: record.resumeCount,
    updatedAt: new Date(record.updatedAt),
  }
}
