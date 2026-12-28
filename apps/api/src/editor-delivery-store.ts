import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import { editorRevisionRow } from './editor-records.js'
import type { EditorRevisionRecord } from './editor/types.js'
import {
  exportItemRecord,
  exportItemRow,
  exportRecord,
  exportRow,
  handoffRecord,
  handoffRow,
} from './editor-delivery/records.js'
import type {
  EditorDeliveryScope,
  ExportItemRecord,
  ExportItemUpdate,
  ExportRecord,
  HandoffRecord,
  HandoffScope,
  HandoffSourceKind,
} from './editor-delivery/types.js'

type RawExecutor = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>
}

type HandoffSourceKey = {
  sourceKind: HandoffSourceKind
  sourceId: string
  sourceVersion: number
}

type CreateHandoffWithProjectInput = {
  handoff: HandoffRecord
  editorRecord: EditorRevisionRecord
}

type CreateHandoffResult =
  | { kind: 'created'; handoff: HandoffRecord }
  | { kind: 'reused'; handoff: HandoffRecord }

type CreateExportResult = { created: boolean; record: ExportRecord }

export type EditorDeliveryStore = {
  findHandoffBySource(scope: HandoffScope, key: HandoffSourceKey): Promise<HandoffRecord | null>
  findHandoffByTarget(scope: HandoffScope, projectId: string): Promise<HandoffRecord | null>
  listHandoffs(scope: HandoffScope, projectId: string): Promise<HandoffRecord[]>
  createHandoffWithProject(input: CreateHandoffWithProjectInput): Promise<CreateHandoffResult>
  deleteHandoffTarget(scope: HandoffScope, handoffId: string, targetProjectId: string): Promise<boolean>
  createExport(record: ExportRecord): Promise<CreateExportResult>
  findExport(scope: EditorDeliveryScope, exportId: string): Promise<ExportRecord | null>
  listExports(scope: EditorDeliveryScope): Promise<ExportRecord[]>
  updateExportItem(
    scope: EditorDeliveryScope,
    exportId: string,
    itemId: string,
    update: ExportItemUpdate,
  ): Promise<ExportItemRecord | null>
  disconnect(): Promise<void>
}

type Row = Record<string, unknown>

function checkedHandoffScope(scope: HandoffScope): HandoffScope {
  if (scope.workbench !== 'cy' || scope.workspaceId.length === 0 || scope.ownerNamespace.length === 0) {
    throw new Error('工程交接数据范围无效')
  }
  return scope
}

function checkedDeliveryScope(scope: EditorDeliveryScope): EditorDeliveryScope {
  checkedHandoffScope(scope)
  if (scope.projectId.length === 0) throw new Error('工程导出数据范围无效')
  return scope
}

