import type { BusinessModels, BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { BookError } from './books/errors.js'
import type { BookScope } from './books/types.js'
import { scopeWhere, type Row } from './books/records.js'
import {
  emptySummary,
  isBatchStatus,
  type BatchItemRecord,
  type BatchStatus,
  type BatchSummary,
  type CreationBatchCreateInput,
  type CreationBatchPatch,
  type CreationBatchRecord,
} from './books/creation-batch-types.js'

export type BookWriteScope = BookScope & {
  batchFence?: { batchId: string; token: string }
}

function validLease(value: unknown, token: string): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'token' in value &&
    value.token === token &&
    'expiresAt' in value &&
    typeof value.expiresAt === 'number' &&
    value.expiresAt > Date.now()
  )
}

export async function lockBatchWrite(
  transaction: BusinessTransaction,
  scope: BookWriteScope,
  bookId: string,
): Promise<void> {
  const fence = scope.batchFence
  if (!fence) return
  // Prisma 的原子更新取得行锁，保持批次业务版本不变。失效时整个事务回滚。
  const row = await transaction.bookCreationBatch.update({
    where: { id: fence.batchId, bookId, ...scopeWhere(scope) },
    data: { version: { increment: 0 } },
  })
  const lease = recordOf(row.summary, 'summary').lease
  if (!validLease(lease, fence.token)) {
    throw new BookError('BOOK_CREATION_BATCH_RUNNING', '批次执行权已失效，请刷新后重试。')
  }
}

export type CreationBatchStore = {
  latestBatchId(scope: BookScope, bookId: string): Promise<string | null>
  listBatches(scope: BookScope, bookId: string): Promise<CreationBatchRecord[]>
  findBatch(scope: BookScope, bookId: string, batchId: string): Promise<CreationBatchRecord | null>
  createBatch(scope: BookScope, input: CreationBatchCreateInput): Promise<CreationBatchRecord>
  updateBatch(
    scope: BookWriteScope,
    bookId: string,
    batchId: string,
    expectedVersion: number,
    patch: CreationBatchPatch,
  ): Promise<CreationBatchRecord>
}

function checkedScope(scope: BookScope): BookScope {
  if (scope.workbench !== 'cy' || scope.workspaceId.length === 0 || scope.ownerNamespace.length === 0) {
    throw new Error('图书数据范围无效')
  }
  return scope
}

function recordOf(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`图书创作批次损坏：${label}`)
  }
  return value as Record<string, unknown>
}

function itemsOf(value: unknown): BatchItemRecord[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) {
    throw new Error('图书创作批次损坏：items')
  }
  return value.map((entry) => recordOf(entry, 'item') as unknown as BatchItemRecord)
}

function summaryOf(value: unknown, total: number): BatchSummary {
  const record = recordOf(value, 'summary')
  if (typeof record.updatedAt !== 'string') return emptySummary(total, new Date(0).toISOString())
  return record as unknown as BatchSummary
}

function batchStatusOf(value: unknown): BatchStatus {
  if (!isBatchStatus(value)) throw new Error('图书创作批次损坏：status')
  return value
}

function batchRecordOf(row: Record<string, unknown>): CreationBatchRecord {
  const createdAt = row.createdAt instanceof Date ? row.createdAt : new Date(String(row.createdAt))
  const updatedAt = row.updatedAt instanceof Date ? row.updatedAt : new Date(String(row.updatedAt))
  const items = itemsOf(row.items)
  return {
    id: String(row.id),
    bookId: String(row.bookId),
    workspaceId: String(row.workspaceId),
    ownerNamespace: String(row.ownerNamespace),
    workbench: 'cy',
    status: batchStatusOf(row.status),
    enroll: row.enroll !== false,
    requestDigest: String(row.requestDigest),
    items,
    summary: summaryOf(row.summary, items.length),
    createdByUserId: String(row.createdByUserId),
    createdAt,
    updatedAt,
    version: Number(row.version),
  }
}

async function requireBook(client: BusinessModels, scope: BookScope, bookId: string): Promise<void> {
  const book = await client.book.findFirst({
    where: { id: bookId, ...scopeWhere(scope) },
    select: { id: true },
  })
  if (!book) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
}

