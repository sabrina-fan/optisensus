import { randomUUID } from 'node:crypto'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import {
  editApprovalCheckpointCreateRow,
  editApprovalCheckpointRecord,
  editApprovalEventRecord,
  editApprovalEventRow,
  editApprovalFlowRecord,
  editApprovalFlowRow,
} from './edit-approval/records.js'
import type {
  CheckpointSelection,
  EditApprovalCheckpointRecord,
  EditApprovalEventDraft,
  EditApprovalEventRecord,
  EditApprovalFlowRecord,
  EditApprovalScope,
} from './edit-approval/types.js'

type Row = Record<string, unknown>

type EditApprovalCreateInput = {
  record: EditApprovalFlowRecord
  event: EditApprovalEventDraft
}

type EditApprovalSaveInput = {
  scope: EditApprovalScope
  expectedVersion: number
  record: EditApprovalFlowRecord
  event: EditApprovalEventDraft
}

type EditApprovalSaveResult =
  | { kind: 'saved'; record: EditApprovalFlowRecord; event: EditApprovalEventRecord }
  | { kind: 'stale'; currentVersion: number }
  | { kind: 'not_found' }

type EditApprovalResumeInput = {
  scope: EditApprovalScope
  expectedVersion: number
  record: EditApprovalFlowRecord
  events: EditApprovalEventDraft[]
  checkpoint: {
    id: string
    consumedByUserId: string
    consumedAt: string
    updatedAt: string
  }
}

type EditApprovalResumeResult =
  | { kind: 'saved'; record: EditApprovalFlowRecord; events: EditApprovalEventRecord[] }
  | { kind: 'stale'; currentVersion: number }
  | { kind: 'not_found' }
  | { kind: 'checkpoint_conflict' }

type EditApprovalCheckpointUpdate = {
  scope: EditApprovalScope
  id: string
  targetStage: EditApprovalFlowRecord['stage']
  selection: CheckpointSelection | null
  stateDigest: string
  updatedAt: string
}

export type EditApprovalStore = {
  createFlow(input: EditApprovalCreateInput): Promise<{
    record: EditApprovalFlowRecord
    event: EditApprovalEventRecord
  }>
  listFlows(scope: EditApprovalScope): Promise<EditApprovalFlowRecord[]>
  findFlow(scope: EditApprovalScope, id: string): Promise<EditApprovalFlowRecord | null>
  listEvents(scope: EditApprovalScope, flowId: string): Promise<EditApprovalEventRecord[]>
  saveFlow(input: EditApprovalSaveInput): Promise<EditApprovalSaveResult>
  findActiveCheckpoint(scope: EditApprovalScope, flowId: string): Promise<EditApprovalCheckpointRecord | null>
  findCheckpoint(
    scope: EditApprovalScope,
    flowId: string,
    checkpointId: string,
  ): Promise<EditApprovalCheckpointRecord | null>
  findLatestConsumedCheckpoint(
    scope: EditApprovalScope,
    flowId: string,
  ): Promise<EditApprovalCheckpointRecord | null>
  createCheckpoint(record: EditApprovalCheckpointRecord): Promise<EditApprovalCheckpointRecord>
  updateActiveCheckpoint(input: EditApprovalCheckpointUpdate): Promise<EditApprovalCheckpointRecord | null>
  resumeFlow(input: EditApprovalResumeInput): Promise<EditApprovalResumeResult>
  disconnect(): Promise<void>
}

function checkedScope(scope: EditApprovalScope): EditApprovalScope {
  const valid =
    scope.workbench === 'cy' &&
    scope.workspaceId.length > 0 &&
    scope.ownerNamespace.length > 0 &&
    scope.projectId.length > 0
  if (!valid) throw new Error('审批数据范围无效')
  return scope
}

