import type {
  ModelInvocationTrace,
  ProposalContent,
  ProposalHistoryEntry,
  ProposalRecord,
  ProposalSource,
  ReferenceAnalysisRecord,
  ReferenceFrame,
  ReferenceScope,
  ReferenceSource,
  ReferenceState,
  ReferenceStateKind,
} from './types.ts'

type Row = Record<string, unknown>

function objectValue(value: unknown, field: string): Row {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Row
  throw new Error(`参考片记录缺少 ${field}`)
}

function textValue(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`参考片记录缺少 ${field}`)
  return value
}

function optionalText(row: Row, field: string): string | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`参考片记录缺少 ${field}`)
  return value
}

function isoValue(value: unknown, field: string): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error(`参考片记录缺少 ${field}`)
}

function numberValue(row: Row, field: string): number {
  const value = row[field]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`参考片记录缺少 ${field}`)
  }
  return value
}

function scopeOf(row: Row): ReferenceScope {
  if (row.workbench !== 'cy') throw new Error('参考片记录工作台无效')
  return {
    workspaceId: textValue(row, 'workspaceId'),
    ownerNamespace: textValue(row, 'ownerNamespace'),
    workbench: 'cy',
    projectId: textValue(row, 'projectId'),
  }
}

function scopeColumns(scope: ReferenceScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

export function referenceAnalysisRecord(row: Row): ReferenceAnalysisRecord {
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    requestKey: textValue(row, 'requestKey'),
    bindingKey: textValue(row, 'bindingKey'),
    source: objectValue(row.sourceJson, 'sourceJson') as unknown as ReferenceSource,
    interval: {
      // 旧表只保存区间端点，按持久化的采样计划恢复提案模式。
      ...(Array.isArray(row.framesJson) && row.framesJson.length === 5
        ? { sampling: 'proposal' as const }
        : {}),
      startSeconds: numberValue(row, 'intervalStart'),
      endSeconds: numberValue(row, 'intervalEnd'),
    },
    probe: objectValue(row.probeJson, 'probeJson') as unknown as ReferenceAnalysisRecord['probe'],
    frames: row.framesJson as unknown as ReferenceFrame[],
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt, 'createdAt'),
  }
}

export function referenceAnalysisRow(record: ReferenceAnalysisRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    requestKey: record.requestKey,
    bindingKey: record.bindingKey,
    sourceJson: record.source,
    intervalStart: record.interval.startSeconds,
    intervalEnd: record.interval.endSeconds,
    probeJson: record.probe,
    framesJson: record.frames,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

export function proposalRecord(row: Row): ProposalRecord {
  const kind = row.kind
  if (kind !== 'reference' && kind !== 'layouts') throw new Error('风格提案类型无效')
  const revision = numberValue(row, 'revision')
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('风格提案修订号无效')
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    kind,
    analysisId: optionalText(row, 'analysisId'),
    bindingKey: textValue(row, 'bindingKey'),
    requestKey: textValue(row, 'requestKey'),
    source: objectValue(row.sourceJson, 'sourceJson') as unknown as ProposalSource,
    profileKey: optionalText(row, 'profileKey'),
    invocation: objectValue(row.modelInvocationJson, 'modelInvocationJson') as unknown as
      | ModelInvocationTrace
      | { status: 'not_invoked' },
    content: objectValue(row.contentJson, 'contentJson') as unknown as ProposalContent,
    originalContent: objectValue(
      row.originalContentJson,
      'originalContentJson',
    ) as unknown as ProposalContent,
    history: row.historyJson as unknown as ProposalHistoryEntry[],
    revision,
    editedByUserId: optionalText(row, 'editedByUserId'),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt, 'createdAt'),
    updatedAt: isoValue(row.updatedAt, 'updatedAt'),
  }
}

export function proposalRow(record: ProposalRecord): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    kind: record.kind,
    analysisId: record.analysisId,
    bindingKey: record.bindingKey,
    requestKey: record.requestKey,
    sourceJson: record.source,
    profileKey: record.profileKey,
    modelInvocationJson: record.invocation,
    contentJson: record.content,
    originalContentJson: record.originalContent,
    historyJson: record.history,
    revision: record.revision,
    editedByUserId: record.editedByUserId,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

export function stateRecord(row: Row): ReferenceState {
  const kind = row.kind
  if (kind !== 'no-reference' && kind !== 'reference') throw new Error('参考片状态类型无效')
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    kind: kind as ReferenceStateKind,
    bindingKey: textValue(row, 'bindingKey'),
    detail: objectValue(row.stateJson, 'stateJson') as unknown as ReferenceState['detail'],
    activeProposalId: optionalText(row, 'activeProposalId'),
    updatedByUserId: textValue(row, 'updatedByUserId'),
    createdAt: isoValue(row.createdAt, 'createdAt'),
    updatedAt: isoValue(row.updatedAt, 'updatedAt'),
  }
}

export function stateRow(record: ReferenceState): Row {
  return {
    id: record.id,
    ...scopeColumns(record.scope),
    kind: record.kind,
    bindingKey: record.bindingKey,
    stateJson: record.detail,
    activeProposalId: record.activeProposalId,
    updatedByUserId: record.updatedByUserId,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}
