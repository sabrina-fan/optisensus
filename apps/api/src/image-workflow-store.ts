import { businessDbNull, connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import type { ImageWorkflowItemStatus } from './image-workflows/domain.js'
import {
  bindingData,
  bindingRecord,
  itemData,
  itemPatchData,
  itemRecord,
  runData,
  runRecord,
  scopeWhere,
  type ImageWorkflowBindingRecord,
  type ImageWorkflowItemPatch,
  type ImageWorkflowItemRecord,
  type ImageWorkflowRunPatch,
  type ImageWorkflowRunRecord,
  type ImageWorkflowScope,
  type Row,
} from './image-workflows/store-records.js'

export type {
  ImageWorkflowBindingRecord,
  ImageWorkflowItemRecord,
  ImageWorkflowRunRecord,
} from './image-workflows/store-records.js'

export type ImageWorkflowStore = {
  createBinding(record: ImageWorkflowBindingRecord): Promise<ImageWorkflowBindingRecord>
  deleteBinding(scope: ImageWorkflowScope, bindingId: string): Promise<void>
  findBinding(scope: ImageWorkflowScope, bindingId: string): Promise<ImageWorkflowBindingRecord | null>
  listBindings(scope: ImageWorkflowScope): Promise<ImageWorkflowBindingRecord[]>
  createRunWithItems(
    run: ImageWorkflowRunRecord,
    items: readonly ImageWorkflowItemRecord[],
  ): Promise<{
    readonly run: ImageWorkflowRunRecord
    readonly items: ImageWorkflowItemRecord[]
    readonly created: boolean
  }>
  findRunByKey(scope: ImageWorkflowScope, idempotencyKey: string): Promise<ImageWorkflowRunRecord | null>
  findRun(scope: ImageWorkflowScope, runId: string): Promise<ImageWorkflowRunRecord | null>
  listRuns(scope: ImageWorkflowScope): Promise<ImageWorkflowRunRecord[]>
  listItems(scope: ImageWorkflowScope, runId: string): Promise<ImageWorkflowItemRecord[]>
  updateItem(
    scope: ImageWorkflowScope,
    runId: string,
    itemId: string,
    fromStatuses: readonly ImageWorkflowItemStatus[],
    patch: ImageWorkflowItemPatch,
  ): Promise<ImageWorkflowItemRecord | null>
  updateRun(
    scope: ImageWorkflowScope,
    runId: string,
    patch: ImageWorkflowRunPatch,
  ): Promise<ImageWorkflowRunRecord | null>
  disconnect(): Promise<void>
}

type StoreContext = {
  readonly client: ConnectedBusinessClient
  readonly dbNull: object
}

async function findRunByKey(
  ctx: StoreContext,
  scope: ImageWorkflowScope,
  idempotencyKey: string,
): Promise<ImageWorkflowRunRecord | null> {
  const row = await ctx.client.imageWorkflowRun.findFirst({
    where: { ...scopeWhere(scope), idempotencyKey },
  })
  return row === null ? null : runRecord(row)
}

async function loadRunWithItems(
  ctx: StoreContext,
  scope: ImageWorkflowScope,
  run: ImageWorkflowRunRecord,
): Promise<{ run: ImageWorkflowRunRecord; items: ImageWorkflowItemRecord[]; created: boolean }> {
  const rows = await ctx.client.imageWorkflowItem.findMany({
    where: { runId: run.id, ...scopeWhere(scope) },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  })
  return { run, items: rows.map(itemRecord), created: false }
}

async function createRunWithItems(
  ctx: StoreContext,
  run: ImageWorkflowRunRecord,
  items: readonly ImageWorkflowItemRecord[],
): Promise<{ run: ImageWorkflowRunRecord; items: ImageWorkflowItemRecord[]; created: boolean }> {
  const existing = await findRunByKey(ctx, run, run.idempotencyKey)
  if (existing !== null) return loadRunWithItems(ctx, run, existing)
  try {
    const created = await ctx.client.$transaction(async (tx) => {
      const runRow = await tx.imageWorkflowRun.create({ data: runData(run) })
      const itemRows: Row[] = []
      for (const item of items) {
        itemRows.push(await tx.imageWorkflowItem.create({ data: itemData(item, ctx.dbNull) }))
      }
      return { runRow, itemRows }
    })
    return { run: runRecord(created.runRow), items: created.itemRows.map(itemRecord), created: true }
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'P2002') throw error
    const raced = await findRunByKey(ctx, run, run.idempotencyKey)
    if (raced === null) throw error
    return loadRunWithItems(ctx, run, raced)
  }
}