function scopeWhere(scope: EditApprovalScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function eventRowFor(scope: EditApprovalScope, flowId: string, draft: EditApprovalEventDraft): Row {
  return editApprovalEventRow({ id: `ede_${randomUUID()}`, scope: checkedScope(scope), flowId }, draft)
}

function flowUpdateData(record: EditApprovalFlowRecord): Row {
  return {
    animationSnapshotId: record.animationSnapshotId,
    animationSnapshotDigest: record.animationSnapshotDigest,
    proposalId: record.proposalId,
    proposalRevision: record.proposalRevision,
    proposalBindingKey: record.proposalBindingKey,
    screenshotMode: record.screenshotMode,
    stage: record.stage,
    version: record.version,
    stateJson: record.state,
    updatedByUserId: record.updatedByUserId,
    updatedAt: new Date(record.updatedAt),
  }
}

function oldVersionOf(row: Row): number {
  const version = row.version
  return typeof version === 'number' && Number.isSafeInteger(version) ? version : 0
}

async function createFlow(
  client: ConnectedBusinessClient,
  input: EditApprovalCreateInput,
): Promise<{ record: EditApprovalFlowRecord; event: EditApprovalEventRecord }> {
  const record = { ...input.record, scope: checkedScope(input.record.scope) }
  const created = await client.$transaction(async (tx) => {
    const flowRow = await tx.projectEditApprovalFlow.create({ data: editApprovalFlowRow(record) })
    const eventRow = await tx.projectEditApprovalEvent.create({
      data: eventRowFor(record.scope, record.id, input.event),
    })
    return { flowRow, eventRow }
  })
  return {
    record: editApprovalFlowRecord(created.flowRow),
    event: editApprovalEventRecord(created.eventRow),
  }
}

async function saveFlow(
  client: ConnectedBusinessClient,
  input: EditApprovalSaveInput,
): Promise<EditApprovalSaveResult> {
  const scope = checkedScope(input.scope)
  if (input.record.scope.workbench !== scope.workbench) throw new Error('审批数据范围无效')
  const record = { ...input.record, scope }
  const outcome = await client.$transaction(async (tx) => {
    const updated = await tx.projectEditApprovalFlow.updateMany({
      where: { ...scopeWhere(scope), id: record.id, version: input.expectedVersion },
      data: flowUpdateData(record),
    })
    if (updated.count !== 1) {
      const existing = await tx.projectEditApprovalFlow.findFirst({
        where: { ...scopeWhere(scope), id: record.id },
      })
      return existing
        ? ({ kind: 'stale', currentVersion: oldVersionOf(existing) } as const)
        : ({ kind: 'not_found' } as const)
    }
    const eventRow = await tx.projectEditApprovalEvent.create({
      data: eventRowFor(scope, record.id, input.event),
    })
    return { kind: 'saved', record, event: editApprovalEventRecord(eventRow) } as const
  })
  return outcome
}

class CheckpointConflictError extends Error {
  override readonly name = 'CheckpointConflictError'
}

async function resumeFlow(
  client: ConnectedBusinessClient,
  input: EditApprovalResumeInput,
): Promise<EditApprovalResumeResult> {
  const scope = checkedScope(input.scope)
  if (input.record.scope.workbench !== scope.workbench) throw new Error('审批数据范围无效')
  const record = { ...input.record, scope }
  try {
    const outcome = await client.$transaction(async (tx) => {
      const updated = await tx.projectEditApprovalFlow.updateMany({
        where: { ...scopeWhere(scope), id: record.id, version: input.expectedVersion },
        data: flowUpdateData(record),
      })
      if (updated.count !== 1) {
        const existing = await tx.projectEditApprovalFlow.findFirst({
          where: { ...scopeWhere(scope), id: record.id },
        })
        return existing
          ? ({ kind: 'stale', currentVersion: oldVersionOf(existing) } as const)
          : ({ kind: 'not_found' } as const)
      }
      const eventRows: EditApprovalEventRecord[] = []
      for (const draft of input.events) {
        const row = await tx.projectEditApprovalEvent.create({
          data: eventRowFor(scope, record.id, draft),
        })
        eventRows.push(editApprovalEventRecord(row))
      }
      const checkpointRows = await tx.projectEditApprovalCheckpoint.updateMany({
        where: {
          ...scopeWhere(scope),
          id: input.checkpoint.id,
          flowId: record.id,
          status: 'active',
        },
        data: {
          status: 'consumed',
          consumedByUserId: input.checkpoint.consumedByUserId,
          consumedAt: new Date(input.checkpoint.consumedAt),
          consumedFlowVersion: record.version,
          resumeCount: { increment: 1 },
          updatedAt: new Date(input.checkpoint.updatedAt),
        },
      })
      if (checkpointRows.count !== 1) throw new CheckpointConflictError()
      return { kind: 'saved', record, events: eventRows } as const
    })
    return outcome
  } catch (error) {
    if (error instanceof CheckpointConflictError) return { kind: 'checkpoint_conflict' }
    throw error
  }
}

function checkpointScopeWhere(scope: EditApprovalScope, flowId: string): Row {
  return { ...scopeWhere(checkedScope(scope)), flowId }
}

async function updateActiveCheckpoint(
  client: ConnectedBusinessClient,
  input: EditApprovalCheckpointUpdate,
): Promise<EditApprovalCheckpointRecord | null> {
  const scope = checkedScope(input.scope)
  const updated = await client.projectEditApprovalCheckpoint.updateMany({
    where: { ...scopeWhere(scope), id: input.id, status: 'active' },
    data: {
      targetStage: input.targetStage,
      selectionJson: input.selection,
      stateDigest: input.stateDigest,
      updatedAt: new Date(input.updatedAt),
    },
  })
  if (updated.count !== 1) return null
  const row = await client.projectEditApprovalCheckpoint.findFirst({
    where: { ...scopeWhere(scope), id: input.id },
  })
  return row ? editApprovalCheckpointRecord(row) : null
}

export async function connectEditApprovalStore(projectUrl: string): Promise<EditApprovalStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    createFlow: (input) => createFlow(client, input),
    async listFlows(scope) {
      const rows = await client.projectEditApprovalFlow.findMany({
        where: scopeWhere(checkedScope(scope)),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(editApprovalFlowRecord)
    },
    async findFlow(scope, id) {
      const row = await client.projectEditApprovalFlow.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), id },
      })
      return row ? editApprovalFlowRecord(row) : null
    },
    async listEvents(scope, flowId) {
      const rows = await client.projectEditApprovalEvent.findMany({
        where: { ...scopeWhere(checkedScope(scope)), flowId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(editApprovalEventRecord)
    },
    saveFlow: (input) => saveFlow(client, input),
    async findActiveCheckpoint(scope, flowId) {
      const row = await client.projectEditApprovalCheckpoint.findFirst({
        where: { ...checkpointScopeWhere(scope, flowId), status: 'active' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      return row ? editApprovalCheckpointRecord(row) : null
    },
    async findCheckpoint(scope, flowId, checkpointId) {
      const row = await client.projectEditApprovalCheckpoint.findFirst({
        where: { ...checkpointScopeWhere(scope, flowId), id: checkpointId },
      })
      return row ? editApprovalCheckpointRecord(row) : null
    },
    async findLatestConsumedCheckpoint(scope, flowId) {
      const row = await client.projectEditApprovalCheckpoint.findFirst({
        where: { ...checkpointScopeWhere(scope, flowId), status: 'consumed' },
        orderBy: [{ consumedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      })
      return row ? editApprovalCheckpointRecord(row) : null
    },
    async createCheckpoint(record) {
      const scoped = { ...record, scope: checkedScope(record.scope) }
      const row = await client.projectEditApprovalCheckpoint.create({
        data: editApprovalCheckpointCreateRow(scoped),
      })
      return editApprovalCheckpointRecord(row)
    },
    updateActiveCheckpoint: (input) => updateActiveCheckpoint(client, input),
    resumeFlow: (input) => resumeFlow(client, input),
    async disconnect() {
      await client.$disconnect()
    },
  }
}
