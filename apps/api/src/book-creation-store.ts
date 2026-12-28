import { randomUUID } from 'node:crypto'
import {
  businessDbNull,
  type BusinessModels,
  type BusinessTransaction,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  findBatch,
  lockBatchVisibility,
  lockBatchWrite,
  type BookWriteScope,
} from './book-creation-batch-store.js'
import { BookError } from './books/errors.js'
import type { CreationRunRecord } from './books/creation-types.js'
import type { BookScope } from './books/types.js'
import { scopeWhere, type Row } from './books/records.js'

type CreationRunInput = Omit<CreationRunRecord, 'id' | 'createdAt' | 'updatedAt' | 'version'> & {
  id?: string
}

type CreationRunPatch = Partial<
  Pick<
    CreationRunRecord,
    | 'status'
    | 'model'
    | 'billing'
    | 'confirmation'
    | 'render'
    | 'styleId'
    | 'layoutOption'
    | 'sourceExportId'
    | 'draftExportId'
    | 'errorCode'
  >
>

export type CreationRunStore = {
  removeRun(input: Parameters<typeof removeCreation>[1]): Promise<void>
  removedRunIds(scope: BookScope, bookId: string, batchId: string): Promise<Set<string>>
  listRuns(scope: BookScope, bookId: string, includeRemoved?: boolean): Promise<CreationRunRecord[]>
  createRun(scope: BookWriteScope, input: CreationRunInput): Promise<CreationRunRecord>
  findRun(scope: BookScope, bookId: string, runId: string): Promise<CreationRunRecord | null>
  updateRun(
    scope: BookWriteScope,
    bookId: string,
    runId: string,
    expectedVersion: number,
    patch: CreationRunPatch,
  ): Promise<CreationRunRecord>
}

function checkedScope(scope: BookScope): BookScope {
  if (scope.workbench !== 'cy' || scope.workspaceId.length === 0 || scope.ownerNamespace.length === 0) {
    throw new Error('图书数据范围无效')
  }
  return scope
}

function objectOf(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`图书创作记录损坏：${label}`)
  }
  return value as Record<string, unknown>
}

function nullableObjectOf(value: unknown, label: string): Record<string, unknown> | null {
  return value === null || value === undefined ? null : objectOf(value, label)
}

function layoutOf(value: unknown): 0 | 1 | 2 | null {
  return value === 0 || value === 1 || value === 2 ? value : null
}

function runRecordOf(row: Record<string, unknown>): CreationRunRecord {
  const createdAt = row.createdAt instanceof Date ? row.createdAt : new Date(String(row.createdAt))
  const updatedAt = row.updatedAt instanceof Date ? row.updatedAt : new Date(String(row.updatedAt))
  return {
    id: String(row.id),
    bookId: String(row.bookId),
    workspaceId: String(row.workspaceId),
    ownerNamespace: String(row.ownerNamespace),
    workbench: 'cy',
    draftId: String(row.draftId),
    kind: row.kind === 'batch' ? 'batch' : 'single',
    mode: String(row.mode) as CreationRunRecord['mode'],
    status: String(row.status) as CreationRunRecord['status'],
    batchId: typeof row.batchId === 'string' ? row.batchId : null,
    batchIndex: typeof row.batchIndex === 'number' ? row.batchIndex : null,
    request: objectOf(row.request, 'request'),
    plan: objectOf(row.plan, 'plan'),
    model: nullableObjectOf(row.model, 'model'),
    billing: nullableObjectOf(row.billing, 'billing'),
    confirmation: nullableObjectOf(row.confirmation, 'confirmation'),
    render: nullableObjectOf(row.render, 'render'),
    styleId: typeof row.styleId === 'string' ? row.styleId : null,
    layoutOption: layoutOf(row.layoutOption),
    sourceExportId: typeof row.sourceExportId === 'string' ? row.sourceExportId : null,
    draftExportId: typeof row.draftExportId === 'string' ? row.draftExportId : null,
    errorCode: typeof row.errorCode === 'string' ? row.errorCode : null,
    createdByUserId: String(row.createdByUserId),
    createdAt,
    updatedAt,
    version: Number(row.version),
  }
}

