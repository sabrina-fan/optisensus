import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import { bundleOperations } from './bundle-store.ts'
import { rowDate, rowNumber, rowText } from './asset-records.ts'
import type { ImportWorkbench } from './imports/index.ts'

type Row = Record<string, unknown>

type ImportPreflightStatus = 'pending' | 'processing' | 'completed'

export type ImportPreflightRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: ImportWorkbench
  createdByUserId: string
  archiveSha256: string
  archiveByteSize: number
  archiveFileName: string
  format: string
  formatVersion: number
  manifestHash: string
  includeAccountData: boolean
  status: ImportPreflightStatus
  report: unknown
  createdAt: string
  updatedAt: string
}

export type ProjectImportRecord = {
  id: string
  workspaceId: string
  ownerNamespace: string
  workbench: ImportWorkbench
  preflightId: string
  archiveSha256: string
  archiveByteSize: number
  format: string
  formatVersion: number
  sourceProjectId: string
  sourceVersion: string
  sourceDigest: string
  projectId: string
  name: string
  snapshot: unknown
  report: unknown
  createdByUserId: string
  createdAt: string
  updatedAt: string
}

type ImportScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: ImportWorkbench
}

type CreatePreflightInput = ImportScope & {
  id: string
  createdByUserId: string
  archiveSha256: string
  archiveByteSize: number
  archiveFileName: string
  format: string
  formatVersion: number
  manifestHash: string
  includeAccountData: boolean
  report: unknown
}

export type CreateProjectImportInput = {
  id: string
  preflightId: string
  archiveSha256: string
  archiveByteSize: number
  format: string
  formatVersion: number
  sourceProjectId: string
  sourceVersion: string
  sourceDigest: string
  projectId: string
  name: string
  snapshot: unknown
  report: unknown
  createdByUserId: string
}

type ClaimResult = 'claimed' | 'completed' | 'processing' | 'missing'

export class ImportStoreConflictError extends Error {
  override readonly name = 'ImportStoreConflict'
}

function toPreflightRecord(row: Row): ImportPreflightRecord {
  const status = rowText(row, 'status')
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: rowText(row, 'workbench') as ImportWorkbench,
    createdByUserId: rowText(row, 'createdByUserId'),
    archiveSha256: rowText(row, 'archiveSha256'),
    archiveByteSize: rowNumber(row, 'archiveByteSize'),
    archiveFileName: rowText(row, 'archiveFileName'),
    format: rowText(row, 'format'),
    formatVersion: rowNumber(row, 'formatVersion'),
    manifestHash: rowText(row, 'manifestHash'),
    includeAccountData: row.includeAccountData === true,
    status: status as ImportPreflightStatus,
    report: row.report,
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

function toProjectImportRecord(row: Row): ProjectImportRecord {
  return {
    id: rowText(row, 'id'),
    workspaceId: rowText(row, 'workspaceId'),
    ownerNamespace: rowText(row, 'ownerNamespace'),
    workbench: rowText(row, 'workbench') as ImportWorkbench,
    preflightId: rowText(row, 'preflightId'),
    archiveSha256: rowText(row, 'archiveSha256'),
    archiveByteSize: rowNumber(row, 'archiveByteSize'),
    format: rowText(row, 'format'),
    formatVersion: rowNumber(row, 'formatVersion'),
    sourceProjectId: rowText(row, 'sourceProjectId'),
    sourceVersion: rowText(row, 'sourceVersion'),
    sourceDigest: rowText(row, 'sourceDigest'),
    projectId: rowText(row, 'projectId'),
    name: rowText(row, 'name'),
    snapshot: row.snapshot,
    report: row.report,
    createdByUserId: rowText(row, 'createdByUserId'),
    createdAt: rowDate(row, 'createdAt'),
    updatedAt: rowDate(row, 'updatedAt'),
  }
}

function scopeWhere(scope: ImportScope): Record<string, unknown> {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown }).code
  if (code === 'P2002') return true
  return error instanceof Error && /P2002/u.test(error.message)
}

function importRowData(
  scope: ImportScope,
  input: CreateProjectImportInput,
  now: Date,
): Record<string, unknown> {
  return {
    id: input.id,
    ...scopeWhere(scope),
    preflightId: input.preflightId,
    archiveSha256: input.archiveSha256,
    archiveByteSize: BigInt(input.archiveByteSize),
    format: input.format,
    formatVersion: input.formatVersion,
    sourceProjectId: input.sourceProjectId,
    sourceVersion: input.sourceVersion,
    sourceDigest: input.sourceDigest,
    projectId: input.projectId,
    name: input.name,
    snapshot: input.snapshot,
    report: input.report,
    createdByUserId: input.createdByUserId,
    createdAt: now,
    updatedAt: now,
  }
}

