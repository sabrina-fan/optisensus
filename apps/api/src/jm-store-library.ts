import { randomUUID } from 'node:crypto'
import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import type {
  JmCompleteLibraryAssetInput,
  JmCreateLibraryStoreInput,
  JmCreateUploadStoreInput,
  JmScope,
} from './jm-store-types.js'
import {
  toJmHoldOutboxRecord,
  toJmLibraryAssetRecord,
  toJmLibraryRecord,
  toJmLibrarySettingRecord,
  toJmLibraryUploadRecord,
} from './jm-store-records.js'
import { insertReleaseOutbox } from './jm-store-outbox.js'
import { libraryMediaHolderId } from './jm/types.js'
import type {
  JmHoldOutboxRecord,
  JmLibraryAssetRecord,
  JmLibraryRecord,
  JmLibrarySettingRecord,
  JmLibraryUploadRecord,
  JmMediaRole,
} from './jm/types.js'

type Row = Record<string, unknown>

function scopeFields(scope: JmScope): JmScope {
  return { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: scope.workbench }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

function requiredRow(row: Row | null): Row {
  if (!row) throw new JmStoreConflictError('state_conflict')
  return row
}

function sameScope(row: Row, scope: JmScope): boolean {
  return (
    row.workspaceId === scope.workspaceId &&
    row.ownerNamespace === scope.ownerNamespace &&
    row.workbench === scope.workbench
  )
}

async function requiredScopedLibrary(
  client: Pick<ConnectedBusinessClient, 'jmLibrary'>,
  id: string,
  scope: JmScope,
): Promise<Row> {
  const row = await client.jmLibrary.findUnique({ where: { id } })
  if (!row || !sameScope(row, scope)) throw new JmStoreConflictError('library_not_found')
  return row
}

async function renameLibrary(
  client: ConnectedBusinessClient,
  id: string,
  name: string,
  scope: JmScope,
  now: Date,
): Promise<JmLibraryRecord> {
  return client.$transaction(async (transaction) => {
    const row = await requiredScopedLibrary(transaction, id, scope)
    if (row.status !== 'active') throw new JmStoreConflictError('library_deleted')
    const updated = await transaction.jmLibrary.updateMany({
      where: { id, ...scopeFields(scope), status: 'active' },
      data: { name, updatedAt: now },
    })
    if (updated.count !== 1) throw new JmStoreConflictError('library_not_active')
    return toJmLibraryRecord(requiredRow(await transaction.jmLibrary.findUnique({ where: { id } })))
  })
}

async function deleteLibrary(
  client: ConnectedBusinessClient,
  id: string,
  scope: JmScope,
  userId: string,
  now: Date,
): Promise<JmLibraryRecord> {
  return client.$transaction(async (transaction) => {
    const row = await requiredScopedLibrary(transaction, id, scope)
    if (row.status === 'deleted') throw new JmStoreConflictError('library_deleted')
    const updated = await transaction.jmLibrary.updateMany({
      where: { id, ...scopeFields(scope), status: 'active' },
      data: { status: 'deleted', deletedAt: now, deletedByUserId: userId, updatedAt: now },
    })
    if (updated.count !== 1) throw new JmStoreConflictError('state_conflict')
    await transaction.jmLibrarySetting.updateMany({
      where: { ...scopeFields(scope), defaultLibraryId: id },
      data: { defaultLibraryId: null, updatedAt: now },
    })
    return toJmLibraryRecord(requiredRow(await transaction.jmLibrary.findUnique({ where: { id } })))
  })
}

async function restoreLibrary(
  client: ConnectedBusinessClient,
  id: string,
  scope: JmScope,
  now: Date,
): Promise<JmLibraryRecord> {
  return client.$transaction(async (transaction) => {
    const row = await requiredScopedLibrary(transaction, id, scope)
    if (row.status === 'active') throw new JmStoreConflictError('library_restore_conflict')
    const updated = await transaction.jmLibrary.updateMany({
      where: { id, ...scopeFields(scope), status: 'deleted' },
      data: { status: 'active', deletedAt: null, deletedByUserId: null, updatedAt: now },
    })
    if (updated.count !== 1) throw new JmStoreConflictError('state_conflict')
    return toJmLibraryRecord(requiredRow(await transaction.jmLibrary.findUnique({ where: { id } })))
  })
}

async function setDefaultLibrary(
  client: ConnectedBusinessClient,
  scope: JmScope,
  libraryId: string | null,
  now: Date,
): Promise<JmLibrarySettingRecord> {
  try {
    return await client.$transaction(async (transaction) => {
      if (libraryId !== null) {
        const library = await requiredScopedLibrary(transaction, libraryId, scope)
        if (library.status !== 'active') throw new JmStoreConflictError('library_deleted')
      }
      const existing = await transaction.jmLibrarySetting.findFirst({ where: scopeFields(scope) })
      if (existing) {
        const updated = await transaction.jmLibrarySetting.updateMany({
          where: { id: String(existing.id) },
          data: { defaultLibraryId: libraryId, updatedAt: now },
        })
        if (updated.count !== 1) throw new JmStoreConflictError('state_conflict')
        return toJmLibrarySettingRecord(
          requiredRow(await transaction.jmLibrarySetting.findUnique({ where: { id: existing.id } })),
        )
      }
      const created = await transaction.jmLibrarySetting.create({
        data: {
          id: `jms_${randomUUID()}`,
          ...scopeFields(scope),
          defaultLibraryId: libraryId,
          createdAt: now,
          updatedAt: now,
        },
      })
      return toJmLibrarySettingRecord(created)
    })
  } catch (error) {
    if (isUniqueViolation(error)) throw new JmStoreConflictError('state_conflict')
    throw error
  }
}

type CompleteAssetContext = {
  transaction: BusinessModels
  input: JmCompleteLibraryAssetInput
  existing: Row | null
}

async function upsertCompletedAsset(
  context: CompleteAssetContext,
): Promise<{ asset: JmLibraryAssetRecord; oldVersionId: string | null }> {
  const { transaction, input, existing } = context
  const data = {
    libraryId: input.libraryId,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: input.scope.workbench,
    role: input.role,
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: BigInt(input.byteSize),
    sha256: input.sha256,
    platformVersionId: input.platformVersionId,
    platformUploadId: input.uploadId,
    updatedAt: input.now,
  }
  if (!existing) {
    const created = await transaction.jmLibraryAsset.create({
      data: { id: input.assetId, ...data, createdAt: input.now },
    })
    return { asset: toJmLibraryAssetRecord(created), oldVersionId: null }
  }
  const updated = await transaction.jmLibraryAsset.updateMany({
    where: { id: String(existing.id) },
    data,
  })
  if (updated.count !== 1) throw new JmStoreConflictError('state_conflict')
  const latest = requiredRow(await transaction.jmLibraryAsset.findUnique({ where: { id: existing.id } }))
  return {
    asset: toJmLibraryAssetRecord(latest),
    oldVersionId: typeof existing.platformVersionId === 'string' ? existing.platformVersionId : null,
  }
}

async function completeLibraryAssetTransaction(
  transaction: BusinessModels,
  input: JmCompleteLibraryAssetInput,
): Promise<{
  library: JmLibraryRecord
  asset: JmLibraryAssetRecord
  upload: JmLibraryUploadRecord
}> {
  const uploadRow = await transaction.jmLibraryUpload.findFirst({
    where: { id: input.uploadId, libraryId: input.libraryId, ...scopeFields(input.scope) },
  })
  if (!uploadRow) throw new JmStoreConflictError('upload_not_found')
  if (uploadRow.status !== 'pending') throw new JmStoreConflictError('upload_not_pending')
  const libraryRow = await requiredScopedLibrary(transaction, input.libraryId, input.scope)
  if (libraryRow.status !== 'active') throw new JmStoreConflictError('library_deleted')
  const existing = await transaction.jmLibraryAsset.findFirst({
    where: { libraryId: input.libraryId, role: input.role },
  })
  const marked = await transaction.jmLibraryUpload.updateMany({
    where: { id: input.uploadId, libraryId: input.libraryId, ...scopeFields(input.scope), status: 'pending' },
    data: {
      status: 'registered',
      platformVersionId: input.platformVersionId,
      sha256: input.sha256,
      updatedAt: input.now,
    },
  })
  if (marked.count !== 1) throw new JmStoreConflictError('upload_not_pending')
  const { asset, oldVersionId } = await upsertCompletedAsset({ transaction, input, existing })
  const revised = await transaction.jmLibrary.updateMany({
    where: { id: input.libraryId, ...scopeFields(input.scope), status: 'active' },
    data: { assetRevision: { increment: 1 }, updatedAt: input.now },
  })
  if (revised.count !== 1) throw new JmStoreConflictError('library_not_active')
  if (oldVersionId !== null && oldVersionId !== input.platformVersionId) {
    await insertReleaseOutbox(transaction, {
      id: input.releaseOutboxId,
      scope: scopeFields(input.scope),
      platformVersionId: oldVersionId,
      holderId: libraryMediaHolderId(input.libraryId, input.role),
      now: input.now,
    })
  }
  const [latestLibrary, latestUpload] = await Promise.all([
    transaction.jmLibrary.findUnique({ where: { id: input.libraryId } }),
    transaction.jmLibraryUpload.findUnique({ where: { id: input.uploadId } }),
  ])
  return {
    library: toJmLibraryRecord(requiredRow(latestLibrary)),
    asset,
    upload: toJmLibraryUploadRecord(requiredRow(latestUpload)),
  }
}

async function completeLibraryAsset(
  client: ConnectedBusinessClient,
  input: JmCompleteLibraryAssetInput,
): Promise<{
  library: JmLibraryRecord
  asset: JmLibraryAssetRecord
  upload: JmLibraryUploadRecord
}> {
  try {
    return await client.$transaction((transaction) => completeLibraryAssetTransaction(transaction, input))
  } catch (error) {
    if (isUniqueViolation(error)) throw new JmStoreConflictError('state_conflict')
    throw error
  }
}

async function createLibraryOp(
  client: ConnectedBusinessClient,
  input: JmCreateLibraryStoreInput,
): Promise<JmLibraryRecord> {
  const created = await client.jmLibrary.create({
    data: {
      id: input.id,
      ...scopeFields(input.scope),
      name: input.name,
      purpose: input.purpose,
      authorization: input.authorization,
      assetRevision: 0,
      status: 'active',
      createdByUserId: input.createdByUserId,
      createdAt: input.now,
      updatedAt: input.now,
      deletedAt: null,
      deletedByUserId: null,
    },
  })
  return toJmLibraryRecord(created)
}

async function librariesForOp(
  client: ConnectedBusinessClient,
  scope: JmScope,
  status: JmLibraryRecord['status'],
): Promise<JmLibraryRecord[]> {
  const rows = await client.jmLibrary.findMany({
    where: { ...scopeFields(scope), status },
    orderBy:
      status === 'deleted' ? [{ deletedAt: 'desc' }, { id: 'asc' }] : [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toJmLibraryRecord)
}

async function assetsForLibrariesOp(
  client: ConnectedBusinessClient,
  scope: JmScope,
  libraryIds: readonly string[],
): Promise<JmLibraryAssetRecord[]> {
  if (libraryIds.length === 0) return []
  const rows = await client.jmLibraryAsset.findMany({
    where: { ...scopeFields(scope), libraryId: { in: [...libraryIds] } },
    orderBy: [{ libraryId: 'asc' }, { role: 'asc' }],
  })
  return rows.map(toJmLibraryAssetRecord)
}

async function createUploadOp(
  client: ConnectedBusinessClient,
  input: JmCreateUploadStoreInput,
): Promise<JmLibraryUploadRecord> {
  const created = await client.jmLibraryUpload.create({
    data: {
      id: input.id,
      libraryId: input.libraryId,
      ...scopeFields(input.scope),
      role: input.role,
      fileName: input.fileName,
      contentType: input.contentType,
      byteSize: BigInt(input.byteSize),
      status: 'pending',
      platformVersionId: null,
      sha256: null,
      createdByUserId: input.createdByUserId,
      createdAt: input.now,
      updatedAt: input.now,
    },
  })
  return toJmLibraryUploadRecord(created)
}

async function pendingOutboxOp(
  client: ConnectedBusinessClient,
  scope: JmScope,
): Promise<JmHoldOutboxRecord[]> {
  const rows = await client.jmHoldOutbox.findMany({
    where: { ...scopeFields(scope), status: 'pending' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toJmHoldOutboxRecord)
}

async function markOutboxDoneOp(client: ConnectedBusinessClient, id: string, now: Date): Promise<void> {
  await client.jmHoldOutbox.updateMany({
    where: { id, status: 'pending' },
    data: { status: 'done', completedAt: now, updatedAt: now },
  })
}

async function markOutboxAttemptOp(client: ConnectedBusinessClient, id: string, now: Date): Promise<void> {
  await client.jmHoldOutbox.updateMany({
    where: { id, status: 'pending' },
    data: { attempts: { increment: 1 }, updatedAt: now },
  })
}

export function libraryStoreOperations(client: ConnectedBusinessClient) {
  return {
    createLibrary: (input: JmCreateLibraryStoreInput) => createLibraryOp(client, input),
    async libraryById(id: string, scope: JmScope): Promise<JmLibraryRecord | null> {
      const row = await client.jmLibrary.findFirst({ where: { id, ...scopeFields(scope) } })
      return row ? toJmLibraryRecord(row) : null
    },
    librariesFor: (scope: JmScope, status: JmLibraryRecord['status']) =>
      librariesForOp(client, scope, status),
    assetsForLibraries: (scope: JmScope, libraryIds: readonly string[]) =>
      assetsForLibrariesOp(client, scope, libraryIds),
    async assetFor(
      libraryId: string,
      role: JmMediaRole,
      scope: JmScope,
    ): Promise<JmLibraryAssetRecord | null> {
      const row = await client.jmLibraryAsset.findFirst({ where: { libraryId, role, ...scopeFields(scope) } })
      return row ? toJmLibraryAssetRecord(row) : null
    },
    renameLibrary: (id: string, name: string, scope: JmScope, now: Date) =>
      renameLibrary(client, id, name, scope, now),
    deleteLibrary: (id: string, scope: JmScope, userId: string, now: Date) =>
      deleteLibrary(client, id, scope, userId, now),
    restoreLibrary: (id: string, scope: JmScope, now: Date) => restoreLibrary(client, id, scope, now),
    async settingsFor(scope: JmScope): Promise<JmLibrarySettingRecord | null> {
      const row = await client.jmLibrarySetting.findFirst({ where: scopeFields(scope) })
      return row ? toJmLibrarySettingRecord(row) : null
    },
    setDefaultLibrary: (scope: JmScope, libraryId: string | null, now: Date) =>
      setDefaultLibrary(client, scope, libraryId, now),
    createUpload: (input: JmCreateUploadStoreInput) => createUploadOp(client, input),
    async uploadById(
      uploadId: string,
      libraryId: string,
      scope: JmScope,
    ): Promise<JmLibraryUploadRecord | null> {
      const row = await client.jmLibraryUpload.findFirst({
        where: { id: uploadId, libraryId, ...scopeFields(scope) },
      })
      return row ? toJmLibraryUploadRecord(row) : null
    },
    completeLibraryAsset: (input: JmCompleteLibraryAssetInput) => completeLibraryAsset(client, input),
    pendingOutbox: (scope: JmScope) => pendingOutboxOp(client, scope),
    markOutboxDone: (id: string, now: Date) => markOutboxDoneOp(client, id, now),
    markOutboxAttempt: (id: string, now: Date) => markOutboxAttemptOp(client, id, now),
  }
}
