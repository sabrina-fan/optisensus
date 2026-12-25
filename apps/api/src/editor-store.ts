import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  editorPauseAnalysisRecord,
  editorPauseAnalysisRow,
  editorRevisionRecord,
  editorRevisionRow,
  type EditorRow,
} from './editor-records.js'
import type { EditorPauseTrimAnalysisRecord, EditorRevisionRecord, EditorScope } from './editor/types.js'

type RawExecutor = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>
}

type AppendEditorRevisionInput = {
  scope: EditorScope
  expectedRevision: number
  record: EditorRevisionRecord
}

type AppendEditorRevisionResult =
  | { kind: 'created'; record: EditorRevisionRecord }
  | { kind: 'stale'; currentRevision: number }
  | { kind: 'not_initialized' }
  | { kind: 'conflict' }

type CreateInitialRevisionResult =
  | { kind: 'created'; record: EditorRevisionRecord }
  | { kind: 'exists'; currentRevision: number }

export type EditorStore = {
  listRevisions(scope: EditorScope): Promise<EditorRevisionRecord[]>
  findRevision(scope: EditorScope, revision: number): Promise<EditorRevisionRecord | null>
  findCurrent(scope: EditorScope): Promise<EditorRevisionRecord | null>
  createInitial(scope: EditorScope, record: EditorRevisionRecord): Promise<CreateInitialRevisionResult>
  appendRevision(input: AppendEditorRevisionInput): Promise<AppendEditorRevisionResult>
  createPauseTrimAnalysis(record: EditorPauseTrimAnalysisRecord): Promise<EditorPauseTrimAnalysisRecord>
  findPauseTrimAnalysis(scope: EditorScope, analysisId: string): Promise<EditorPauseTrimAnalysisRecord | null>
  disconnect(): Promise<void>
}

function checkedScope(scope: EditorScope): EditorScope {
  if (
    scope.workbench !== 'cy' ||
    scope.workspaceId.length === 0 ||
    scope.ownerNamespace.length === 0 ||
    scope.projectId.length === 0
  ) {
    throw new Error('工程剪辑数据范围无效')
  }
  return scope
}

function scopeWhere(scope: EditorScope): EditorRow {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function lockKey(scope: EditorScope): string {
  return `editor:${scope.workspaceId}:${scope.ownerNamespace}:${scope.projectId}:revisions`
}

async function lockProject(tx: BusinessModels, scope: EditorScope): Promise<void> {
  const raw = tx as unknown as RawExecutor
  await raw.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${lockKey(scope)})::bigint)::text)`
}

async function currentRow(client: BusinessModels, scope: EditorScope): Promise<EditorRow | null> {
  return client.projectEditingRevision.findFirst({
    where: scopeWhere(scope),
    orderBy: [{ revision: 'desc' }, { id: 'desc' }],
  })
}

async function createInitialRow(
  client: ConnectedBusinessClient,
  scope: EditorScope,
  record: EditorRevisionRecord,
): Promise<CreateInitialRevisionResult> {
  return client.$transaction(async (tx) => {
    await lockProject(tx, scope)
    const existing = await currentRow(tx, scope)
    if (existing) {
      return { kind: 'exists', currentRevision: Number(existing.revision) }
    }
    const row = await tx.projectEditingRevision.create({ data: editorRevisionRow(record) })
    return { kind: 'created', record: editorRevisionRecord(row) }
  })
}

async function appendRevisionRow(
  client: ConnectedBusinessClient,
  input: AppendEditorRevisionInput,
): Promise<AppendEditorRevisionResult> {
  return client.$transaction(async (tx) => {
    await lockProject(tx, input.scope)
    const existing = await currentRow(tx, input.scope)
    if (!existing) return { kind: 'not_initialized' }
    const currentRevision = Number(existing.revision)
    if (currentRevision !== input.expectedRevision) {
      return { kind: 'stale', currentRevision }
    }
    if (input.record.revision !== currentRevision + 1) return { kind: 'conflict' }
    const row = await tx.projectEditingRevision.create({ data: editorRevisionRow(input.record) })
    return { kind: 'created', record: editorRevisionRecord(row) }
  })
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown }).code === 'P2002'
}

async function resolveInitialRace(
  client: ConnectedBusinessClient,
  scope: EditorScope,
  error: unknown,
): Promise<CreateInitialRevisionResult> {
  if (!isUniqueViolation(error)) throw error
  const existing = await currentRow(client, scope)
  if (!existing) throw error
  return { kind: 'exists', currentRevision: Number(existing.revision) }
}

async function resolveAppendRace(
  client: ConnectedBusinessClient,
  input: AppendEditorRevisionInput,
  error: unknown,
): Promise<AppendEditorRevisionResult> {
  if (!isUniqueViolation(error)) throw error
  const existing = await currentRow(client, input.scope)
  if (!existing) return { kind: 'not_initialized' }
  const currentRevision = Number(existing.revision)
  return currentRevision !== input.expectedRevision
    ? { kind: 'stale', currentRevision }
    : { kind: 'conflict' }
}

export async function connectEditorStore(projectUrl: string): Promise<EditorStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    async listRevisions(scope) {
      const checked = checkedScope(scope)
      const rows = await client.projectEditingRevision.findMany({
        where: scopeWhere(checked),
        orderBy: [{ revision: 'desc' }, { id: 'asc' }],
      })
      return rows.map(editorRevisionRecord)
    },
    async findRevision(scope, revision) {
      const checked = checkedScope(scope)
      const row = await client.projectEditingRevision.findFirst({
        where: { ...scopeWhere(checked), revision },
      })
      return row ? editorRevisionRecord(row) : null
    },
    async findCurrent(scope) {
      const checked = checkedScope(scope)
      const row = await currentRow(client, checked)
      return row ? editorRevisionRecord(row) : null
    },
    async createInitial(scope, record) {
      const checked = checkedScope(scope)
      try {
        return await createInitialRow(client, checked, record)
      } catch (error) {
        return resolveInitialRace(client, checked, error)
      }
    },
    async appendRevision(input) {
      const checked = checkedScope(input.scope)
      try {
        return await appendRevisionRow(client, { ...input, scope: checked })
      } catch (error) {
        return resolveAppendRace(client, { ...input, scope: checked }, error)
      }
    },
    async createPauseTrimAnalysis(record) {
      const checked = checkedScope(record.scope)
      const row = await client.projectPauseTrimAnalysis.create({
        data: editorPauseAnalysisRow({ ...record, scope: checked }),
      })
      return editorPauseAnalysisRecord(row)
    },
    async findPauseTrimAnalysis(scope, analysisId) {
      const checked = checkedScope(scope)
      const row = await client.projectPauseTrimAnalysis.findFirst({
        where: { ...scopeWhere(checked), id: analysisId },
      })
      return row ? editorPauseAnalysisRecord(row) : null
    },
    async disconnect() {
      await client.$disconnect()
    },
  }
}
