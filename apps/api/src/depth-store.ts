import {
  businessDbNull,
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  artifactData,
  jobData,
  toArtifactRecord,
  toCanvasRecord,
  toJobRecord,
  type Row,
} from './depth-store-records.js'
import { DepthLeaseLost, depthOutboxOperations, markOutboxDoneInTx } from './depth-store-outbox.js'
import type {
  DepthArtifactRecord,
  DepthCanvasRecord,
  DepthCompleteInput,
  DepthCompleteOutcome,
  DepthJobRecord,
  DepthPendingPatch,
  DepthScope,
  DepthStore,
} from './depth-store-types.js'

export type { DepthStore } from './depth-store-types.js'

type StoreContext = {
  readonly client: ConnectedBusinessClient
  readonly dbNull: object
}

class CanvasConflict extends Error {
  constructor() {
    super('canvas_conflict')
  }
}

function scopeWhere(scope: DepthScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function artifactWhere(scope: DepthScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: scope.projectId,
  }
}

function canvasWhere(scope: DepthScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

function jobWhere(scope: DepthScope, jobId: string): Row {
  return { id: jobId, ...scopeWhere(scope) }
}

async function findJobRow(client: BusinessModels, scope: DepthScope, jobId: string): Promise<Row | null> {
  return (await client.depthJob.findFirst({ where: jobWhere(scope, jobId) })) as Row | null
}

async function findJobByKeyRow(
  client: BusinessModels,
  scope: DepthScope,
  idempotencyKey: string,
): Promise<Row | null> {
  return (await client.depthJob.findFirst({
    where: { ...scopeWhere(scope), idempotencyKey },
  })) as Row | null
}

async function findJobRecord(
  ctx: StoreContext,
  scope: DepthScope,
  jobId: string,
): Promise<DepthJobRecord | null> {
  const row = await findJobRow(ctx.client, scope, jobId)
  return row === null ? null : toJobRecord(row)
}

async function findJobByKeyRecord(
  ctx: StoreContext,
  scope: DepthScope,
  idempotencyKey: string,
): Promise<DepthJobRecord | null> {
  const row = await findJobByKeyRow(ctx.client, scope, idempotencyKey)
  return row === null ? null : toJobRecord(row)
}

async function listJobRecords(ctx: StoreContext, scope: DepthScope): Promise<DepthJobRecord[]> {
  const rows = (await ctx.client.depthJob.findMany({
    where: scopeWhere(scope),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })) as Row[]
  return rows.map(toJobRecord)
}

async function createJobRecord(
  ctx: StoreContext,
  record: DepthJobRecord,
): Promise<{ record: DepthJobRecord; created: boolean }> {
  const existing = await findJobByKeyRecord(
    ctx,
    {
      workspaceId: record.workspaceId,
      ownerNamespace: record.ownerNamespace,
      projectId: record.projectId,
      workbench: 'ic',
    },
    record.idempotencyKey,
  )
  if (existing !== null) return { record: existing, created: false }
  try {
    const row = (await ctx.client.depthJob.create({
      data: jobData(record, ctx.dbNull),
    })) as Row
    return { record: toJobRecord(row), created: true }
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'P2002') throw error
    const raced = await findJobByKeyRecord(
      ctx,
      {
        workspaceId: record.workspaceId,
        ownerNamespace: record.ownerNamespace,
        projectId: record.projectId,
        workbench: 'ic',
      },
      record.idempotencyKey,
    )
    if (raced === null) throw error
    return { record: raced, created: false }
  }
}

function pendingPatchData(patch: DepthPendingPatch, dbNull: object, now: Date): Row {
  const data: Row = { updatedAt: now }
  if (patch.invocations !== undefined) data.invocationsJson = patch.invocations
  if (patch.submittedAt !== undefined) data.submittedAt = patch.submittedAt
  if (patch.completedAt !== undefined) data.completedAt = patch.completedAt
  if (patch.cancelRequestedAt !== undefined) data.cancelRequestedAt = patch.cancelRequestedAt
  if (patch.status !== undefined) data.status = patch.status
  if (patch.error !== undefined) data.errorJson = patch.error
  if (patch.result === null) data.resultJson = dbNull
  if (patch.writeback === null) data.writebackJson = dbNull
  return data
}

async function updatePendingJobRecord(
  ctx: StoreContext,
  scope: DepthScope,
  jobId: string,
  patch: DepthPendingPatch,
  now: Date,
): Promise<DepthJobRecord | null> {
  const updated = await ctx.client.depthJob.updateMany({
    where: { ...jobWhere(scope, jobId), status: 'pending' },
    data: pendingPatchData(patch, ctx.dbNull, now),
  })
  if (updated.count === 0) return null
  return findJobRecord(ctx, scope, jobId)
}

