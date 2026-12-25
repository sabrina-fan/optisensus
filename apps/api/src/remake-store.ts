import {
  businessDbNull,
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  frameData,
  referenceData,
  scopeWhere,
  toFrameRecord,
  toReferenceRecord,
  type RemakeFramePatch,
  type RemakeFrameRecord,
  type RemakeReferenceRecord,
  type RemakeScope,
  type Row,
} from './remake-store-records.js'

export type {
  RemakeFramePatch,
  RemakeFrameRecord,
  RemakeReferenceRecord,
  RemakeScope,
} from './remake-store-records.js'

export type RemakeStore = {
  findReference(scope: RemakeScope, referenceId: string): Promise<RemakeReferenceRecord | null>
  findReferenceBySource(
    scope: RemakeScope,
    assetId: string,
    sourceVersionId: string,
  ): Promise<RemakeReferenceRecord | null>
  listReferences(scope: RemakeScope): Promise<RemakeReferenceRecord[]>
  createReference(
    record: RemakeReferenceRecord,
  ): Promise<{ readonly record: RemakeReferenceRecord; readonly created: boolean }>
  findFrame(scope: RemakeScope, referenceId: string, frameId: string): Promise<RemakeFrameRecord | null>
  findFrameByRequestKey(
    scope: RemakeScope,
    referenceId: string,
    requestKey: string,
  ): Promise<RemakeFrameRecord | null>
  findFrameByTaskId(scope: RemakeScope, taskId: string): Promise<RemakeFrameRecord | null>
  listFrames(scope: RemakeScope, referenceId: string): Promise<RemakeFrameRecord[]>
  createFrame(
    record: RemakeFrameRecord,
  ): Promise<{ readonly record: RemakeFrameRecord; readonly created: boolean }>
  updatePendingFrame(
    scope: RemakeScope,
    referenceId: string,
    frameId: string,
    patch: RemakeFramePatch,
    now: Date,
  ): Promise<RemakeFrameRecord | null>
  disconnect(): Promise<void>
}

async function findReferenceRow(
  client: ConnectedBusinessClient | BusinessModels,
  scope: RemakeScope,
  referenceId: string,
): Promise<Row | null> {
  return (await client.remakeReference.findFirst({
    where: { id: referenceId, ...scopeWhere(scope) },
  })) as Row | null
}

async function findFrameRow(
  client: ConnectedBusinessClient | BusinessModels,
  scope: RemakeScope,
  referenceId: string,
  frameId: string,
): Promise<Row | null> {
  return (await client.remakeFrameBase.findFirst({
    where: { id: frameId, referenceId, ...scopeWhere(scope) },
  })) as Row | null
}

type StoreContext = {
  readonly client: ConnectedBusinessClient
  readonly dbNull: object
}

type ReferenceOperations = Pick<
  RemakeStore,
  'findReference' | 'findReferenceBySource' | 'listReferences' | 'createReference'
>
type FrameOperations = Pick<
  RemakeStore,
  | 'findFrame'
  | 'findFrameByRequestKey'
  | 'findFrameByTaskId'
  | 'listFrames'
  | 'createFrame'
  | 'updatePendingFrame'
>
type FrameTarget = {
  readonly scope: RemakeScope
  readonly referenceId: string
  readonly frameId: string
}

function optionalReference(row: Row | null): RemakeReferenceRecord | null {
  return row === null ? null : toReferenceRecord(row)
}

function optionalFrame(row: Row | null): RemakeFrameRecord | null {
  return row === null ? null : toFrameRecord(row)
}

async function findReferenceRecord(
  ctx: StoreContext,
  scope: RemakeScope,
  referenceId: string,
): Promise<RemakeReferenceRecord | null> {
  return optionalReference(await findReferenceRow(ctx.client, scope, referenceId))
}

async function findReferenceBySourceRecord(
  ctx: StoreContext,
  scope: RemakeScope,
  assetId: string,
  sourceVersionId: string,
): Promise<RemakeReferenceRecord | null> {
  const row = (await ctx.client.remakeReference.findFirst({
    where: { assetId, sourceVersionId, ...scopeWhere(scope) },
  })) as Row | null
  return optionalReference(row)
}

async function listReferenceRecords(ctx: StoreContext, scope: RemakeScope): Promise<RemakeReferenceRecord[]> {
  const rows = (await ctx.client.remakeReference.findMany({
    where: scopeWhere(scope),
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })) as Row[]
  return rows.map(toReferenceRecord)
}

async function createReferenceRecord(
  ctx: StoreContext,
  record: RemakeReferenceRecord,
): Promise<{ readonly record: RemakeReferenceRecord; readonly created: boolean }> {
  const where = {
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    projectId: record.projectId,
    assetId: record.assetId,
    sourceVersionId: record.sourceVersionId,
  }
  const existing = (await ctx.client.remakeReference.findFirst({ where })) as Row | null
  if (existing !== null) return { record: toReferenceRecord(existing), created: false }
  try {
    const row = (await ctx.client.remakeReference.create({ data: referenceData(record) })) as Row
    return { record: toReferenceRecord(row), created: true }
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'P2002') throw error
    const raced = (await ctx.client.remakeReference.findFirst({ where })) as Row | null
    if (raced === null) throw error
    return { record: toReferenceRecord(raced), created: false }
  }
}

