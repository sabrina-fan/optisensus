import type { EditApprovalFlowRecord } from './edit-approval/types.js'
import { animationRenderRow } from './animation-records.js'
import type { AnimationRenderRecord } from './animation/types.js'
import { EditRevisionError } from './edit-revision/errors.js'
import {
  connectGeneratedClient,
  type BusinessTransaction,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  annotationRecord,
  annotationRow,
  patchRecord,
  patchRow,
  revisionRecord,
  revisionRow,
} from './edit-revision/records.js'
import type {
  EditAnnotationRecord,
  EditPatchRecord,
  EditRevisionRecord,
  EditRevisionScope,
} from './edit-revision/types.js'

type Row = Record<string, unknown>

type PublishLayout = (flow: EditApprovalFlowRecord, record: AnimationRenderRecord) => Promise<void>
export type EditRevisionStore = {
  withLayoutLock<T>(digest: string, run: (publish: PublishLayout) => Promise<T>): Promise<T>
  listRevisions(scope: EditRevisionScope, editFlowId: string): Promise<EditRevisionRecord[]>
  createRevision(record: EditRevisionRecord): Promise<EditRevisionRecord>
  listAnnotations(scope: EditRevisionScope, editFlowId: string): Promise<EditAnnotationRecord[]>
  findAnnotation(
    scope: EditRevisionScope,
    editFlowId: string,
    annotationId: string,
  ): Promise<EditAnnotationRecord | null>
  createAnnotation(record: EditAnnotationRecord): Promise<EditAnnotationRecord>
  updateAnnotation(record: EditAnnotationRecord): Promise<EditAnnotationRecord | null>
  listPatches(scope: EditRevisionScope, editFlowId: string): Promise<EditPatchRecord[]>
  findPatch(scope: EditRevisionScope, editFlowId: string, patchId: string): Promise<EditPatchRecord | null>
  findPatchByIdempotency(
    scope: EditRevisionScope,
    editFlowId: string,
    idempotencyKey: string,
  ): Promise<EditPatchRecord | null>
  createPatch(record: EditPatchRecord): Promise<EditPatchRecord>
  updatePatchStatus(input: {
    scope: EditRevisionScope
    editFlowId: string
    patchId: string
    expectedStatus: 'preview' | 'applied'
    data: Partial<{
      status: EditPatchRecord['status']
      decisionReason: string | null
      appliedRevision: number | null
      appliedFlowVersion: number | null
      appliedSnapshotId: string | null
      decidedByUserId: string | null
      decidedAt: string | null
      updatedAt: string
    }>
  }): Promise<boolean>
  supersedeOpenPatches(
    scope: EditRevisionScope,
    editFlowId: string,
    baseRevision: number,
    exceptPatchId: string | null,
    now: string,
  ): Promise<number>
  disconnect(): Promise<void>
}

function checkedScope(scope: EditRevisionScope): EditRevisionScope {
  const valid =
    scope.workbench === 'cy' &&
    scope.workspaceId.length > 0 &&
    scope.ownerNamespace.length > 0 &&
    scope.projectId.length > 0
  if (!valid) throw new Error('修订数据范围无效')
  return scope
}

function scopeWhere(scope: EditRevisionScope, editFlowId: string): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
    editFlowId,
  }
}

function patchUpdateData(data: Parameters<EditRevisionStore['updatePatchStatus']>[0]['data']): Row {
  return {
    ...(data.status === undefined ? {} : { status: data.status }),
    ...(data.decisionReason === undefined ? {} : { decisionReason: data.decisionReason }),
    ...(data.appliedRevision === undefined ? {} : { appliedRevision: data.appliedRevision }),
    ...(data.appliedFlowVersion === undefined ? {} : { appliedFlowVersion: data.appliedFlowVersion }),
    ...(data.appliedSnapshotId === undefined ? {} : { appliedSnapshotId: data.appliedSnapshotId }),
    ...(data.decidedByUserId === undefined ? {} : { decidedByUserId: data.decidedByUserId }),
    ...(data.decidedAt === undefined
      ? {}
      : { decidedAt: data.decidedAt === null ? null : new Date(data.decidedAt) }),
    updatedAt: new Date(data.updatedAt ?? new Date().toISOString()),
  }
}

async function listRevisionsOf(
  client: ConnectedBusinessClient,
  scope: EditRevisionScope,
  editFlowId: string,
): Promise<EditRevisionRecord[]> {
  const rows = await client.projectEditRevision.findMany({
    where: scopeWhere(checkedScope(scope), editFlowId),
    orderBy: [{ revision: 'asc' }],
  })
  return rows.map(revisionRecord)
}

async function updateAnnotationOf(
  client: ConnectedBusinessClient,
  record: EditAnnotationRecord,
): Promise<EditAnnotationRecord | null> {
  const updated = await client.projectEditAnnotation.updateMany({
    where: { ...scopeWhere(checkedScope(record.scope), record.editFlowId), id: record.id },
    data: {
      body: record.body,
      attachmentsJson: record.attachments,
      historicalOnly: record.historicalOnly,
      status: record.status,
      updatedByUserId: record.updatedByUserId,
      updatedAt: new Date(record.updatedAt),
    },
  })
  return updated.count === 1 ? record : null
}

