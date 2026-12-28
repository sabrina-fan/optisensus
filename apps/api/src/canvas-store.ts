import { randomUUID } from 'node:crypto'
import {
  connectGeneratedClient,
  type BusinessModels,
  type BusinessTransaction,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  CanvasError,
  createCanvasExportPackage,
  createEmptyCanvasDocument,
  documentForSave,
  parseCanvasDocument,
  parseCanvasPackage,
  type CanvasExportPackage,
  type CanvasProject,
  type ImportedCanvasArchiveProject,
  type CanvasProjectSummary,
  type CanvasScope,
} from './canvas/index.js'
import {
  parseExpectedVersion,
  parseExportTimestamp,
  parseProjectId,
  parseProjectName,
} from './canvas/scope.js'
import {
  checkedScope,
  createRowData,
  importedRowData,
  projectView,
  scopeWhere,
  summaryView,
  type Row,
  versionField,
} from './canvas-store-records.js'

type CanvasCreateInput = {
  scope: CanvasScope
  name: unknown
  document?: unknown
}

type CanvasOpenInput = { scope: CanvasScope; projectId: unknown }
type CanvasListInput = { scope: CanvasScope; includeDeleted?: unknown }
type CanvasRenameInput = {
  scope: CanvasScope
  projectId: unknown
  expectedVersion: unknown
  name: unknown
}
type CanvasSaveDocumentInput = {
  scope: CanvasScope
  projectId: unknown
  expectedVersion: unknown
  document: unknown
}
type CanvasCopyInput = {
  scope: CanvasScope
  projectId: unknown
  expectedVersion: unknown
  name: unknown
}
type CanvasDeleteInput = {
  scope: CanvasScope
  projectId: unknown
  expectedVersion: unknown
}
type CanvasImportInput = {
  scope: CanvasScope
  package: unknown
  mediaDigests?: unknown
}
type CanvasImportArchiveInput = {
  scope: CanvasScope
  projects: readonly ImportedCanvasArchiveProject[]
}
type CanvasExportInput = {
  scope: CanvasScope
  projectIds?: unknown
  exportedAt?: unknown
}

export type CanvasStore = {
  create(input: CanvasCreateInput): Promise<CanvasProject>
  open(input: CanvasOpenInput): Promise<CanvasProject>
  list(input: CanvasListInput): Promise<CanvasProjectSummary[]>
  rename(input: CanvasRenameInput): Promise<CanvasProject>
  saveDocument(input: CanvasSaveDocumentInput, onSaved?: OnSaved): Promise<CanvasProject>
  saveDocumentLocked<State>(
    input: CanvasSaveDocumentInput,
    hooks: CanvasLockedSaveHooks<State>,
  ): Promise<CanvasProject>
  copy(input: CanvasCopyInput): Promise<CanvasProject>
  softDelete(input: CanvasDeleteInput, onDeleted?: OnSaved): Promise<CanvasProjectSummary>
  importPackage(input: CanvasImportInput): Promise<CanvasProject[]>
  importArchive(input: CanvasImportArchiveInput): Promise<CanvasProject[]>
  exportPackage(input: CanvasExportInput): Promise<CanvasExportPackage>
  disconnect(): Promise<void>
}

async function activeRow(canvasClient: BusinessModels, scope: CanvasScope, projectId: string): Promise<Row> {
  const row = await canvasClient.canvasProject.findFirst({
    where: { id: projectId, ...scopeWhere(scope), status: 'active' },
  })
  if (!row) throw new CanvasError('CANVAS_PROJECT_NOT_FOUND', '画布项目不存在')
  return row
}

type OnSaved = (tx: Pick<BusinessTransaction, '$queryRaw'>) => Promise<void>

export type CanvasLockedDocumentSave = {
  current: CanvasProject
  persist(document: unknown): Promise<CanvasProject>
  runInTransaction<T>(run: (transaction: BusinessTransaction) => Promise<T>): Promise<T>
}

export type CanvasLockedSaveHooks<State> = {
  state: State
  run(locked: CanvasLockedDocumentSave, state: State): Promise<CanvasProject>
  abort?(state: State): Promise<void>
}

type TransactionOptions = { maxWait?: number; timeout?: number }