async function commitInTransaction(
  importsClient: ConnectedBusinessClient,
  preflightId: string,
  scope: ImportScope,
  records: readonly CreateProjectImportInput[],
): Promise<ProjectImportRecord[]> {
  const now = new Date()
  return importsClient.$transaction(async (transaction) => {
    const created: Row[] = []
    for (const record of records) {
      created.push(await transaction.projectImport.create({ data: importRowData(scope, record, now) }))
    }
    const completed = await transaction.importPreflight.updateMany({
      where: { id: preflightId, ...scopeWhere(scope), status: 'processing' },
      data: { status: 'completed', updatedAt: now },
    })
    if (completed.count !== 1) throw new ImportStoreConflictError('preflight is not being processed')
    return created.map(toProjectImportRecord)
  })
}

function preflightCreateOperations(importsClient: ConnectedBusinessClient) {
  return {
    async createPreflight(input: CreatePreflightInput): Promise<ImportPreflightRecord> {
      const now = new Date()
      const row = await importsClient.importPreflight.create({
        data: {
          id: input.id,
          ...scopeWhere(input),
          createdByUserId: input.createdByUserId,
          archiveSha256: input.archiveSha256,
          archiveByteSize: BigInt(input.archiveByteSize),
          archiveFileName: input.archiveFileName,
          format: input.format,
          formatVersion: input.formatVersion,
          manifestHash: input.manifestHash,
          includeAccountData: input.includeAccountData,
          status: 'pending',
          report: input.report,
          createdAt: now,
          updatedAt: now,
        },
      })
      return toPreflightRecord(row)
    },

    async preflightById(id: string, scope: ImportScope): Promise<ImportPreflightRecord | null> {
      const row = await importsClient.importPreflight.findFirst({ where: { id, ...scopeWhere(scope) } })
      return row ? toPreflightRecord(row) : null
    },
  }
}

function preflightTransitionOperations(importsClient: ConnectedBusinessClient) {
  return {
    async claimPreflight(id: string, scope: ImportScope): Promise<ClaimResult> {
      const now = new Date()
      const updated = await importsClient.importPreflight.updateMany({
        where: { id, ...scopeWhere(scope), status: 'pending' },
        data: { status: 'processing', updatedAt: now },
      })
      if (updated.count === 1) return 'claimed'
      const current = await importsClient.importPreflight.findFirst({ where: { id, ...scopeWhere(scope) } })
      if (!current) return 'missing'
      return rowText(current, 'status') === 'completed' ? 'completed' : 'processing'
    },

    async markPreflightCompleted(id: string, scope: ImportScope): Promise<boolean> {
      const updated = await importsClient.importPreflight.updateMany({
        where: { id, ...scopeWhere(scope), status: { in: ['pending', 'processing'] } },
        data: { status: 'completed', updatedAt: new Date() },
      })
      return updated.count === 1
    },

    async releasePreflight(id: string, scope: ImportScope): Promise<void> {
      await importsClient.importPreflight.updateMany({
        where: { id, ...scopeWhere(scope), status: 'processing' },
        data: { status: 'pending', updatedAt: new Date() },
      })
    },
  }
}

function importRecordOperations(importsClient: ConnectedBusinessClient) {
  return {
    async importBySource(
      scope: ImportScope,
      sourceProjectId: string,
      sourceVersion: string,
    ): Promise<ProjectImportRecord | null> {
      const row = await importsClient.projectImport.findFirst({
        where: { ...scopeWhere(scope), sourceProjectId, sourceVersion },
      })
      return row ? toProjectImportRecord(row) : null
    },

    async importById(id: string, scope: ImportScope): Promise<ProjectImportRecord | null> {
      const row = await importsClient.projectImport.findFirst({ where: { id, ...scopeWhere(scope) } })
      return row ? toProjectImportRecord(row) : null
    },

    async importsForPreflight(preflightId: string, scope: ImportScope): Promise<ProjectImportRecord[]> {
      const rows = await importsClient.projectImport.findMany({
        where: { preflightId, ...scopeWhere(scope) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(toProjectImportRecord)
    },

    async commitImports(input: {
      preflightId: string
      scope: ImportScope
      records: readonly CreateProjectImportInput[]
    }): Promise<ProjectImportRecord[]> {
      try {
        return await commitInTransaction(importsClient, input.preflightId, input.scope, input.records)
      } catch (error) {
        if (error instanceof ImportStoreConflictError) throw error
        if (isUniqueViolation(error)) throw new ImportStoreConflictError('source project already imported')
        throw error
      }
    },
  }
}

function operations(importsClient: ConnectedBusinessClient) {
  return {
    bundles: bundleOperations(importsClient),
    ...preflightCreateOperations(importsClient),
    ...preflightTransitionOperations(importsClient),
    ...importRecordOperations(importsClient),
  }
}

export type ImportsStore = ReturnType<typeof operations> & {
  disconnect(): Promise<void>
}

export async function connectImportsStore(importsUrl: string): Promise<ImportsStore> {
  const importsClient = await connectGeneratedClient('business', importsUrl)
  return {
    ...operations(importsClient),
    async disconnect() {
      await importsClient.$disconnect().catch(() => undefined)
    },
  }
}