function handoffScopeWhere(scope: HandoffScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

function deliveryScopeWhere(scope: EditorDeliveryScope): Row {
  return { ...handoffScopeWhere(scope), projectId: scope.projectId }
}

function sourceWhere(scope: HandoffScope, key: HandoffSourceKey): Row {
  return {
    ...handoffScopeWhere(scope),
    sourceKind: key.sourceKind,
    sourceId: key.sourceId,
    sourceVersion: key.sourceVersion,
  }
}

function lockKeyOf(scope: HandoffScope, key: HandoffSourceKey): string {
  return [
    'handoff',
    scope.workspaceId,
    scope.ownerNamespace,
    scope.workbench,
    key.sourceKind,
    key.sourceId,
    key.sourceVersion,
  ].join(':')
}

async function lockSource(tx: BusinessModels, scope: HandoffScope, key: HandoffSourceKey): Promise<void> {
  const raw = tx as unknown as RawExecutor
  await raw.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${lockKeyOf(scope, key)})::bigint)::text)`
}

function sourceKeyOf(handoff: HandoffRecord): HandoffSourceKey {
  return {
    sourceKind: handoff.sourceKind,
    sourceId: handoff.sourceId,
    sourceVersion: handoff.sourceVersion,
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown }).code === 'P2002'
}

async function findSourceRow(
  client: BusinessModels,
  scope: HandoffScope,
  key: HandoffSourceKey,
): Promise<HandoffRecord | null> {
  const row = await client.projectHandoff.findFirst({ where: sourceWhere(scope, key) })
  return row ? handoffRecord(row) : null
}

async function createHandoffTransaction(
  client: ConnectedBusinessClient,
  scope: HandoffScope,
  input: CreateHandoffWithProjectInput,
): Promise<CreateHandoffResult> {
  const { handoff, editorRecord } = input
  return client.$transaction(async (tx) => {
    const key = sourceKeyOf(handoff)
    await lockSource(tx, scope, key)
    const existing = await findSourceRow(tx, scope, key)
    if (existing) return { kind: 'reused', handoff: existing }
    await tx.project.create({
      data: {
        id: handoff.targetProjectId,
        workspaceId: handoff.workspaceId,
        workbench: handoff.workbench,
        ownerNamespace: handoff.ownerNamespace,
        name: handoff.targetProjectName,
        version: 1,
      },
    })
    await tx.projectEditingRevision.create({ data: editorRevisionRow(editorRecord) })
    const row = await tx.projectHandoff.create({ data: handoffRow(handoff) })
    return { kind: 'created', handoff: handoffRecord(row) }
  })
}

async function resolveHandoffRace(
  client: ConnectedBusinessClient,
  scope: HandoffScope,
  input: CreateHandoffWithProjectInput,
  error: unknown,
): Promise<CreateHandoffResult> {
  if (!isUniqueViolation(error)) throw error
  const existing = await findSourceRow(client, scope, sourceKeyOf(input.handoff))
  if (existing) return { kind: 'reused', handoff: existing }
  throw error
}

async function itemsOfExports(client: BusinessModels, rows: readonly Row[]): Promise<ExportRecord[]> {
  const ids = rows.map((row) => String(row.id))
  if (ids.length === 0) return []
  const itemRows = await client.projectExportItem.findMany({
    where: { exportId: { in: ids } },
    orderBy: [{ kind: 'asc' }, { id: 'asc' }],
  })
  const grouped = new Map<string, Row[]>()
  for (const item of itemRows) {
    const exportId = String(item.exportId)
    const list = grouped.get(exportId) ?? []
    list.push(item)
    grouped.set(exportId, list)
  }
  return rows.map((row) => exportRecord(row, grouped.get(String(row.id)) ?? []))
}

function updateDataOf(update: ExportItemUpdate, now: Date): Row {
  const data: Row = { status: update.status, updatedAt: now }
  if (update.byteSize !== undefined) {
    data.byteSize = update.byteSize === null ? null : BigInt(update.byteSize)
  }
  if (update.sha256 !== undefined) data.sha256 = update.sha256
  if (update.platformVersionId !== undefined) data.platformVersionId = update.platformVersionId
  if (update.errorCode !== undefined) data.errorCode = update.errorCode
  if (update.errorMessage !== undefined) data.errorMessage = update.errorMessage
  if (update.markAttempt) data.attemptCount = { increment: 1 }
  return data
}

type HandoffStoreMethods = Pick<
  EditorDeliveryStore,
  | 'findHandoffBySource'
  | 'findHandoffByTarget'
  | 'listHandoffs'
  | 'createHandoffWithProject'
  | 'deleteHandoffTarget'
>

type ExportStoreMethods = Pick<
  EditorDeliveryStore,
  'createExport' | 'findExport' | 'listExports' | 'updateExportItem'
>

type BusinessClient = Awaited<ReturnType<typeof connectGeneratedClient>>

async function findHandoffByTargetOf(
  client: BusinessClient,
  scope: HandoffScope,
  projectId: string,
): Promise<HandoffRecord | null> {
  const checked = checkedHandoffScope(scope)
  const row = await client.projectHandoff.findFirst({
    where: { ...handoffScopeWhere(checked), targetProjectId: projectId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return row ? handoffRecord(row) : null
}

async function listHandoffsOf(
  client: BusinessClient,
  scope: HandoffScope,
  projectId: string,
): Promise<HandoffRecord[]> {
  const checked = checkedHandoffScope(scope)
  const rows = await client.projectHandoff.findMany({
    where: {
      ...handoffScopeWhere(checked),
      OR: [{ sourceProjectId: projectId }, { targetProjectId: projectId }],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  })
  return rows.map(handoffRecord)
}

async function createHandoffWithProjectOf(
  client: BusinessClient,
  input: CreateHandoffWithProjectInput,
): Promise<CreateHandoffResult> {
  const scope: HandoffScope = {
    workspaceId: input.handoff.workspaceId,
    ownerNamespace: input.handoff.ownerNamespace,
    workbench: input.handoff.workbench,
  }
  const checked = checkedHandoffScope(scope)
  try {
    return await createHandoffTransaction(client, checked, input)
  } catch (error) {
    return resolveHandoffRace(client, checked, input, error)
  }
}

async function deleteHandoffTargetOf(
  client: BusinessClient,
  scope: HandoffScope,
  handoffId: string,
  targetProjectId: string,
): Promise<boolean> {
  const checked = checkedHandoffScope(scope)
  return client.$transaction(async (tx) => {
    const existing = await tx.projectHandoff.findFirst({
      where: { id: handoffId, ...handoffScopeWhere(checked), targetProjectId },
    })
    if (!existing) return false
    await tx.projectHandoff.deleteMany({ where: { id: handoffId, ...handoffScopeWhere(checked) } })
    await tx.projectEditingRevision.deleteMany({
      where: { ...handoffScopeWhere(checked), projectId: targetProjectId },
    })
    await tx.project.deleteMany({ where: { id: targetProjectId, ...handoffScopeWhere(checked) } })
    return true
  })
}

function handoffMethodsOf(client: BusinessClient): HandoffStoreMethods {
  return {
    findHandoffBySource: (scope, key) => findSourceRow(client, checkedHandoffScope(scope), key),
    findHandoffByTarget: (scope, projectId) => findHandoffByTargetOf(client, scope, projectId),
    listHandoffs: (scope, projectId) => listHandoffsOf(client, scope, projectId),
    createHandoffWithProject: (input) => createHandoffWithProjectOf(client, input),
    deleteHandoffTarget: (scope, handoffId, targetProjectId) =>
      deleteHandoffTargetOf(client, scope, handoffId, targetProjectId),
  }
}

async function createExportOf(client: BusinessClient, record: ExportRecord): Promise<CreateExportResult> {
  checkedDeliveryScope(record)
  try {
    await client.$transaction(async (tx) => {
      await tx.projectExport.create({ data: exportRow(record) })
      if (record.items.length > 0) {
        await tx.projectExportItem.createMany({ data: record.items.map(exportItemRow) })
      }
    })
    return { created: true, record }
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const existing = await findExportOf(client, record, record.id)
    if (!existing) throw error
    return { created: false, record: existing }
  }
}

async function findExportOf(
  client: BusinessClient,
  scope: EditorDeliveryScope,
  exportId: string,
): Promise<ExportRecord | null> {
  const checked = checkedDeliveryScope(scope)
  const row = await client.projectExport.findFirst({
    where: { id: exportId, ...deliveryScopeWhere(checked) },
  })
  if (!row) return null
  const itemRows = await client.projectExportItem.findMany({
    where: { exportId, ...deliveryScopeWhere(checked) },
    orderBy: [{ kind: 'asc' }, { id: 'asc' }],
  })
  return exportRecord(row, itemRows)
}

async function listExportsOf(client: BusinessClient, scope: EditorDeliveryScope): Promise<ExportRecord[]> {
  const checked = checkedDeliveryScope(scope)
  const rows = await client.projectExport.findMany({
    where: deliveryScopeWhere(checked),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  return itemsOfExports(client, rows)
}

async function updateExportItemOf(
  client: BusinessClient,
  input: {
    scope: EditorDeliveryScope
    exportId: string
    itemId: string
    update: ExportItemUpdate
  },
): Promise<ExportItemRecord | null> {
  const checked = checkedDeliveryScope(input.scope)
  const now = new Date()
  const where = { id: input.itemId, exportId: input.exportId, ...deliveryScopeWhere(checked) }
  const { updatedAt, status, attemptCount } = input.update.expected
  const updated = await client.projectExportItem.updateMany({
    where: { ...where, updatedAt: new Date(updatedAt), status, attemptCount },
    data: updateDataOf(input.update, now),
  })
  if (updated.count === 0) return null
  const row = await client.projectExportItem.findFirst({ where })
  return row ? exportItemRecord(row) : null
}

function exportMethodsOf(client: BusinessClient): ExportStoreMethods {
  return {
    createExport: (record) => createExportOf(client, record),
    findExport: (scope, exportId) => findExportOf(client, scope, exportId),
    listExports: (scope) => listExportsOf(client, scope),
    updateExportItem: (scope, exportId, itemId, update) =>
      updateExportItemOf(client, { scope, exportId, itemId, update }),
  }
}

export async function connectEditorDeliveryStore(projectUrl: string): Promise<EditorDeliveryStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    ...handoffMethodsOf(client),
    ...exportMethodsOf(client),
    async disconnect() {
      await client.$disconnect()
    },
  }
}