async function findFrameRecord(
  ctx: StoreContext,
  scope: RemakeScope,
  referenceId: string,
  frameId: string,
): Promise<RemakeFrameRecord | null> {
  return optionalFrame(await findFrameRow(ctx.client, scope, referenceId, frameId))
}

async function findFrameByRequestKeyRecord(
  ctx: StoreContext,
  scope: RemakeScope,
  referenceId: string,
  requestKey: string,
): Promise<RemakeFrameRecord | null> {
  const row = (await ctx.client.remakeFrameBase.findFirst({
    where: { referenceId, requestKey, ...scopeWhere(scope) },
  })) as Row | null
  return optionalFrame(row)
}

async function findFrameByTaskIdRecord(
  ctx: StoreContext,
  scope: RemakeScope,
  taskId: string,
): Promise<RemakeFrameRecord | null> {
  const row = (await ctx.client.remakeFrameBase.findFirst({
    where: { taskId, ...scopeWhere(scope) },
  })) as Row | null
  return optionalFrame(row)
}

async function listFrameRecords(
  ctx: StoreContext,
  scope: RemakeScope,
  referenceId: string,
): Promise<RemakeFrameRecord[]> {
  const rows = (await ctx.client.remakeFrameBase.findMany({
    where: { referenceId, ...scopeWhere(scope) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })) as Row[]
  return rows.map(toFrameRecord)
}

async function createFrameRecord(
  ctx: StoreContext,
  record: RemakeFrameRecord,
): Promise<{ readonly record: RemakeFrameRecord; readonly created: boolean }> {
  const where = {
    referenceId: record.referenceId,
    requestKey: record.requestKey,
    ...scopeWhere(record),
  }
  const existing = (await ctx.client.remakeFrameBase.findFirst({ where })) as Row | null
  if (existing !== null) return { record: toFrameRecord(existing), created: false }
  try {
    const row = (await ctx.client.remakeFrameBase.create({
      data: frameData(record, ctx.dbNull),
    })) as Row
    return { record: toFrameRecord(row), created: true }
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'P2002') throw error
    const raced = (await ctx.client.remakeFrameBase.findFirst({ where })) as Row | null
    if (raced === null) throw error
    return { record: toFrameRecord(raced), created: false }
  }
}

async function updatePendingFrameRecord(
  ctx: StoreContext,
  target: FrameTarget,
  patch: RemakeFramePatch,
  now: Date,
): Promise<RemakeFrameRecord | null> {
  const updated = await ctx.client.remakeFrameBase.updateMany({
    where: {
      id: target.frameId,
      referenceId: target.referenceId,
      ...scopeWhere(target.scope),
      status: 'pending',
    },
    data: {
      status: patch.status,
      taskStatus: patch.taskStatus,
      executionId: patch.executionId,
      usageId: patch.usageId,
      resultJson: patch.resultJson === null ? ctx.dbNull : patch.resultJson,
      errorJson: patch.errorJson === null ? ctx.dbNull : patch.errorJson,
      verifiedAt: patch.verifiedAt === null ? null : new Date(patch.verifiedAt),
      updatedAt: now,
    },
  })
  if (updated.count === 0) {
    return findFrameRecord(ctx, target.scope, target.referenceId, target.frameId)
  }
  return findFrameRecord(ctx, target.scope, target.referenceId, target.frameId)
}

function referenceOperations(ctx: StoreContext): ReferenceOperations {
  return {
    findReference: (scope, referenceId) => findReferenceRecord(ctx, scope, referenceId),
    findReferenceBySource: (scope, assetId, sourceVersionId) =>
      findReferenceBySourceRecord(ctx, scope, assetId, sourceVersionId),
    listReferences: (scope) => listReferenceRecords(ctx, scope),
    createReference: (record) => createReferenceRecord(ctx, record),
  }
}

function frameOperations(ctx: StoreContext): FrameOperations {
  return {
    findFrame: (scope, referenceId, frameId) => findFrameRecord(ctx, scope, referenceId, frameId),
    findFrameByRequestKey: (scope, referenceId, requestKey) =>
      findFrameByRequestKeyRecord(ctx, scope, referenceId, requestKey),
    findFrameByTaskId: (scope, taskId) => findFrameByTaskIdRecord(ctx, scope, taskId),
    listFrames: (scope, referenceId) => listFrameRecords(ctx, scope, referenceId),
    createFrame: (record) => createFrameRecord(ctx, record),
    updatePendingFrame: (scope, referenceId, frameId, patch, now) =>
      updatePendingFrameRecord(ctx, { scope, referenceId, frameId }, patch, now),
  }
}

function operations(client: ConnectedBusinessClient, dbNull: object): RemakeStore {
  const ctx: StoreContext = { client, dbNull }
  return {
    ...referenceOperations(ctx),
    ...frameOperations(ctx),
    disconnect: () => client.$disconnect(),
  }
}

export async function connectRemakeStore(canvasUrl: string): Promise<RemakeStore> {
  const client = await connectGeneratedClient('business', canvasUrl)
  const dbNull = await businessDbNull()
  return operations(client, dbNull)
}