function jsonOrNull(value: unknown, dbNull: object): unknown {
  return value === null ? dbNull : value
}

async function requireBook(client: BusinessModels, scope: BookScope, bookId: string): Promise<void> {
  const book = await client.book.findFirst({
    where: { id: bookId, ...scopeWhere(scope) },
    select: { id: true },
  })
  if (!book) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
}

async function listRuns(
  client: BusinessModels,
  scope: BookScope,
  bookId: string,
  includeRemoved = false,
): Promise<CreationRunRecord[]> {
  const checked = checkedScope(scope)
  const rows = await client.bookCreationRun.findMany({
    where: { bookId, ...scopeWhere(checked), ...(includeRemoved ? {} : { removedAt: null }) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  return rows.map((row) => runRecordOf(row as unknown as Record<string, unknown>))
}

function createData(input: CreationRunInput, dbNull: object, now: Date): Row {
  return {
    id: input.id ?? `bcr_${randomUUID()}`,
    bookId: input.bookId,
    workspaceId: input.workspaceId,
    ownerNamespace: input.ownerNamespace,
    workbench: input.workbench,
    draftId: input.draftId,
    kind: input.kind,
    mode: input.mode,
    status: input.status,
    batchId: input.batchId,
    batchIndex: input.batchIndex,
    request: input.request,
    plan: input.plan,
    model: jsonOrNull(input.model, dbNull),
    billing: jsonOrNull(input.billing, dbNull),
    confirmation: jsonOrNull(input.confirmation, dbNull),
    render: jsonOrNull(input.render, dbNull),
    styleId: input.styleId,
    layoutOption: input.layoutOption,
    sourceExportId: input.sourceExportId,
    draftExportId: input.draftExportId,
    errorCode: input.errorCode,
    createdByUserId: input.createdByUserId,
    createdAt: now,
    updatedAt: now,
    version: 1,
  }
}

async function createRun(
  client: ConnectedBusinessClient,
  dbNull: object,
  scope: BookWriteScope,
  input: CreationRunInput,
): Promise<CreationRunRecord> {
  const checked = checkedScope(scope)
  const now = new Date()
  return client.$transaction(async (transaction) => {
    await requireBook(transaction, checked, input.bookId)
    await lockBatchWrite(transaction, scope, input.bookId)
    const row = await transaction.bookCreationRun.create({
      data: createData(
        {
          ...input,
          workspaceId: checked.workspaceId,
          ownerNamespace: checked.ownerNamespace,
          workbench: 'cy',
        },
        dbNull,
        now,
      ),
    })
    return runRecordOf(row as unknown as Record<string, unknown>)
  })
}

async function findRun(
  client: BusinessModels,
  scope: BookScope,
  bookId: string,
  runId: string,
): Promise<CreationRunRecord | null> {
  const row = await client.bookCreationRun.findFirst({
    where: { id: runId, removedAt: null, bookId, ...scopeWhere(checkedScope(scope)) },
  })
  return row ? runRecordOf(row as unknown as Record<string, unknown>) : null
}

const PATCH_JSON_KEYS = ['model', 'billing', 'confirmation', 'render'] as const
const PATCH_PLAIN_KEYS = [
  'status',
  'styleId',
  'layoutOption',
  'sourceExportId',
  'draftExportId',
  'errorCode',
] as const

function patchData(patch: CreationRunPatch, dbNull: object, now: Date): Row {
  const data: Row = { updatedAt: now }
  for (const key of PATCH_JSON_KEYS) {
    if (patch[key] !== undefined) data[key] = jsonOrNull(patch[key], dbNull)
  }
  for (const key of PATCH_PLAIN_KEYS) {
    if (patch[key] !== undefined) data[key] = patch[key]
  }
  return data
}

type UpdateRunInput = {
  scope: BookWriteScope
  bookId: string
  runId: string
  expectedVersion: number
  patch: CreationRunPatch
}

async function updateRun(
  client: ConnectedBusinessClient,
  dbNull: object,
  input: UpdateRunInput,
): Promise<CreationRunRecord> {
  const checked = checkedScope(input.scope)
  const now = new Date()
  const where = { id: input.runId, removedAt: null, bookId: input.bookId, ...scopeWhere(checked) }
  return client.$transaction(async (transaction) => {
    await requireBook(transaction, checked, input.bookId)
    await lockBatchWrite(transaction, input.scope, input.bookId)
    const updated = await transaction.bookCreationRun.updateMany({
      where: { ...where, version: input.expectedVersion },
      data: { ...patchData(input.patch, dbNull, now), version: input.expectedVersion + 1 },
    })
    if (updated.count !== 1) {
      const existing = await transaction.bookCreationRun.findFirst({
        where,
        select: { id: true },
      })
      if (!existing) throw new BookError('BOOK_CREATION_RUN_NOT_FOUND', '创作记录不存在。')
      throw new BookError('BOOK_CREATION_STATE_INVALID', '创作记录已更新，请刷新后重试。')
    }
    const row = await transaction.bookCreationRun.findFirst({ where })
    if (!row) throw new BookError('BOOK_CREATION_RUN_NOT_FOUND', '创作记录不存在。')
    return runRecordOf(row as unknown as Record<string, unknown>)
  })
}

export async function connectCreationRunStore(client: ConnectedBusinessClient): Promise<CreationRunStore> {
  const dbNull = await businessDbNull()
  return {
    removeRun: (input) => removeCreation(client, { ...input, scope: checkedScope(input.scope) }),
    async removedRunIds(scope, bookId, batchId) {
      const rows = await client.bookCreationRun.findMany({
        where: { ...scopeWhere(checkedScope(scope)), bookId, batchId, removedAt: { not: null } },
        select: { id: true },
      })
      return new Set(rows.map((row) => String(row.id)))
    },
    listRuns: (scope, bookId, includeRemoved) => listRuns(client, scope, bookId, includeRemoved),
    createRun: (scope, input) => createRun(client, dbNull, scope, input),
    findRun: (scope, bookId, runId) => findRun(client, scope, bookId, runId),
    updateRun: (scope, bookId, runId, expectedVersion, patch) =>
      updateRun(client, dbNull, { scope, bookId, runId, expectedVersion, patch }),
  }
}

type Removal = { scope: BookScope; bookId: string; id: string; version: number; userId: string }

async function requireIdleBatch(tx: BusinessTransaction, input: Removal, batchId: string) {
  await lockBatchVisibility(tx, batchId)
  const batch = await findBatch(tx, input.scope, input.bookId, batchId)
  if (
    !batch ||
    batch.status === 'running' ||
    (batch.summary.lease?.expiresAt ?? 0) > Date.now() ||
    batch.items.some((item) => item.status === 'pending' || item.status === 'running')
  ) {
    throw new BookError('BOOK_CREATION_BATCH_RUNNING', '批次仍在执行中，请稍后查看结果。')
  }
}

function missing() {
  return new BookError('BOOK_CREATION_RUN_NOT_FOUND', '创作记录不存在。')
}

function requireIdleRender(value: unknown) {
  const render = value as { leaseUntil?: number; stage?: string; invocationId?: string } | null
  if (render?.stage === 'model-pending' && render.invocationId)
    throw new BookError('BOOK_CREATION_STATE_INVALID', '模型回执待查，请先在原记录中再次确认查单。')
  if (Number(render?.leaseUntil) > Date.now())
    throw new BookError('BOOK_CREATION_STATE_INVALID', '创作仍在执行。')
}

function removeCreation(client: ConnectedBusinessClient, input: Removal) {
  const { scope, bookId, id, version, userId } = input
  const where = { ...scopeWhere(scope), bookId, id, removedAt: null }
  return client.$transaction(async (tx) => {
    const run = await tx.bookCreationRun.findFirst({ where })
    if (!run) throw missing()
    if (typeof run.batchId === 'string') await requireIdleBatch(tx, input, run.batchId)
    requireIdleRender(run.render)
    if (run.version === version) {
      const result = await tx.bookCreationRun.updateMany({
        where: { ...where, version },
        data: { removedAt: new Date(), removedByUserId: userId, version: { increment: 1 } },
      })
      if (result.count === 1) return
      if (!(await tx.bookCreationRun.findFirst({ where }))) throw missing()
    }
    throw new BookError('BOOK_CREATION_STATE_INVALID', '任务已更新，请刷新后再试。')
  })
}
