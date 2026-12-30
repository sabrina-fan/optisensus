import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import type { LibraryCategory, LibraryPurpose } from './library/categories.js'
import { LibraryError } from './library/errors.js'
import { matchPathGroup, libraryPathKey } from './library/path.js'
import {
  itemCreateRow,
  itemUpdateRow,
  jobCreateRow,
  libraryItemRecord,
  libraryJobRecord,
  type NewLibraryItem,
  type Row,
} from './library/records.js'
import type { LibraryItemRecord, LibraryJobRecord, LibraryScope, LibraryShotRecord } from './library/types.js'

type LibraryItemFilter = {
  bookId?: string
  purpose?: LibraryPurpose
  category?: LibraryCategory
}

type ReplaceItemResult = {
  item: LibraryItemRecord
  previous: LibraryItemRecord | null
}

export type JobTransition =
  | { kind: 'ok'; job: LibraryJobRecord }
  | { kind: 'not_found' }
  | { kind: 'expired' }
  | { kind: 'conflict' }

export type SelectionPlanSnapshot = {
  items: LibraryItemRecord[]
  pending: LibraryJobRecord[]
  history: LibraryJobRecord[]
}

type ReserveJobInput = {
  id: string
  scope: LibraryScope
  bookId: string
  batchId: string
  purpose: LibraryPurpose
  ownerInstanceId: string
  createdByUserId: string
  leaseTtlMs: number
  now: Date
  plan: (snapshot: SelectionPlanSnapshot) => LibraryShotRecord[]
}

export type LibraryStore = {
  listItems(scope: LibraryScope, filter: LibraryItemFilter): Promise<LibraryItemRecord[]>
  findItem(scope: LibraryScope, itemId: string): Promise<LibraryItemRecord | null>
  findItemByPath(scope: LibraryScope, relativePath: string): Promise<LibraryItemRecord | null>
  replaceItem(scope: LibraryScope, draft: NewLibraryItem, now: Date): Promise<ReplaceItemResult>
  updateItemMetadata(
    scope: LibraryScope,
    itemId: string,
    patch: { category: LibraryCategory; purpose: LibraryPurpose; bookId: string | null },
    now: Date,
  ): Promise<LibraryItemRecord | null>
  removeItem(scope: LibraryScope, itemId: string): Promise<LibraryItemRecord | null>
  bookSelections(scope: LibraryScope, bookId: string, userId: string): Promise<LibraryJobRecord[]>
  selection(scope: LibraryScope, id: string): Promise<LibraryJobRecord | null>
  reserveJob(input: ReserveJobInput): Promise<LibraryJobRecord | null>
  commitJob(scope: LibraryScope, jobId: string, now: Date): Promise<JobTransition>
  cancelJob(scope: LibraryScope, jobId: string, now: Date): Promise<JobTransition>
  disconnect(): Promise<void>
}

type RawExecutor = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>
}

function checkedScope(scope: LibraryScope): LibraryScope {
  if (
    scope.workbench !== 'cy' ||
    scope.workspaceId.length === 0 ||
    scope.ownerNamespace.length === 0 ||
    scope.projectId.length === 0
  ) {
    throw new Error('素材库数据范围无效')
  }
  return scope
}

