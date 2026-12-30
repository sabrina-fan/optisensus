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
import { checkRevision, idle, draftRevision } from './book-store-tasks.js'
import { randomUUID } from 'node:crypto'
import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  connectCreationBatchStore,
  lockBatchWrite,
  type BookWriteScope,
  type CreationBatchStore,
} from './book-creation-batch-store.js'
import { connectCreationRunStore, type CreationRunStore } from './book-creation-store.js'
import { BookError } from './books/errors.js'
import type { StudioState } from './books/studio.js'
import type { ConfigureBookInput } from './books/policy.js'
import {
  bookCreateRow,
  bookDetailRecord,
  bookPageCreateRows,
  bookPageImageRecord,
  bookRecord,
  pageImageCreateRow,
  scopeWhere,
  type Row,
} from './books/records.js'
import { isBookId } from './books/policy.js'
import type {
  BookDetailRecord,
  BookPageImageRecord,
  BookRecord,
  BookScope,
  CreateBookInput,
  CreatePageImageInput,
} from './books/types.js'

type PageImageLookup = {
  bookId: string
  page: number
  variant: 'cover' | 'page'
}

export type StudioRow = {
  version: number
  state: StudioState
}

export type BookStore = ReturnType<typeof bookTasks> & {
  list(scope: BookScope): Promise<BookRecord[]>
  detail(scope: BookScope, bookId: string): Promise<BookDetailRecord | null>
  create(input: CreateBookInput): Promise<BookRecord>
  configure(scope: BookScope, bookId: string, input: ConfigureBookInput): Promise<BookRecord>
  findPageImage(lookup: PageImageLookup): Promise<BookPageImageRecord | null>
  savePageImage(input: CreatePageImageInput): Promise<BookPageImageRecord>
  studio(scope: BookScope, bookId: string): Promise<StudioRow | null>
  saveStudio(
    scope: BookWriteScope,
    bookId: string,
    expectedVersion: number,
    state: StudioState,
  ): Promise<number>
  disconnect(): Promise<void>
} & CreationRunStore &
  CreationBatchStore

function checkedScope(scope: BookScope): BookScope {
  if (scope.workbench !== 'cy' || scope.workspaceId.length === 0 || scope.ownerNamespace.length === 0) {
    throw new Error('图书数据范围无效')
  }
  return scope
}

function positiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0
}

function validateCreatePage(page: CreateBookInput['pages'][number], index: number): void {
  if (page.page !== index + 1) throw new Error('书页序号不一致')
  if (!positiveFinite(page.width) || !positiveFinite(page.height)) throw new Error('书页尺寸无效')
  if (![0, 90, 180, 270].includes(page.rotation)) throw new Error('书页旋转角度无效')
}

function validateCreateInput(input: CreateBookInput): CreateBookInput {
  if (!isBookId(input.id)) throw new Error('图书编号无效')
  if (input.pageCount !== input.pages.length || input.pageCount < 1) throw new Error('书页数量不一致')
  for (const [index, page] of input.pages.entries()) validateCreatePage(page, index)
  return { ...input, scope: checkedScope(input.scope) }
}

async function selectBookRow(client: BusinessModels, scope: BookScope, bookId: string): Promise<Row | null> {
  return client.book.findFirst({ where: { id: bookId, ...scopeWhere(scope) } })
}