function revisionStoreMethods(client: ConnectedBusinessClient) {
  return {
    listRevisions: (scope: EditRevisionScope, editFlowId: string) =>
      listRevisionsOf(client, scope, editFlowId),
    async createRevision(record: EditRevisionRecord): Promise<EditRevisionRecord> {
      const row = await client.projectEditRevision.create({
        data: revisionRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return revisionRecord(row)
    },
  }
}

function annotationStoreMethods(client: ConnectedBusinessClient) {
  return {
    async listAnnotations(scope: EditRevisionScope, editFlowId: string): Promise<EditAnnotationRecord[]> {
      const rows = await client.projectEditAnnotation.findMany({
        where: scopeWhere(checkedScope(scope), editFlowId),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(annotationRecord)
    },
    async findAnnotation(
      scope: EditRevisionScope,
      editFlowId: string,
      annotationId: string,
    ): Promise<EditAnnotationRecord | null> {
      const row = await client.projectEditAnnotation.findFirst({
        where: { ...scopeWhere(checkedScope(scope), editFlowId), id: annotationId },
      })
      return row ? annotationRecord(row) : null
    },
    async createAnnotation(record: EditAnnotationRecord): Promise<EditAnnotationRecord> {
      const row = await client.projectEditAnnotation.create({
        data: annotationRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return annotationRecord(row)
    },
    updateAnnotation: (record: EditAnnotationRecord) => updateAnnotationOf(client, record),
  }
}

function patchQueryMethods(client: ConnectedBusinessClient) {
  return {
    async listPatches(scope: EditRevisionScope, editFlowId: string): Promise<EditPatchRecord[]> {
      const rows = await client.projectEditPatch.findMany({
        where: scopeWhere(checkedScope(scope), editFlowId),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(patchRecord)
    },
    async findPatch(
      scope: EditRevisionScope,
      editFlowId: string,
      patchId: string,
    ): Promise<EditPatchRecord | null> {
      const row = await client.projectEditPatch.findFirst({
        where: { ...scopeWhere(checkedScope(scope), editFlowId), id: patchId },
      })
      return row ? patchRecord(row) : null
    },
    async findPatchByIdempotency(
      scope: EditRevisionScope,
      editFlowId: string,
      idempotencyKey: string,
    ): Promise<EditPatchRecord | null> {
      const row = await client.projectEditPatch.findFirst({
        where: { ...scopeWhere(checkedScope(scope), editFlowId), idempotencyKey },
      })
      return row ? patchRecord(row) : null
    },
  }
}

function patchWriteMethods(client: ConnectedBusinessClient) {
  return {
    async createPatch(record: EditPatchRecord): Promise<EditPatchRecord> {
      const row = await client.projectEditPatch.create({
        data: patchRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return patchRecord(row)
    },
    async updatePatchStatus(input: Parameters<EditRevisionStore['updatePatchStatus']>[0]): Promise<boolean> {
      const updated = await client.projectEditPatch.updateMany({
        where: {
          ...scopeWhere(checkedScope(input.scope), input.editFlowId),
          id: input.patchId,
          status: input.expectedStatus,
        },
        data: patchUpdateData(input.data),
      })
      return updated.count === 1
    },
    async supersedeOpenPatches(
      scope: EditRevisionScope,
      editFlowId: string,
      baseRevision: number,
      exceptPatchId: string | null,
      now: string,
    ): Promise<number> {
      const where: Row = {
        ...scopeWhere(checkedScope(scope), editFlowId),
        baseRevision,
        status: 'preview',
        ...(exceptPatchId === null ? {} : { id: { not: exceptPatchId } }),
      }
      const updated = await client.projectEditPatch.updateMany({
        where,
        data: { status: 'superseded', decisionReason: '修订已更新，旧预览失效', updatedAt: new Date(now) },
      })
      return updated.count
    },
  }
}

function patchStoreMethods(client: ConnectedBusinessClient) {
  return { ...patchQueryMethods(client), ...patchWriteMethods(client) }
}

export async function connectEditRevisionStore(projectUrl: string): Promise<EditRevisionStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    withLayoutLock<T>(digest: string, run: (publish: PublishLayout) => Promise<T>) {
      const transaction: (
        callback: (tx: BusinessTransaction) => Promise<T>,
        options?: { timeout: number },
      ) => Promise<T> = client.$transaction.bind(client)
      return transaction(
        async (tx) => {
          await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtextextended(${'cy-layout:' + digest},0::bigint))::text)`
          return run((flow, record) => publishLayout(tx, flow, record))
        },
        { timeout: 120_000 },
      )
    },
    ...revisionStoreMethods(client),
    ...annotationStoreMethods(client),
    ...patchStoreMethods(client),
    async disconnect() {
      await client.$disconnect()
    },
  }
}

// 渲染和持有期间允许审批换版。只在正式登记时锁定仍匹配的流程行。
async function publishLayout(
  tx: BusinessTransaction,
  flow: EditApprovalFlowRecord,
  record: AnimationRenderRecord,
) {
  const scope = checkedScope(record.scope)
  const { id: flowId, version } = flow
  const updatedAt = new Date(flow.updatedAt)
  const locked = await tx.projectEditApprovalFlow.updateMany({
    where: {
      ...scope,
      id: flowId,
      removedAt: null,
      stage: 'screenshots',
      screenshotMode: flow.screenshotMode,
      version,
      updatedAt,
      animationSnapshotId: record.snapshotId,
      animationSnapshotDigest: record.snapshotDigest,
    },
    data: { updatedAt },
  })
  if (locked.count !== 1) throw new EditRevisionError('EDIT_REVISION_STALE', '排版已变更，请重新选择方案')
  const paused = await tx.projectEditApprovalCheckpoint.findFirst({
    where: { ...scope, flowId, status: 'active' },
    select: { id: true },
  })
  if (paused) throw new EditRevisionError('EDIT_REVISION_LAYOUT_PAUSED', '任务已暂停，请先继续执行')
  await tx.projectAnimationRender.create({ data: animationRenderRow(record) })
}