function transactionWithOptions<T>(
  canvasClient: ConnectedBusinessClient,
  run: (transaction: BusinessTransaction) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  const transaction = canvasClient.$transaction.bind(canvasClient) as unknown as (
    callback: (transaction: BusinessTransaction) => Promise<T>,
    transactionOptions?: TransactionOptions,
  ) => Promise<T>
  return transaction(run, options)
}

async function lockActiveRow(
  transaction: BusinessTransaction,
  scope: CanvasScope,
  projectId: string,
): Promise<void> {
  const [locked] = await transaction.$queryRaw<{ column1: boolean | null }[]>`
    VALUES (business.lock_canvas_project(${JSON.stringify({
      canvasId: projectId,
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
    })}::jsonb))
  `
  if (locked?.column1 !== true) {
    throw new CanvasError('CANVAS_PROJECT_NOT_FOUND', '画布项目不存在')
  }
}

type PrepareUpdate = (existing: Row) => Row | Promise<Row>

async function updateActiveRow(
  canvasClient: ConnectedBusinessClient,
  { scope, projectId, expectedVersion }: { scope: CanvasScope; projectId: string; expectedVersion: number },
  prepare: PrepareUpdate,
  onSaved?: OnSaved,
): Promise<Row> {
  return canvasClient.$transaction(async (transaction) => {
    await lockActiveRow(transaction, scope, projectId)
    const existing = await activeRow(transaction, scope, projectId)
    if (versionField(existing) !== expectedVersion) {
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
    }
    const data = await prepare(existing)
    const updated = await transaction.canvasProject.updateMany({
      where: {
        id: projectId,
        ...scopeWhere(scope),
        status: 'active',
        version: expectedVersion,
      },
      data,
    })
    if (updated.count === 0) {
      await activeRow(transaction, scope, projectId)
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
    }
    await onSaved?.(transaction)
    return { ...existing, ...data }
  })
}

async function saveCanvasDocumentLocked<State>(
  canvasClient: ConnectedBusinessClient,
  input: CanvasSaveDocumentInput,
  hooks: CanvasLockedSaveHooks<State>,
): Promise<CanvasProject> {
  const scope = checkedScope(input.scope)
  const projectId = parseProjectId(input.projectId)
  const expectedVersion = parseExpectedVersion(input.expectedVersion)
  try {
    return await transactionWithOptions(
      canvasClient,
      async (transaction) => {
        await lockActiveRow(transaction, scope, projectId)
        const row = await activeRow(transaction, scope, projectId)
        const current = projectView(row)
        const locked: CanvasLockedDocumentSave = {
          current,
          runInTransaction: (run) => run(transaction),
          async persist(document) {
            if (versionField(row) !== expectedVersion) {
              throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
            }
            const next = documentForSave(current.document, document)
            const now = new Date()
            const updated = await transaction.canvasProject.updateMany({
              where: {
                id: projectId,
                ...scopeWhere(scope),
                status: 'active',
                version: expectedVersion,
              },
              data: { document: next, version: expectedVersion + 1, updatedAt: now },
            })
            if (updated.count !== 1) {
              throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
            }
            return projectView({ ...row, document: next, version: expectedVersion + 1, updatedAt: now })
          },
        }
        return hooks.run(locked, hooks.state)
      },
      { maxWait: 10_000, timeout: 30_000 },
    )
  } catch (error) {
    if (hooks.abort) {
      try {
        await hooks.abort(hooks.state)
      } catch {
        // 保留原始保存失败，补偿 outbox 仍由既有对账流程处理。
      }
    }
    throw error
  }
}

async function createCanvas(
  canvasClient: ConnectedBusinessClient,
  input: CanvasCreateInput,
): Promise<CanvasProject> {
  const scope = checkedScope(input.scope)
  const name = parseProjectName(input.name)
  const document =
    input.document === undefined ? createEmptyCanvasDocument() : parseCanvasDocument(input.document)
  const row = await canvasClient.canvasProject.create({
    data: createRowData(scope, `prj_${randomUUID()}`, name, document, new Date()),
  })
  return projectView(row)
}

