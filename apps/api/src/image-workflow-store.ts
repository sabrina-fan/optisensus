import {
  businessDbNull,
  connectGeneratedClient,
  type BusinessTransaction,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import { accessFail } from './access-policy.js'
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
  createBinding(tx: Pick<BusinessTransaction, '$queryRaw'>, record: ImageWorkflowBindingRecord): Promise<void>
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
  appendRetry(item: ImageWorkflowItemRecord): Promise<ImageWorkflowItemRecord | null>
  updateItem(item: ImageWorkflowItemRecord, patch: ImageWorkflowItemPatch): Promise<boolean>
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
  client: ConnectedBusinessClient,
): Pick<ImageWorkflowStore, 'createBinding' | 'findBinding' | 'listBindings'> {
  return {
    async createBinding(tx, record) {
      const [result] = await tx.$queryRaw<{ column1: boolean | null }[]>`
        VALUES (business.insert_ic_image_binding(${JSON.stringify(bindingData(record))}::jsonb))
      `
      if (result?.column1 !== true) {
        accessFail('IMAGE_WORKFLOW_BINDING_DENIED', '画布、模板或绑定权限已变化', 403, 'binding_denied')
      }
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
): Pick<ImageWorkflowStore, 'appendRetry' | 'updateItem' | 'updateRun' | 'disconnect'> {
  return {
    async appendRetry(item) {
      return client.$transaction(async (tx) => {
        // 对同批次串行分配位置。同一失败项的重复请求复用已创建的重试单。
        const scope = { ...scopeWhere(item), id: item.runId }
        const run = await tx.imageWorkflowRun.update({ where: scope, data: { total: { increment: 1 } } })
        const previous = await tx.imageWorkflowItem.findFirst({
          where: { ...scopeWhere(item), runId: item.runId, id: item.id },
        })
        if (previous) {
          await tx.imageWorkflowRun.update({ where: scope, data: { total: { decrement: 1 } } })
          return null
        }
        const data = itemData({ ...item, position: runRecord(run).total - 1 }, ctx.dbNull)
        return itemRecord(await tx.imageWorkflowItem.create({ data }))
      })
    },
    async updateItem(item, patch) {
      // 无调用号的本地操作必须仍持有原快照。有回执时只允许同一调用推进非终态。
      const condition = patch.invocationId
        ? {
            status: { in: ['pending', 'running'] },
            OR: [{ invocationId: null }, { invocationId: patch.invocationId }],
          }
        : { status: item.status, invocationId: null, updatedAt: new Date(item.updatedAt) }
      const updated = await client.imageWorkflowItem.updateMany({
        where: { id: item.id, runId: item.runId, ...scopeWhere(item), ...condition },
        data: itemPatchData(patch, ctx.dbNull),
      })
      return updated.count === 1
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
    ...bindingOperations(client),
    ...runReadOperations(ctx, client),
    ...updateOperations(ctx, client),
  }
}
