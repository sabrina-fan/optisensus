import { randomUUID } from 'node:crypto'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import {
  editApprovalEventRecord,
  editApprovalEventRow,
  editApprovalFlowRecord,
  editApprovalFlowRow,
} from './edit-approval/records.js'
import type {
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

export type EditApprovalStore = {
  createFlow(input: EditApprovalCreateInput): Promise<{
    record: EditApprovalFlowRecord
    event: EditApprovalEventRecord
  }>
  listFlows(scope: EditApprovalScope): Promise<EditApprovalFlowRecord[]>
  findFlow(scope: EditApprovalScope, id: string): Promise<EditApprovalFlowRecord | null>
  listEvents(scope: EditApprovalScope, flowId: string): Promise<EditApprovalEventRecord[]>
  saveFlow(input: EditApprovalSaveInput): Promise<EditApprovalSaveResult>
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
    async disconnect() {
      await client.$disconnect()
    },
  }
}