async function openCanvas(
  canvasClient: ConnectedBusinessClient,
  input: CanvasOpenInput,
): Promise<CanvasProject> {
  const scope = checkedScope(input.scope)
  const projectId = parseProjectId(input.projectId)
  return projectView(await activeRow(canvasClient, scope, projectId))
}

async function listCanvases(
  canvasClient: ConnectedBusinessClient,
  input: CanvasListInput,
): Promise<CanvasProjectSummary[]> {
  const scope = checkedScope(input.scope)
  if (input.includeDeleted !== undefined && typeof input.includeDeleted !== 'boolean') {
    throw new CanvasError('INVALID_CANVAS_INPUT', 'includeDeleted 必须是布尔值')
  }
  const includeDeleted = input.includeDeleted ?? false
  const rows = await canvasClient.canvasProject.findMany({
    where: {
      ...scopeWhere(scope),
      ...(includeDeleted ? {} : { status: 'active' }),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(summaryView)
}

async function renameCanvas(
  canvasClient: ConnectedBusinessClient,
  input: CanvasRenameInput,
): Promise<CanvasProject> {
  const scope = checkedScope(input.scope)
  const projectId = parseProjectId(input.projectId)
  const expectedVersion = parseExpectedVersion(input.expectedVersion)
  const name = parseProjectName(input.name)
  const row = await updateActiveRow(canvasClient, { scope, projectId, expectedVersion }, (existing) => {
    const document = parseCanvasDocument(existing.document)
    document.autoTitlePending = false
    return { name, document, version: expectedVersion + 1, updatedAt: new Date() }
  })
  return projectView(row)
}

async function saveCanvasDocument(
  canvasClient: ConnectedBusinessClient,
  input: CanvasSaveDocumentInput,
  onSaved?: OnSaved,
): Promise<CanvasProject> {
  const scope = checkedScope(input.scope)
  const projectId = parseProjectId(input.projectId)
  const expectedVersion = parseExpectedVersion(input.expectedVersion)
  const row = await updateActiveRow(
    canvasClient,
    { scope, projectId, expectedVersion },
    (existing) => ({
      document: documentForSave(parseCanvasDocument(existing.document), input.document),
      version: expectedVersion + 1,
      updatedAt: new Date(),
    }),
    onSaved,
  )
  return projectView(row)
}

async function copyCanvas(
  canvasClient: ConnectedBusinessClient,
  input: CanvasCopyInput,
): Promise<CanvasProject> {
  const scope = checkedScope(input.scope)
  const projectId = parseProjectId(input.projectId)
  const expectedVersion = parseExpectedVersion(input.expectedVersion)
  const name = parseProjectName(input.name)
  return canvasClient.$transaction(async (transaction) => {
    await lockActiveRow(transaction, scope, projectId)
    const source = await activeRow(transaction, scope, projectId)
    if (versionField(source) !== expectedVersion) {
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
    }
    const document = parseCanvasDocument(source.document)
    document.autoTitlePending = false
    const row = await transaction.canvasProject.create({
      data: createRowData(scope, `prj_${randomUUID()}`, name, document, new Date()),
    })
    return projectView(row)
  })
}

async function softDeleteCanvas(
  canvasClient: ConnectedBusinessClient,
  input: CanvasDeleteInput,
  onDeleted?: OnSaved,
): Promise<CanvasProjectSummary> {
  const scope = checkedScope(input.scope)
  const projectId = parseProjectId(input.projectId)
  const expectedVersion = parseExpectedVersion(input.expectedVersion)
  const row = await updateActiveRow(
    canvasClient,
    { scope, projectId, expectedVersion },
    () => {
      const now = new Date()
      return {
        status: 'deleted',
        deletedAt: now,
        updatedAt: now,
        version: expectedVersion + 1,
      }
    },
    onDeleted,
  )
  return summaryView(row)
}

async function importCanvasPackage(
  canvasClient: ConnectedBusinessClient,
  input: CanvasImportInput,
): Promise<CanvasProject[]> {
  const scope = checkedScope(input.scope)
  const options =
    input.mediaDigests === undefined
      ? {}
      : { mediaDigests: input.mediaDigests as Readonly<Record<string, string>> }
  const imported = parseCanvasPackage(input.package, options)
  const now = new Date()
  const prepared = imported.map((item) => importedRowData(scope, `prj_${randomUUID()}`, item, now))
  const rows = await canvasClient.$transaction(async (transaction) => {
    const created: Row[] = []
    for (const data of prepared) {
      created.push(await transaction.canvasProject.create({ data }))
    }
    return created
  })
  return rows.map(projectView)
}

async function importCanvasArchive(
  canvasClient: ConnectedBusinessClient,
  input: CanvasImportArchiveInput,
): Promise<CanvasProject[]> {
  const scope = checkedScope(input.scope)
  if (!Array.isArray(input.projects) || input.projects.length === 0) {
    throw new CanvasError('INVALID_CANVAS_INPUT', '导入画布列表必须是非空数组')
  }
  const ids = new Set<string>()
  const now = new Date()
  const prepared = input.projects.map((item) => {
    const id = parseProjectId(item.id)
    if (ids.has(id)) {
      throw new CanvasError('INVALID_CANVAS_INPUT', `导入画布 ID 重复：${id}`)
    }
    ids.add(id)
    if (typeof item.project !== 'object' || item.project === null) {
      throw new CanvasError('INVALID_CANVAS_INPUT', '导入画布内容必须是对象')
    }
    return importedRowData(scope, id, item.project, now)
  })
  const rows = await canvasClient.$transaction(async (transaction) => {
    const existing = await transaction.canvasProject.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true },
    })
    if (existing.length > 0) {
      throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目 ID 已存在')
    }
    const created: Row[] = []
    for (const data of prepared) {
      created.push(await transaction.canvasProject.create({ data }))
    }
    return created
  })
  return rows.map(projectView)
}