async function listBatches(
  client: BusinessModels,
  scope: BookScope,
  bookId: string,
): Promise<CreationBatchRecord[]> {
  const checked = checkedScope(scope)
  const rows = await client.bookCreationBatch.findMany({
    where: { bookId, ...scopeWhere(checked) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  return rows.map((row) => batchRecordOf(row as unknown as Record<string, unknown>))
}

export async function findBatch(
  client: BusinessModels,
  scope: BookScope,
  bookId: string,
  batchId: string,
): Promise<CreationBatchRecord | null> {
  const checked = checkedScope(scope)
  const row = await client.bookCreationBatch.findFirst({
    where: { id: batchId, bookId, ...scopeWhere(checked) },
  })
  return row ? batchRecordOf(row as unknown as Record<string, unknown>) : null
}

function createData(input: CreationBatchCreateInput, scope: BookScope, now: Date): Row {
  return {
    id: input.id,
    bookId: input.bookId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    status: input.status,
    enroll: input.enroll,
    requestDigest: input.requestDigest,
    items: input.items,
    summary: input.summary,
    createdByUserId: input.createdByUserId,
    createdAt: now,
    updatedAt: now,
    version: 1,
  }
}

async function createBatch(
  client: ConnectedBusinessClient,
  scope: BookScope,
  input: CreationBatchCreateInput,
): Promise<CreationBatchRecord> {
  const checked = checkedScope(scope)
  const now = new Date()
  try {
    const row = await client.$transaction(async (transaction) => {
      await requireBook(transaction, checked, input.bookId)
      return transaction.bookCreationBatch.create({
        data: createData(
          { ...input, workspaceId: checked.workspaceId, ownerNamespace: checked.ownerNamespace },
          checked,
          now,
        ),
      })
    })
    return batchRecordOf(row as unknown as Record<string, unknown>)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new BookError('BOOK_CREATION_BATCH_CONFLICT', '批量创作编号已存在，请核对请求后重试。')
    }
    throw error
  }
}

type UpdateBatchInput = {
  scope: BookWriteScope
  bookId: string
  batchId: string
  expectedVersion: number
  patch: CreationBatchPatch
}

async function updateBatch(
  client: ConnectedBusinessClient,
  input: UpdateBatchInput,
): Promise<CreationBatchRecord> {
  const { bookId, batchId, expectedVersion, patch } = input
  const checked = checkedScope(input.scope)
  const now = new Date()
  return client.$transaction(async (transaction) => {
    await requireBook(transaction, checked, bookId)
    await lockBatchVisibility(transaction, batchId)
    await lockBatchWrite(transaction, input.scope, bookId)
    const data: Row = { updatedAt: now, version: expectedVersion + 1 }
    if (patch.status !== undefined) data.status = patch.status
    if (patch.items !== undefined) data.items = patch.items
    if (patch.summary !== undefined) data.summary = patch.summary
    const updated = await transaction.bookCreationBatch.updateMany({
      where: { id: batchId, bookId, ...scopeWhere(checked), version: expectedVersion },
      data,
    })
    if (updated.count !== 1) {
      const existing = await transaction.bookCreationBatch.findFirst({
        where: { id: batchId, bookId, ...scopeWhere(checked) },
        select: { id: true },
      })
      if (!existing) throw new BookError('BOOK_CREATION_BATCH_NOT_FOUND', '批量创作记录不存在。')
      throw new BookError('BOOK_CREATION_STATE_INVALID', '批量创作记录已更新，请刷新后重试。')
    }
    const row = await transaction.bookCreationBatch.findFirst({
      where: { id: batchId, bookId, ...scopeWhere(checked) },
    })
    if (!row) throw new BookError('BOOK_CREATION_BATCH_NOT_FOUND', '批量创作记录不存在。')
    return batchRecordOf(row as unknown as Record<string, unknown>)
  })
}

export async function connectCreationBatchStore(
  client: ConnectedBusinessClient,
): Promise<CreationBatchStore> {
  return {
    async latestBatchId(scope, bookId) {
      const row = await client.bookCreationBatch.findFirst({
        where: { bookId, ...scopeWhere(checkedScope(scope)) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true },
      })
      return row ? String(row.id) : null
    },
    listBatches: (scope, bookId) => listBatches(client, scope, bookId),
    findBatch: (scope, bookId, batchId) => findBatch(client, scope, bookId, batchId),
    createBatch: (scope, input) => createBatch(client, scope, input),
    updateBatch: (scope, bookId, batchId, expectedVersion, patch) =>
      updateBatch(client, { scope, bookId, batchId, expectedVersion, patch }),
  }
}

// 与子项移除共用事务锁，确保读取批次状态到标记移除期间不会换主或领取新租约。
export async function lockBatchVisibility(tx: BusinessTransaction, id: string) {
  await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtextextended(${id},807))::text)`
}