async function listBooks(client: BusinessModels, scope: BookScope): Promise<BookRecord[]> {
  const rows = await client.book.findMany({
    where: scopeWhere(checkedScope(scope)),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  return rows.map(bookRecord)
}

async function bookDetail(
  client: BusinessModels,
  scope: BookScope,
  bookId: string,
): Promise<BookDetailRecord | null> {
  const row = await selectBookRow(client, checkedScope(scope), bookId)
  if (!row) return null
  const pages = await client.bookPage.findMany({
    where: { bookId },
    orderBy: [{ page: 'asc' }],
  })
  return bookDetailRecord(row, pages)
}

async function createBook(client: ConnectedBusinessClient, rawInput: CreateBookInput): Promise<BookRecord> {
  const input = validateCreateInput(rawInput)
  return client.$transaction(async (transaction) => {
    await transaction.book.create({ data: bookCreateRow(input) })
    const pages = bookPageCreateRows(input)
    const created = await transaction.bookPage.createMany({ data: pages })
    if (created.count !== pages.length) throw new Error('书页写入不完整')
    const row = await selectBookRow(transaction, input.scope, input.id)
    if (!row) throw new Error('图书创建后无法读取')
    return bookRecord(row)
  })
}

function coverPageValue(current: BookRecord, input: ConfigureBookInput): number | undefined {
  if (input.coverPage === undefined) return undefined
  if (input.coverPage > current.pageCount) {
    throw new BookError(
      'BOOK_PAGE_OUT_OF_RANGE',
      `封面页码无效：第 ${input.coverPage} 页超出范围（共 ${current.pageCount} 页）。`,
    )
  }
  return input.coverPage
}

function anchorChanges(current: BookRecord, input: ConfigureBookInput): boolean {
  const enabling = input.dailyEnabled === true && !current.dailyEnabled
  const changingTime = input.dailyTime !== undefined && input.dailyTime !== current.dailyTime
  return enabling || changingTime
}

function configureData(current: BookRecord, input: ConfigureBookInput, now: Date): Row {
  const data: Row = { version: current.version + 1, updatedAt: now }
  const coverPage = coverPageValue(current, input)
  if (coverPage !== undefined) data.coverPage = coverPage
  if (input.title !== undefined) data.title = input.title
  if (input.dailyEnabled !== undefined) data.dailyEnabled = input.dailyEnabled
  if (input.dailyTime !== undefined) data.dailyTime = input.dailyTime
  if (input.keywords !== undefined) data.keywords = [...input.keywords]
  if (anchorChanges(current, input)) data.dailyAnchor = now
  return data
}

async function configureBook(
  client: ConnectedBusinessClient,
  scope: BookScope,
  bookId: string,
  input: ConfigureBookInput,
): Promise<BookRecord> {
  const checked = checkedScope(scope)
  return client.$transaction(async (transaction) => {
    const existing = await selectBookRow(transaction, checked, bookId)
    if (!existing) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
    const current = bookRecord(existing)
    if (current.version !== input.expectedVersion) {
      throw new BookError('BOOK_VERSION_CONFLICT', '图书版本已变化，请刷新后重试。')
    }
    const data = configureData(current, input, new Date())
    const updated = await transaction.book.updateMany({
      where: { id: bookId, ...scopeWhere(checked), version: input.expectedVersion },
      data,
    })
    if (updated.count !== 1) {
      const again = await selectBookRow(transaction, checked, bookId)
      if (!again) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
      throw new BookError('BOOK_VERSION_CONFLICT', '图书版本已变化，请刷新后重试。')
    }
    const row = await selectBookRow(transaction, checked, bookId)
    if (!row) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
    return bookRecord(row)
  })
}

async function findPageImage(
  client: BusinessModels,
  lookup: PageImageLookup,
): Promise<BookPageImageRecord | null> {
  const row = await client.bookPageImage.findFirst({
    where: { bookId: lookup.bookId, page: lookup.page, variant: lookup.variant },
  })
  return row ? bookPageImageRecord(row) : null
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
}

async function savePageImage(
  client: ConnectedBusinessClient,
  input: CreatePageImageInput,
): Promise<BookPageImageRecord> {
  const id = `bpi_${randomUUID()}`
  try {
    const row = await client.bookPageImage.create({ data: pageImageCreateRow(input, id) })
    return bookPageImageRecord(row)
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const existing = await findPageImage(client, {
      bookId: input.bookId,
      page: input.page,
      variant: input.variant,
    })
    if (!existing) throw error
    return existing
  }
}

function validStudioReferences(references: StudioState['references']): boolean {
  return (
    references === undefined ||
    (Array.isArray(references) &&
      references.every(
        (ref) =>
          ref &&
          typeof ref.id === 'string' &&
          typeof ref.account === 'string' &&
          typeof ref.caption === 'string',
      ))
  )
}

function validStudioFields(record: Partial<StudioState>): boolean {
  return (
    record.schemaVersion === 1 &&
    validStudioReferences(record.references) &&
    Array.isArray(record.ideas) &&
    Array.isArray(record.drafts) &&
    (record.activeDraft === null || typeof record.activeDraft === 'string') &&
    typeof record.updatedAt === 'string'
  )
}

function studioStateOf(value: unknown): StudioState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('图书工作室状态损坏')
  }
  const record = value as Partial<StudioState>
  if (!validStudioFields(record)) throw new Error('图书工作室状态损坏')
  return record as StudioState
}

async function loadStudio(
  client: BusinessModels,
  scope: BookScope,
  bookId: string,
): Promise<StudioRow | null> {
  const row = await client.bookStudioState.findFirst({
    where: { bookId, ...scopeWhere(checkedScope(scope)) },
  })
  if (!row) return null
  return { version: Number(row.version), state: studioStateOf(row.state) }
}

function studioConflict(): never {
  throw new BookError('BOOK_DRAFT_REVISION_CONFLICT', '制作任务已更新，请刷新后操作。')
}