async function dropCanvasWriteback(
  client: BusinessModels,
  input: DepthCompleteInput,
): Promise<Row | undefined> {
  const canvas = input.canvas
  if (canvas === undefined) return undefined
  const changed = await client.canvasProject.updateMany({
    where: {
      id: canvas.canvasId,
      ...canvasWhere(input.scope),
      status: 'active',
      version: canvas.expectedVersion,
    },
    data: {
      document: canvas.document,
      version: canvas.expectedVersion + 1,
      updatedAt: input.now,
    },
  })
  if (changed.count === 0) throw new CanvasConflict()
  return {
    id: canvas.canvasId,
    version: canvas.expectedVersion + 1,
    document: canvas.document,
    updatedAt: input.now.toISOString(),
  }
}

async function completeJobTx(
  tx: BusinessModels,
  input: DepthCompleteInput,
  dbNull: object,
): Promise<{ committed: boolean; canvas?: Row }> {
  const job = await tx.depthJob.updateMany({
    where: { ...jobWhere(input.scope, input.jobId), status: 'pending' },
    data: {
      status: 'succeeded',
      resultJson: input.result,
      errorJson: dbNull,
      writebackJson: input.writeback === null ? dbNull : input.writeback,
      invocationsJson: input.invocations,
      completedAt: input.now,
      updatedAt: input.now,
    },
  })
  if (job.count === 0) return { committed: false }
  const canvas = await dropCanvasWriteback(tx, input)
  await tx.depthArtifact.create({ data: artifactData(input.artifact) })
  await markOutboxDoneInTx(tx, input.outboxId, input.outboxLeaseOwner)
  return canvas === undefined ? { committed: true } : { committed: true, canvas }
}

async function completeJobRecord(
  ctx: StoreContext,
  input: DepthCompleteInput,
): Promise<DepthCompleteOutcome> {
  try {
    const result = await ctx.client.$transaction((tx) => completeJobTx(tx, input, ctx.dbNull))
    const job = await findJobRecord(ctx, input.scope, input.jobId)
    if (job === null) throw new Error('深度任务写入后缺少记录')
    if (!result.committed || job.status !== 'succeeded') {
      return { outcome: 'not_pending', job }
    }
    const canvas = result.canvas
    return {
      outcome: 'succeeded',
      job,
      ...(canvas === undefined
        ? {}
        : {
            canvas: {
              id: canvas.id as string,
              version: canvas.version as number,
              document: canvas.document,
              updatedAt: canvas.updatedAt as string,
            },
          }),
    }
  } catch (error) {
    if (error instanceof DepthLeaseLost) {
      return { outcome: 'lease_lost', job: await findJobRecord(ctx, input.scope, input.jobId) }
    }
    if (!(error instanceof CanvasConflict)) throw error
    return { outcome: 'canvas_conflict', job: await findJobRecord(ctx, input.scope, input.jobId) }
  }
}

async function findArtifactRecord(
  ctx: StoreContext,
  scope: DepthScope,
  jobId: string,
): Promise<DepthArtifactRecord | null> {
  const row = (await ctx.client.depthArtifact.findFirst({
    where: { jobId, kind: 'depth_video', ...artifactWhere(scope) },
  })) as Row | null
  return row === null ? null : toArtifactRecord(row)
}

async function findCanvasRecord(
  ctx: StoreContext,
  scope: DepthScope,
  canvasId: string,
): Promise<DepthCanvasRecord | null> {
  const row = (await ctx.client.canvasProject.findFirst({
    where: { id: canvasId, ...canvasWhere(scope) },
  })) as Row | null
  return row === null ? null : toCanvasRecord(row)
}

function operations(client: ConnectedBusinessClient, dbNull: object): DepthStore {
  const ctx: StoreContext = { client, dbNull }
  return {
    findJobByKey: (scope, idempotencyKey) => findJobByKeyRecord(ctx, scope, idempotencyKey),
    findJob: (scope, jobId) => findJobRecord(ctx, scope, jobId),
    listJobs: (scope) => listJobRecords(ctx, scope),
    createJob: (record) => createJobRecord(ctx, record),
    updatePendingJob: (scope, jobId, patch, now) => updatePendingJobRecord(ctx, scope, jobId, patch, now),
    completeJob: (input) => completeJobRecord(ctx, input),
    ...depthOutboxOperations(client),
    findArtifact: (scope, jobId) => findArtifactRecord(ctx, scope, jobId),
    findCanvas: (scope, canvasId) => findCanvasRecord(ctx, scope, canvasId),
    disconnect: () => client.$disconnect(),
  }
}

export async function connectDepthStore(canvasUrl: string): Promise<DepthStore> {
  const client = await connectGeneratedClient('business', canvasUrl)
  const dbNull = await businessDbNull()
  return operations(client, dbNull)
}