async function exportProjects(
  canvasClient: ConnectedBusinessClient,
  scope: CanvasScope,
  projectIds: unknown,
): Promise<CanvasProject[]> {
  if (projectIds === undefined) {
    const rows = await canvasClient.canvasProject.findMany({
      where: { ...scopeWhere(scope), status: 'active' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
    return rows.map(projectView)
  }
  if (!Array.isArray(projectIds) || projectIds.length === 0) {
    throw new CanvasError('INVALID_CANVAS_INPUT', '导出项目 ID 列表必须是非空数组')
  }
  const seen = new Set<string>()
  const projects: CanvasProject[] = []
  for (const rawId of projectIds) {
    const projectId = parseProjectId(rawId)
    if (seen.has(projectId)) {
      throw new CanvasError('INVALID_CANVAS_INPUT', `导出项目 ID 重复：${projectId}`)
    }
    seen.add(projectId)
    projects.push(projectView(await activeRow(canvasClient, scope, projectId)))
  }
  return projects
}

async function exportCanvasPackage(
  canvasClient: ConnectedBusinessClient,
  input: CanvasExportInput,
): Promise<CanvasExportPackage> {
  const scope = checkedScope(input.scope)
  const exportedAt =
    input.exportedAt === undefined ? new Date().toISOString() : parseExportTimestamp(input.exportedAt)
  const projects = await exportProjects(canvasClient, scope, input.projectIds)
  return createCanvasExportPackage({ projects, exportedAt })
}

export async function connectCanvasStore(canvasUrl: string): Promise<CanvasStore> {
  const canvasClient = await connectGeneratedClient('business', canvasUrl)
  return {
    create: (input) => createCanvas(canvasClient, input),
    open: (input) => openCanvas(canvasClient, input),
    list: (input) => listCanvases(canvasClient, input),
    rename: (input) => renameCanvas(canvasClient, input),
    saveDocument: (input, onSaved) => saveCanvasDocument(canvasClient, input, onSaved),
    saveDocumentLocked: (input, hooks) => saveCanvasDocumentLocked(canvasClient, input, hooks),
    copy: (input) => copyCanvas(canvasClient, input),
    softDelete: (input, onDeleted) => softDeleteCanvas(canvasClient, input, onDeleted),
    importPackage: (input) => importCanvasPackage(canvasClient, input),
    importArchive: (input) => importCanvasArchive(canvasClient, input),
    exportPackage: (input) => exportCanvasPackage(canvasClient, input),
    disconnect: () => canvasClient.$disconnect(),
  }
}