async function saveStudioState(
  client: ConnectedBusinessClient,
  scope: BookWriteScope,
  bookId: string,
  expectedVersion: number,
  state: StudioState,
): Promise<number> {
  const checked = checkedScope(scope)
  return client.$transaction(async (transaction) => {
    const book = await selectBookRow(transaction, checked, bookId)
    if (!book) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
    await lockBatchWrite(transaction, scope, bookId)
    if (expectedVersion === 0) {
      try {
        const created = await transaction.bookStudioState.create({
          data: {
            id: `bss_${randomUUID()}`,
            bookId,
            workspaceId: checked.workspaceId,
            ownerNamespace: checked.ownerNamespace,
            workbench: checked.workbench,
            version: 1,
            state,
            updatedAt: new Date(),
          },
        })
        return Number(created.version)
      } catch (error) {
        if (isUniqueViolation(error)) studioConflict()
        throw error
      }
    }
    const updated = await transaction.bookStudioState.updateMany({
      where: { bookId, ...scopeWhere(checked), version: expectedVersion },
      data: { version: expectedVersion + 1, state, updatedAt: new Date() },
    })
    if (updated.count !== 1) studioConflict()
    return expectedVersion + 1
  })
}

export async function connectBookStore(booksUrl: string): Promise<BookStore> {
  const client = await connectGeneratedClient('business', booksUrl)
  const creationRuns = await connectCreationRunStore(client)
  const creationBatches = await connectCreationBatchStore(client)
  return {
    ...creationRuns,
    ...bookTasks(client, booksUrl),
    ...creationBatches,
    list: (scope) => listBooks(client, scope),
    detail: (scope, bookId) => bookDetail(client, scope, bookId),
    create: (input) => createBook(client, input),
    configure: (scope, bookId, input) => configureBook(client, scope, bookId, input),
    findPageImage: (lookup) => findPageImage(client, lookup),
    savePageImage: (input) => savePageImage(client, input),
    studio: (scope, bookId) => loadStudio(client, scope, bookId),
    saveStudio: (scope, bookId, expectedVersion, state) =>
      saveStudioState(client, scope, bookId, expectedVersion, state),
    disconnect: async () => {
      await client.$disconnect().catch(() => undefined)
    },
  }
}

function bookTasks(client: ConnectedBusinessClient, url: string) {
  return {
    recentBooks(s: ProjectHistoryHttpScope) {
      return adminSqlSelect<RecentTask>(
        url,
        `SELECT id,'book' AS kind,status AS stage,book_id AS "bookId",version,updated_at AT TIME ZONE 'UTC' AS "updatedAt",task_closed AS closed
 FROM business.book_creation_runs WHERE workspace_id=$1 AND owner_namespace=$2 AND workbench='cy' AND created_by_user_id=$3
 AND coalesce(task_project_id,request->>'footageProjectId',plan->'request'->>'footageProjectId')=$4
 AND (task_closed OR (removed_at IS NULL AND status='completed')) ORDER BY updated_at DESC,id DESC LIMIT 20`,
        recentScope(s),
      )
    },
    changeBook(change: TaskChange) {
      const { scope, id, action } = change
      return adminSqlTransaction(url, async (query) => {
        const row = await client.bookCreationRun.findFirst({ where: { ...taskScope(scope), id } })
        if (!row) missingTask()
        const [binding] = (
          await query(
            `SELECT coalesce(task_project_id,request->>'footageProjectId',plan->'request'->>'footageProjectId') AS project,closed_draft_revision AS revision FROM business.book_creation_runs WHERE id=$1`,
            [id],
          )
        ).rows
        if (!binding || (binding.project && binding.project !== scope.projectId)) missingTask()
        const next = visibility(change, row)
        const bookId = String(row.bookId)
        await idle(query, client, scope, bookId, row)
        const [studio] = (
          await query<{ state: StudioState }>(
            `SELECT state FROM business.book_studio_states WHERE book_id=$1 AND workspace_id=$2 AND owner_namespace=$3 AND workbench='cy' FOR SHARE`,
            [bookId, scope.workspaceId, scope.ownerNamespace],
          )
        ).rows
        const revision = action === 'delete' ? null : draftRevision(studio?.state, scope, String(row.draftId))
        checkRevision(action, revision, binding.revision)
        const saved = await query(
          `UPDATE business.book_creation_runs SET
 task_project_id=$9,closed_draft_revision=$10,task_closed=$4,removed_at=$5,removed_by_user_id=$6,updated_at=$7
 WHERE id=$1 AND version=$2 AND updated_at=$3 AND task_closed=$8 AND (removed_at IS NOT NULL)=$8`,
          [...taskParams(change, next), scope.projectId, next.closed ? revision : null],
        )
        if (!saved.rowCount) taskConflict()
        return next.updatedAt
      })
    },
  }
}
