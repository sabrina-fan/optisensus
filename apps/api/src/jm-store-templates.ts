import type { BusinessModels, ConnectedBusinessClient } from '@optisensus/database'
import { JmStoreConflictError } from './jm/errors.js'
import {
  toJmLibraryAssetRecord,
  toJmLibraryRecord,
  toJmTaskMediaRecord,
  toJmTaskRecord,
} from './jm-store-records.js'
import { requiredRow } from './jm-store-task-values.js'
import type { JmSaveTaskAsTemplateStoreInput } from './jm-store-round-contract.js'

type Row = Record<string, unknown>

function scopeFields(scope: JmSaveTaskAsTemplateStoreInput['scope']) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function libraryScopeFields(scope: JmSaveTaskAsTemplateStoreInput['scope']) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

function libraryCreateData(input: JmSaveTaskAsTemplateStoreInput): Row {
  const { library } = input
  return {
    id: library.id,
    ...libraryScopeFields(input.scope),
    name: library.name,
    purpose: library.purpose,
    authorization: library.authorization,
    assetRevision: 1,
    status: 'active',
    createdByUserId: library.createdByUserId,
    createdAt: input.now,
    updatedAt: input.now,
    deletedAt: null,
    deletedByUserId: null,
  }
}

function assetCreateData(
  input: JmSaveTaskAsTemplateStoreInput,
  libraryId: string,
  asset: JmSaveTaskAsTemplateStoreInput['assets'][number],
): Row {
  return {
    id: asset.id,
    libraryId,
    ...libraryScopeFields(input.scope),
    role: asset.role,
    fileName: asset.fileName,
    contentType: asset.contentType,
    byteSize: BigInt(asset.byteSize),
    sha256: asset.sha256,
    platformVersionId: asset.platformVersionId,
    platformUploadId: null,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

async function requireTemplateTaskRow(
  transaction: BusinessModels,
  input: JmSaveTaskAsTemplateStoreInput,
): Promise<Row> {
  const taskRow = await transaction.jmTask.findFirst({
    where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
  })
  if (!taskRow) throw new JmStoreConflictError('task_not_found')
  if (Number(taskRow.version) !== input.expectedTaskVersion) {
    throw new JmStoreConflictError('task_conflict')
  }
  return taskRow as Row
}

async function createTemplateLibrary(
  transaction: BusinessModels,
  input: JmSaveTaskAsTemplateStoreInput,
): Promise<Row> {
  const row = await transaction.jmLibrary.create({ data: libraryCreateData(input) })
  return row as Row
}

async function createTemplateAssets(
  transaction: BusinessModels,
  input: JmSaveTaskAsTemplateStoreInput,
): Promise<Row[]> {
  const rows: Row[] = []
  for (const asset of input.assets) {
    const row = await transaction.jmLibraryAsset.create({
      data: assetCreateData(input, input.library.id, asset),
    })
    rows.push(row as Row)
  }
  return rows
}

async function updateTaskTemplateRefs(
  transaction: BusinessModels,
  input: JmSaveTaskAsTemplateStoreInput,
): Promise<void> {
  const updated = await transaction.jmTask.updateMany({
    where: {
      id: input.taskId,
      ...scopeFields(input.scope),
      deletedAt: null,
      version: input.expectedTaskVersion,
    },
    data: {
      libraryId: input.library.id,
      libraryName: input.library.name,
      materialRevision: input.materialRevision,
      version: { increment: 1 },
      updatedAt: input.now,
    },
  })
  if (updated.count !== 1) throw new JmStoreConflictError('task_conflict')
}

async function saveTemplateTransaction(transaction: BusinessModels, input: JmSaveTaskAsTemplateStoreInput) {
  await requireTemplateTaskRow(transaction, input)
  const libraryRow = await createTemplateLibrary(transaction, input)
  const assetRows = await createTemplateAssets(transaction, input)
  await updateTaskTemplateRefs(transaction, input)
  const [latestTask, latestMedia] = await Promise.all([
    transaction.jmTask.findFirst({
      where: { id: input.taskId, ...scopeFields(input.scope), deletedAt: null },
    }),
    transaction.jmTaskMedia.findMany({
      where: { taskId: input.taskId, ...scopeFields(input.scope) },
      orderBy: [{ role: 'asc' }, { id: 'asc' }],
    }),
  ])
  return {
    library: toJmLibraryRecord(libraryRow),
    assets: assetRows.map(toJmLibraryAssetRecord),
    task: toJmTaskRecord(requiredRow(latestTask as Row | null)),
    media: latestMedia.map((row) => toJmTaskMediaRecord(row as Row)),
  }
}

export function templateStoreOperations(client: ConnectedBusinessClient) {
  return {
    async saveTaskAsTemplate(input: JmSaveTaskAsTemplateStoreInput) {
      return client.$transaction((transaction) => saveTemplateTransaction(transaction, input))
    },
  }
}
