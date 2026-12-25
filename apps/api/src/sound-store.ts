import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import { soundExportRecord, soundExportRow, soundRevisionRecord, soundRevisionRow } from './sound-records.js'
import type { SoundExportRecord, SoundRevisionRecord, SoundScope } from './sound/types.js'

type Row = Record<string, unknown>

type RawExecutor = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>
}

type AppendSoundRevisionInput = {
  scope: SoundScope
  expectedRevision: number
  record: SoundRevisionRecord
}

type AppendSoundRevisionResult =
  | { kind: 'created'; record: SoundRevisionRecord }
  | { kind: 'stale'; currentRevision: number }
  | { kind: 'conflict' }

export type SoundStore = {
  listRevisions(scope: SoundScope): Promise<SoundRevisionRecord[]>
  findRevision(scope: SoundScope, revision: number): Promise<SoundRevisionRecord | null>
  findCurrent(scope: SoundScope): Promise<SoundRevisionRecord | null>
  appendRevision(input: AppendSoundRevisionInput): Promise<AppendSoundRevisionResult>
  createExport(record: SoundExportRecord): Promise<SoundExportRecord>
  listExports(scope: SoundScope): Promise<SoundExportRecord[]>
  findExport(scope: SoundScope, exportId: string): Promise<SoundExportRecord | null>
  disconnect(): Promise<void>
}

function checkedScope(scope: SoundScope): SoundScope {
  if (
    scope.workbench !== 'cy' ||
    scope.workspaceId.length === 0 ||
    scope.ownerNamespace.length === 0 ||
    scope.projectId.length === 0
  ) {
    throw new Error('音效数据范围无效')
  }
  return scope
}

function scopeWhere(scope: SoundScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function lockKey(scope: SoundScope): string {
  return `sound:${scope.workspaceId}:${scope.ownerNamespace}:${scope.projectId}:revisions`
}

async function lockProject(tx: BusinessModels, scope: SoundScope): Promise<void> {
  const raw = tx as unknown as RawExecutor
  await raw.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${lockKey(scope)})::bigint)::text)`
}

async function currentRow(client: BusinessModels, scope: SoundScope): Promise<Row | null> {
  return client.projectSoundRevision.findFirst({
    where: scopeWhere(scope),
    orderBy: [{ revision: 'desc' }, { id: 'desc' }],
  })
}

async function appendRevisionRow(
  client: ConnectedBusinessClient,
  input: AppendSoundRevisionInput,
): Promise<AppendSoundRevisionResult> {
  return client.$transaction(async (tx) => {
    await lockProject(tx, input.scope)
    const existing = await currentRow(tx, input.scope)
    const currentRevision = existing ? Number(existing.revision) : 0
    if (currentRevision !== input.expectedRevision) {
      return { kind: 'stale', currentRevision }
    }
    if (input.record.revision !== currentRevision + 1) return { kind: 'conflict' }
    const row = await tx.projectSoundRevision.create({ data: soundRevisionRow(input.record) })
    return { kind: 'created', record: soundRevisionRecord(row) }
  })
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown }).code === 'P2002'
}

async function resolveAppendRace(
  client: ConnectedBusinessClient,
  input: AppendSoundRevisionInput,
  error: unknown,
): Promise<AppendSoundRevisionResult> {
  if (!isUniqueViolation(error)) throw error
  const existing = await currentRow(client, input.scope)
  if (!existing) throw error
  const currentRevision = Number(existing.revision)
  return currentRevision !== input.expectedRevision
    ? { kind: 'stale', currentRevision }
    : { kind: 'conflict' }
}

export async function connectSoundStore(projectUrl: string): Promise<SoundStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  return {
    async listRevisions(scope) {
      const checked = checkedScope(scope)
      const rows: Row[] = await client.projectSoundRevision.findMany({
        where: scopeWhere(checked),
        orderBy: [{ revision: 'desc' }, { id: 'asc' }],
      })
      return rows.map(soundRevisionRecord)
    },
    async findRevision(scope, revision) {
      const checked = checkedScope(scope)
      const row: Row | null = await client.projectSoundRevision.findFirst({
        where: { ...scopeWhere(checked), revision },
      })
      return row ? soundRevisionRecord(row) : null
    },
    async findCurrent(scope) {
      const checked = checkedScope(scope)
      const row = await currentRow(client, checked)
      return row ? soundRevisionRecord(row) : null
    },
    async appendRevision(input) {
      const checked = checkedScope(input.scope)
      try {
        return await appendRevisionRow(client, { ...input, scope: checked })
      } catch (error) {
        return resolveAppendRace(client, { ...input, scope: checked }, error)
      }
    },
    async createExport(record) {
      const row: Row = await client.projectSoundExport.create({
        data: soundExportRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return soundExportRecord(row)
    },
    async listExports(scope) {
      const checked = checkedScope(scope)
      const rows: Row[] = await client.projectSoundExport.findMany({
        where: scopeWhere(checked),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(soundExportRecord)
    },
    async findExport(scope, exportId) {
      const checked = checkedScope(scope)
      const row: Row | null = await client.projectSoundExport.findFirst({
        where: { ...scopeWhere(checked), id: exportId },
      })
      return row ? soundExportRecord(row) : null
    },
    async disconnect() {
      await client.$disconnect()
    },
  }
}
