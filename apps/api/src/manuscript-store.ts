import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import { manuscriptRecordOf, manuscriptRevisionRow } from './manuscript/records.js'
import type { ManuscriptRevisionRecord, ManuscriptScope } from './manuscript/types.js'

type RawExecutor = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>
}

type RawRow = Record<string, unknown>

type AppendManuscriptRevisionInput = {
  scope: ManuscriptScope
  expectedRevision: number
  record: ManuscriptRevisionRecord
}

type AppendManuscriptRevisionResult =
  | { kind: 'created'; record: ManuscriptRevisionRecord }
  | { kind: 'stale'; currentRevision: number }
  | { kind: 'not_initialized' }
  | { kind: 'conflict' }

type CreateInitialManuscriptResult =
  | { kind: 'created'; record: ManuscriptRevisionRecord }
  | { kind: 'exists'; currentRevision: number }

export type ManuscriptStore = {
  listRevisions(scope: ManuscriptScope): Promise<ManuscriptRevisionRecord[]>
  findRevision(scope: ManuscriptScope, revision: number): Promise<ManuscriptRevisionRecord | null>
  findCurrent(scope: ManuscriptScope): Promise<ManuscriptRevisionRecord | null>
  createInitial(
    scope: ManuscriptScope,
    record: ManuscriptRevisionRecord,
  ): Promise<CreateInitialManuscriptResult>
  appendRevision(input: AppendManuscriptRevisionInput): Promise<AppendManuscriptRevisionResult>
  disconnect(): Promise<void>
}

function checkedScope(scope: ManuscriptScope): ManuscriptScope {
  if (
    scope.workbench !== 'cy' ||
    scope.workspaceId.length === 0 ||
    scope.ownerNamespace.length === 0 ||
    scope.projectId.length === 0
  ) {
    throw new Error('原稿校对数据范围无效')
  }
  return scope
}

function scopeWhere(scope: ManuscriptScope): RawRow {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function lockKey(scope: ManuscriptScope): string {
  return `manuscript:${scope.workspaceId}:${scope.ownerNamespace}:${scope.projectId}:revisions`
}

async function lockProject(tx: BusinessModels, scope: ManuscriptScope): Promise<void> {
  const raw = tx as unknown as RawExecutor
  await raw.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${lockKey(scope)})::bigint)::text)`
}

async function currentRow(client: BusinessModels, scope: ManuscriptScope): Promise<RawRow | null> {
  return client.projectManuscriptRevision.findFirst({
    where: scopeWhere(scope),
    orderBy: [{ revision: 'desc' }, { id: 'desc' }],
  })
}

async function createInitialRow(
  client: ConnectedBusinessClient,
  scope: ManuscriptScope,
  record: ManuscriptRevisionRecord,
): Promise<CreateInitialManuscriptResult> {
  return client.$transaction(async (tx) => {
    await lockProject(tx, scope)
    const existing = await currentRow(tx, scope)
    if (existing) {
      return { kind: 'exists', currentRevision: Number(existing.revision) }
    }
    const row = await tx.projectManuscriptRevision.create({ data: manuscriptRevisionRow(record) })
    return { kind: 'created', record: manuscriptRecordOf(row) }
  })
}

async function appendRevisionRow(
  client: ConnectedBusinessClient,
  input: AppendManuscriptRevisionInput,
): Promise<AppendManuscriptRevisionResult> {
  return client.$transaction(async (tx) => {
    await lockProject(tx, input.scope)
    const existing = await currentRow(tx, input.scope)
    if (!existing) return { kind: 'not_initialized' }
    const currentRevision = Number(existing.revision)
    if (currentRevision !== input.expectedRevision) {
      return { kind: 'stale', currentRevision }
    }
    if (input.record.revision !== currentRevision + 1) return { kind: 'conflict' }
    const row = await tx.projectManuscriptRevision.create({
      data: manuscriptRevisionRow(input.record),
    })
    return { kind: 'created', record: manuscriptRecordOf(row) }
  })
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown }).code === 'P2002'
}

async function resolveInitialRace(
  client: ConnectedBusinessClient,
  scope: ManuscriptScope,
  error: unknown,
): Promise<CreateInitialManuscriptResult> {
  if (!isUniqueViolation(error)) throw error
  const existing = await currentRow(client, scope)
  if (!existing) throw error
  return { kind: 'exists', currentRevision: Number(existing.revision) }
}

async function resolveAppendRace(
  client: ConnectedBusinessClient,
  input: AppendManuscriptRevisionInput,
  error: unknown,
): Promise<AppendManuscriptRevisionResult> {
  if (!isUniqueViolation(error)) throw error
  const existing = await currentRow(client, input.scope)
  if (!existing) return { kind: 'not_initialized' }
  const currentRevision = Number(existing.revision)
  return currentRevision !== input.expectedRevision
    ? { kind: 'stale', currentRevision }
    : { kind: 'conflict' }
}

export async function connectManuscriptStore(projectUrl: string): Promise<ManuscriptStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    async listRevisions(scope) {
      const checked = checkedScope(scope)
      const rows = await client.projectManuscriptRevision.findMany({
        where: scopeWhere(checked),
        orderBy: [{ revision: 'desc' }, { id: 'asc' }],
      })
      return rows.map((row) => manuscriptRecordOf(row))
    },
    async findRevision(scope, revision) {
      const checked = checkedScope(scope)
      const row = await client.projectManuscriptRevision.findFirst({
        where: { ...scopeWhere(checked), revision },
      })
      return row ? manuscriptRecordOf(row) : null
    },
    async findCurrent(scope) {
      const checked = checkedScope(scope)
      const row = await currentRow(client, checked)
      return row ? manuscriptRecordOf(row) : null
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
    async disconnect() {
      await client.$disconnect()
    },
  }
}
