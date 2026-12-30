import { adminSqlSelect, adminSqlTransaction } from '@optisensus/database'
import {
  taskScope,
  visibility,
  taskConflict,
  missingTask,
  recentScope,
  taskParams,
  type RecentTask,
  type TaskChange,
} from './project-history-tasks.js'
import type { ProjectHistoryHttpScope } from './project-history-context.service.js'
import { withEditActivity } from './edit-approval-removal.js'
import { randomUUID } from 'node:crypto'
import { EditApprovalError } from './edit-approval/errors.js'
import {
  connectGeneratedClient,
  type BusinessTransaction,
  type ConnectedBusinessClient,
} from '@optisensus/database'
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

export type EditApprovalSaveInput = {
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

export type EditApprovalStore = ReturnType<typeof editTasks> & {
  activity<T>(id: string, operation: () => Promise<T>): Promise<T>
  remove(scope: EditApprovalScope, id: string, version: number, userId: string): Promise<void>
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

export async function saveFlowInTransaction(
  tx: BusinessTransaction,
  input: EditApprovalSaveInput,
): Promise<EditApprovalSaveResult> {
  const scope = checkedScope(input.scope)
  if (input.record.scope.workbench !== scope.workbench) throw new Error('审批数据范围无效')
  const record = { ...input.record, scope }

  const where = { ...scopeWhere(scope), removedAt: null, id: record.id }
  const updated = await tx.projectEditApprovalFlow.updateMany({
    where: { ...where, version: input.expectedVersion },
    data: flowUpdateData(record),
  })
  if (updated.count !== 1) {
    const existing = await tx.projectEditApprovalFlow.findFirst({ where, select: { version: true } })
    if (!existing) return { kind: 'not_found' }
    const currentVersion = oldVersionOf(existing)
    if (currentVersion === input.expectedVersion) throw new Error('审批流程未写入')
    return { kind: 'stale', currentVersion }
  }
  const eventRow = await tx.projectEditApprovalEvent.create({
    data: eventRowFor(scope, record.id, input.event),
  })
  return { kind: 'saved', record, event: editApprovalEventRecord(eventRow) } as const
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
        where: { ...scopeWhere(scope), removedAt: null, id: record.id, version: input.expectedVersion },
        data: flowUpdateData(record),
      })
      if (updated.count !== 1) {
        const existing = await tx.projectEditApprovalFlow.findFirst({
          where: { ...scopeWhere(scope), removedAt: null, id: record.id },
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
    activity: (id, operation) => withEditActivity(projectUrl, id, operation),
    remove: (scope, id, version, userId) => removeEdit(client, checkedScope(scope), id, version, userId),
    createFlow: (input) => createFlow(client, input),
    ...visibleFlowQueries(client),
    ...editTasks(client, projectUrl),
    saveFlow: (input) => client.$transaction((tx) => saveFlowInTransaction(tx, input)),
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

async function removeEdit(
  client: ConnectedBusinessClient,
  scope: EditApprovalScope,
  id: string,
  version: number,
  userId: string,
) {
  await client.$transaction(async (tx) => {
    // 同一任务的两次移除串行，第二次按最新可见性返回 404。
    await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtextextended(${id},806))::text)`
    const where = { ...scopeWhere(scope), id, removedAt: null }
    const row = await tx.projectEditApprovalFlow.findFirst({ where })
    if (!row) throw new EditApprovalError('EDIT_APPROVAL_NOT_FOUND', '审批流程不存在或无权访问')
    if (row.version !== version)
      throw new EditApprovalError('EDIT_APPROVAL_VERSION_MISMATCH', '任务已更新，请刷新后再试。')
    const [lock] = await tx.$queryRaw<
      { column1: boolean }[]
    >`VALUES (pg_try_advisory_xact_lock(hashtextextended(${id},805)))`
    if (!lock?.column1) throw new EditApprovalError('EDIT_APPROVAL_BUSY', '任务正在处理，请稍后再试。')
    const saved = await tx.projectEditApprovalFlow.updateMany({
      where: { ...where, version },
      data: { removedAt: new Date(), removedByUserId: userId, version: { increment: 1 } },
    })
    if (!saved.count) throw new EditApprovalError('EDIT_APPROVAL_CONFLICT', '任务已更新，请刷新后再试。')
  })
}

function visibleFlowQueries(
  client: ConnectedBusinessClient,
): Pick<EditApprovalStore, 'listFlows' | 'findFlow' | 'listEvents'> {
  return {
    async listFlows(scope) {
      const rows = await client.projectEditApprovalFlow.findMany({
        where: { ...scopeWhere(checkedScope(scope)), removedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(editApprovalFlowRecord)
    },
    async findFlow(scope, id) {
      const row = await client.projectEditApprovalFlow.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), id, removedAt: null },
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
  }
}

function editTasks(client: ConnectedBusinessClient, url: string) {
  return {
    recentEdits(s: ProjectHistoryHttpScope) {
      return adminSqlSelect<RecentTask>(
        url,
        `SELECT id,'edit' AS kind,stage,NULL::text AS "bookId",version,updated_at AT TIME ZONE 'UTC' AS "updatedAt",task_closed AS closed
 FROM business.project_edit_approval_flows WHERE workspace_id=$1 AND owner_namespace=$2 AND workbench='cy' AND created_by_user_id=$3 AND project_id=$4
 AND (task_closed OR (removed_at IS NULL AND stage='final')) ORDER BY updated_at DESC,id DESC LIMIT 20`,
        recentScope(s),
      )
    },
    changeEdit(change: TaskChange, validate: (record: EditApprovalFlowRecord) => Promise<void>) {
      const { id, scope, action } = change
      return adminSqlTransaction(url, async (query) => {
        const [lock] = (
          await query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,805)) AS idle', [id])
        ).rows
        if (!lock?.idle) taskConflict('任务正在处理，请稍后再试。')
        const where = { ...taskScope(scope), projectId: scope.projectId, id }
        const row = await client.projectEditApprovalFlow.findFirst({ where })
        if (!row) missingTask()
        const next = visibility(change, row)
        if (action === 'reopen') await validate(editApprovalFlowRecord(row))
        const saved = await query(
          `UPDATE business.project_edit_approval_flows SET
 task_closed=$4,removed_at=$5,removed_by_user_id=$6,updated_at=$7
 WHERE id=$1 AND version=$2 AND updated_at=$3 AND task_closed=$8 AND (removed_at IS NOT NULL)=$8`,
          taskParams(change, next),
        )
        if (!saved.rowCount) taskConflict()
        return next.updatedAt
      })
    },
  }
}