function scopeWhere(scope: LibraryScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function itemWhere(scope: LibraryScope, filter: LibraryItemFilter): Row {
  const where = scopeWhere(scope)
  if (filter.category !== undefined) where.category = filter.category
  if (filter.purpose !== undefined) where.purpose = filter.purpose
  if (filter.bookId !== undefined) where.OR = [{ bookId: filter.bookId }, { bookId: null }]
  return where
}

function lockName(scope: LibraryScope, kind: string, suffix: string): string {
  const { workspaceId, ownerNamespace, workbench, projectId } = scope
  return `library:${kind}:${workspaceId}:${ownerNamespace}:${workbench}:${projectId}:${suffix}`
}

async function lockKey(tx: BusinessModels, key: string): Promise<void> {
  const raw = tx as unknown as RawExecutor
  await raw.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${key})::bigint)::text)`
}

function jobOrder(direction: 'asc' | 'desc'): Record<string, unknown>[] {
  return [{ createdAt: direction }, { id: direction }]
}

async function selectItem(client: BusinessModels, scope: LibraryScope, itemId: string): Promise<Row | null> {
  return client.libraryItem.findFirst({ where: { id: itemId, ...scopeWhere(scope) } })
}

async function listItems(
  client: BusinessModels,
  scope: LibraryScope,
  filter: LibraryItemFilter,
): Promise<LibraryItemRecord[]> {
  const rows = await client.libraryItem.findMany({
    where: itemWhere(checkedScope(scope), filter),
    orderBy: [{ relativePath: 'asc' }, { id: 'asc' }],
  })
  return rows.map(libraryItemRecord)
}

async function findItem(
  client: BusinessModels,
  scope: LibraryScope,
  itemId: string,
): Promise<LibraryItemRecord | null> {
  const row = await selectItem(client, checkedScope(scope), itemId)
  return row ? libraryItemRecord(row) : null
}

async function findItemByPath(
  client: BusinessModels,
  scope: LibraryScope,
  relativePath: string,
): Promise<LibraryItemRecord | null> {
  const checked = checkedScope(scope)
  const row = await client.libraryItem.findFirst({
    where: { relativePath, ...scopeWhere(checked) },
  })
  if (row) return libraryItemRecord(row)
  const paths = await client.libraryItem.findMany({
    where: scopeWhere(checked),
    select: { id: true, relativePath: true },
  })
  const key = libraryPathKey(relativePath)
  const group = paths.flatMap(({ id, relativePath: path }) => {
    if (typeof id !== 'string' || typeof path !== 'string') throw new Error('素材路径记录损坏')
    return libraryPathKey(path) === key ? [{ id, relativePath: path }] : []
  })
  const match = matchPathGroup(group, relativePath)
  return match ? findItem(client, checked, match.id) : null
}

async function replaceItem(
  client: ConnectedBusinessClient,
  scope: LibraryScope,
  draft: NewLibraryItem,
  now: Date,
): Promise<ReplaceItemResult> {
  const checked = checkedScope(scope)
  return client.$transaction(async (tx) => {
    await lockKey(tx, lockName(checked, 'item', libraryPathKey(draft.relativePath)))
    const previous = await findItemByPath(tx, checked, draft.relativePath)
    if (!previous) {
      const row = await tx.libraryItem.create({ data: itemCreateRow({ ...draft, scope: checked }, now) })
      return { item: libraryItemRecord(row), previous: null }
    }
    const updated = await tx.libraryItem.updateMany({
      where: { id: previous.id, ...scopeWhere(checked) },
      data: itemUpdateRow(draft, now),
    })
    if (updated.count !== 1) {
      throw new LibraryError('LIBRARY_ITEM_CONFLICT', '素材状态已变化，请刷新后重试。')
    }
    const row = await selectItem(tx, checked, previous.id)
    if (!row) throw new LibraryError('LIBRARY_ITEM_CONFLICT', '素材状态已变化，请刷新后重试。')
    return { item: libraryItemRecord(row), previous }
  })
}

async function updateItemMetadata(
  client: BusinessModels,
  scope: LibraryScope,
  itemId: string,
  patch: { category: LibraryCategory; purpose: LibraryPurpose; bookId: string | null },
  now: Date,
): Promise<LibraryItemRecord | null> {
  const checked = checkedScope(scope)
  const updated = await client.libraryItem.updateMany({
    where: { id: itemId, ...scopeWhere(checked) },
    data: { ...patch, updatedAt: now },
  })
  if (updated.count !== 1) return null
  const row = await selectItem(client, checked, itemId)
  return row ? libraryItemRecord(row) : null
}

async function removeItem(
  client: ConnectedBusinessClient,
  scope: LibraryScope,
  itemId: string,
): Promise<LibraryItemRecord | null> {
  const checked = checkedScope(scope)
  return client.$transaction(async (tx) => {
    await lockKey(tx, lockName(checked, 'item-id', itemId))
    const row = await selectItem(tx, checked, itemId)
    if (!row) return null
    await tx.libraryItem.deleteMany({ where: { id: itemId, ...scopeWhere(checked) } })
    return libraryItemRecord(row)
  })
}

async function planSnapshot(
  tx: BusinessModels,
  scope: LibraryScope,
  bookId: string,
  purpose: LibraryPurpose,
): Promise<SelectionPlanSnapshot> {
  const items = await tx.libraryItem.findMany({
    where: itemWhere(scope, { bookId, purpose }),
    orderBy: [{ relativePath: 'asc' }, { id: 'asc' }],
  })
  const jobScope = { ...scopeWhere(scope), bookId }
  const pending = await tx.libraryJob.findMany({
    where: { ...jobScope, status: 'pending' },
    orderBy: jobOrder('asc'),
  })
  const history = await tx.libraryJob.findMany({
    where: { ...jobScope, status: 'committed' },
    orderBy: jobOrder('desc'),
    take: 64,
  })
  return {
    items: items.map(libraryItemRecord),
    pending: pending.map(libraryJobRecord),
    history: history.map(libraryJobRecord),
  }
}

async function reserveJob(
  client: ConnectedBusinessClient,
  input: ReserveJobInput,
): Promise<LibraryJobRecord | null> {
  const scope = checkedScope(input.scope)
  try {
    return await client.$transaction(async (tx) => {
      await lockKey(tx, lockName(scope, 'select', input.bookId))
      await tx.libraryJob.updateMany({
        where: {
          ...scopeWhere(scope),
          bookId: input.bookId,
          status: 'pending',
          leaseExpiresAt: { lte: input.now },
        },
        data: { status: 'expired', updatedAt: input.now },
      })
      const snapshot = await planSnapshot(tx, scope, input.bookId, input.purpose)
      const versions = new Map(snapshot.items.map((i) => [i.id, i.asset.versionId]))
      // 提交记录必须能证明准备时的版本。其他用途的选镜不构成实拍授权。
      const shots = input
        .plan(snapshot)
        .map((shot) =>
          input.purpose === 'footage' ? { ...shot, versionId: versions.get(shot.itemId)! } : shot,
        )
      if (shots.length === 0) return null
      const row = await tx.libraryJob.create({
        data: jobCreateRow({
          id: input.id,
          scope,
          bookId: input.bookId,
          batchId: input.batchId,
          ownerInstanceId: input.ownerInstanceId,
          shots,
          leaseExpiresAt: new Date(input.now.getTime() + input.leaseTtlMs),
          createdByUserId: input.createdByUserId,
          now: input.now,
        }),
      })
      return libraryJobRecord(row)
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new LibraryError('LIBRARY_JOB_STATE_CONFLICT', '选镜任务编号已存在，请重试。')
    }
    throw error
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
}

async function findJob(tx: BusinessModels, scope: LibraryScope, jobId: string): Promise<Row | null> {
  return tx.libraryJob.findFirst({ where: { id: jobId, ...scopeWhere(scope) } })
}

async function commitJob(
  client: ConnectedBusinessClient,
  scope: LibraryScope,
  jobId: string,
  now: Date,
): Promise<JobTransition> {
  const checked = checkedScope(scope)
  return client.$transaction(async (tx) => {
    await lockKey(tx, lockName(checked, 'job', jobId))
    const row = await findJob(tx, checked, jobId)
    if (!row) return { kind: 'not_found' }
    const existing = libraryJobRecord(row)
    if (existing.status === 'committed') return { kind: 'ok', job: existing }
    if (existing.status !== 'pending') return { kind: 'conflict' }
    if (Date.parse(existing.leaseExpiresAt) <= now.getTime()) {
      await tx.libraryJob.updateMany({
        where: { id: jobId, ...scopeWhere(checked), status: 'pending' },
        data: { status: 'expired', updatedAt: now },
      })
      return { kind: 'expired' }
    }
    const updated = await tx.libraryJob.updateMany({
      where: { id: jobId, ...scopeWhere(checked), status: 'pending' },
      data: { status: 'committed', committedAt: now, updatedAt: now },
    })
    if (updated.count !== 1) return { kind: 'conflict' }
    const next = await findJob(tx, checked, jobId)
    return next ? { kind: 'ok', job: libraryJobRecord(next) } : { kind: 'not_found' }
  })
}

async function cancelJob(
  client: ConnectedBusinessClient,
  scope: LibraryScope,
  jobId: string,
  now: Date,
): Promise<JobTransition> {
  const checked = checkedScope(scope)
  return client.$transaction(async (tx) => {
    await lockKey(tx, lockName(checked, 'job', jobId))
    const row = await findJob(tx, checked, jobId)
    if (!row) return { kind: 'not_found' }
    const existing = libraryJobRecord(row)
    if (existing.status === 'cancelled') return { kind: 'ok', job: existing }
    if (existing.status !== 'pending') return { kind: 'conflict' }
    if (Date.parse(existing.leaseExpiresAt) <= now.getTime()) {
      await tx.libraryJob.updateMany({
        where: { id: jobId, ...scopeWhere(checked), status: 'pending' },
        data: { status: 'expired', updatedAt: now },
      })
      return { kind: 'expired' }
    }
    const updated = await tx.libraryJob.updateMany({
      where: { id: jobId, ...scopeWhere(checked), status: 'pending' },
      data: { status: 'cancelled', cancelledAt: now, updatedAt: now },
    })
    if (updated.count !== 1) return { kind: 'conflict' }
    const next = await findJob(tx, checked, jobId)
    return next ? { kind: 'ok', job: libraryJobRecord(next) } : { kind: 'not_found' }
  })
}

export async function connectLibraryStore(libraryUrl: string): Promise<LibraryStore> {
  const client = await connectGeneratedClient('business', libraryUrl)
  return {
    listItems: (scope, filter) => listItems(client, scope, filter),
    findItem: (scope, itemId) => findItem(client, scope, itemId),
    findItemByPath: (scope, relativePath) => findItemByPath(client, scope, relativePath),
    replaceItem: (scope, draft, now) => replaceItem(client, scope, draft, now),
    updateItemMetadata: (scope, itemId, patch, now) => updateItemMetadata(client, scope, itemId, patch, now),
    removeItem: (scope, itemId) => removeItem(client, scope, itemId),
    bookSelections: async (scope, bookId, userId) =>
      (
        await client.libraryJob.findMany({
          where: {
            ...scopeWhere(checkedScope(scope)),
            bookId,
            createdByUserId: userId,
            status: 'committed',
            NOT: { ownerInstanceId: { startsWith: 'film:' } },
          },
          orderBy: jobOrder('desc'),
          take: 64,
        })
      ).map(libraryJobRecord),
    selection: async (scope, id) => {
      const row = await findJob(client, checkedScope(scope), id)
      return row ? libraryJobRecord(row) : null
    },
    reserveJob: (input) => reserveJob(client, input),
    commitJob: (scope, jobId, now) => commitJob(client, scope, jobId, now),
    cancelJob: (scope, jobId, now) => cancelJob(client, scope, jobId, now),
    disconnect: async () => {
      await client.$disconnect().catch(() => undefined)
    },
  }
}