function bindingOperations(
  ctx: StoreContext,
  client: ConnectedBusinessClient,
): Pick<ImageWorkflowStore, 'createBinding' | 'deleteBinding' | 'findBinding' | 'listBindings'> {
  return {
    async createBinding(record) {
      const row = await client.imageWorkflowBinding.create({ data: bindingData(record) })
      return bindingRecord(row)
    },
    async deleteBinding(scope, bindingId) {
      await client.imageWorkflowBinding.deleteMany({
        where: { id: bindingId, ...scopeWhere(scope) },
      })
    },
    async findBinding(scope, bindingId) {
      const row = await client.imageWorkflowBinding.findFirst({
        where: { id: bindingId, ...scopeWhere(scope) },
      })
      return row === null ? null : bindingRecord(row)
    },
    async listBindings(scope) {
      const rows = await client.imageWorkflowBinding.findMany({
        where: scopeWhere(scope),
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      })
      return rows.map(bindingRecord)
    },
  }
}

function runReadOperations(
  ctx: StoreContext,
  client: ConnectedBusinessClient,
): Pick<ImageWorkflowStore, 'createRunWithItems' | 'findRunByKey' | 'findRun' | 'listRuns' | 'listItems'> {
  return {
    createRunWithItems: (run, items) => createRunWithItems(ctx, run, items),
    findRunByKey: (scope, idempotencyKey) => findRunByKey(ctx, scope, idempotencyKey),
    async findRun(scope, runId) {
      const row = await client.imageWorkflowRun.findFirst({
        where: { id: runId, ...scopeWhere(scope) },
      })
      return row === null ? null : runRecord(row)
    },
    async listRuns(scope) {
      const rows = await client.imageWorkflowRun.findMany({
        where: scopeWhere(scope),
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      })
      return rows.map(runRecord)
    },
    async listItems(scope, runId) {
      const rows = await client.imageWorkflowItem.findMany({
        where: { runId, ...scopeWhere(scope) },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      })
      return rows.map(itemRecord)
    },
  }
}

function updateOperations(
  ctx: StoreContext,
  client: ConnectedBusinessClient,
): Pick<ImageWorkflowStore, 'updateItem' | 'updateRun' | 'disconnect'> {
  return {
    async updateItem(scope, runId, itemId, fromStatuses, patch) {
      const updated = await client.imageWorkflowItem.updateMany({
        where: {
          id: itemId,
          runId,
          ...scopeWhere(scope),
          status: { in: [...fromStatuses] },
        },
        data: itemPatchData(patch, ctx.dbNull),
      })
      if (updated.count === 0) return null
      const row = await client.imageWorkflowItem.findFirst({
        where: { id: itemId, runId, ...scopeWhere(scope) },
      })
      return row === null ? null : itemRecord(row)
    },
    async updateRun(scope, runId, patch) {
      const updated = await client.imageWorkflowRun.updateMany({
        where: { id: runId, ...scopeWhere(scope) },
        data: {
          status: patch.status,
          updatedAt: new Date(patch.updatedAt),
          completedAt: patch.completedAt === null ? null : new Date(patch.completedAt),
        },
      })
      if (updated.count === 0) return null
      const row = await client.imageWorkflowRun.findFirst({
        where: { id: runId, ...scopeWhere(scope) },
      })
      return row === null ? null : runRecord(row)
    },
    disconnect: () => client.$disconnect(),
  }
}

export async function connectImageWorkflowStore(url: string): Promise<ImageWorkflowStore> {
  const client = await connectGeneratedClient('business', url)
  const ctx: StoreContext = { client, dbNull: await businessDbNull() }
  return {
    ...bindingOperations(ctx, client),
    ...runReadOperations(ctx, client),
    ...updateOperations(ctx, client),
  }
}
