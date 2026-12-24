import { randomUUID } from 'node:crypto'
import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import { GalleryError } from './gallery/errors.ts'
import { clipOfRow, entryOfRow, taskItemOfRow, taskOfRow } from './gallery/rows.ts'
import type {
  AuthorizationStatus,
  CoverSource,
  GalleryAuthorization,
  GalleryEntryRecord,
  GalleryHistoryClipRecord,
  GalleryKind,
  GalleryLibrary,
  GalleryProjectScope,
  GalleryScope,
  GalleryTaskItemRecord,
  GalleryTaskRecord,
  PreviewSource,
} from './gallery/types.ts'

export type GalleryStore = {
  createEntry(input: {
    scope: GalleryScope
    entryKey: string
    library: GalleryLibrary
    kind: GalleryKind
    name: string
    family: string
    note: string
    coverSource: CoverSource
    previewSource: PreviewSource | null
    authorization: GalleryAuthorization
    createdByUserId: string
    now: string
  }): Promise<GalleryEntryRecord>
  listEntries(scope: GalleryScope): Promise<GalleryEntryRecord[]>
  entryByKey(scope: GalleryScope, entryKey: string): Promise<GalleryEntryRecord | null>
  createClip(input: {
    id: string
    scope: GalleryProjectScope
    title: string
    version: number
    authorization: GalleryAuthorization
    createdByUserId: string
    now: string
  }): Promise<GalleryHistoryClipRecord>
  listClips(scope: GalleryProjectScope): Promise<GalleryHistoryClipRecord[]>
  clipById(scope: GalleryProjectScope, clipId: string): Promise<GalleryHistoryClipRecord | null>
  setClipStatus(input: {
    scope: GalleryProjectScope
    clipId: string
    status: 'ready' | 'deleted'
    now: string
  }): Promise<GalleryHistoryClipRecord>
  createTask(input: {
    scope: GalleryProjectScope
    task: GalleryTaskRecord
    items: readonly GalleryTaskItemRecord[]
  }): Promise<void>
  listTasks(scope: GalleryProjectScope): Promise<GalleryTaskRecord[]>
  taskById(
    scope: GalleryProjectScope,
    taskId: string,
  ): Promise<{ task: GalleryTaskRecord; items: GalleryTaskItemRecord[] } | null>
  disconnect(): Promise<void>
}

function scopeWhere(scope: GalleryScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

function projectWhere(scope: GalleryProjectScope) {
  return { ...scopeWhere(scope), projectId: scope.projectId }
}

function licenseFields(authorization: GalleryAuthorization) {
  return {
    licenseStatus: authorization.status satisfies AuthorizationStatus,
    licenseScope: authorization.scope,
    licenseId: authorization.licenseId,
    licenseExpiresAt: authorization.expiresAt === null ? null : new Date(authorization.expiresAt),
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

async function createEntry(
  client: ConnectedBusinessClient,
  input: Parameters<GalleryStore['createEntry']>[0],
): Promise<GalleryEntryRecord> {
  try {
    const created = await client.galleryEntry.create({
      data: {
        id: `gen_${randomUUID()}`,
        ...scopeWhere(input.scope),
        entryKey: input.entryKey,
        library: input.library,
        kind: input.kind,
        name: input.name,
        family: input.family,
        note: input.note,
        coverSource: input.coverSource,
        previewSource: input.previewSource,
        ...licenseFields(input.authorization),
        createdByUserId: input.createdByUserId,
        createdAt: new Date(input.now),
        updatedAt: new Date(input.now),
      },
    })
    return entryOfRow(created)
  } catch (error) {
    if (isUniqueViolation(error)) throw new GalleryError('GALLERY_ENTRY_CONFLICT')
    throw error
  }
}

async function listEntries(client: BusinessModels, scope: GalleryScope): Promise<GalleryEntryRecord[]> {
  const rows = await client.galleryEntry.findMany({
    where: scopeWhere(scope),
    orderBy: [{ createdAt: 'asc' }, { entryKey: 'asc' }],
  })
  return rows.map(entryOfRow)
}

async function entryByKey(
  client: BusinessModels,
  scope: GalleryScope,
  entryKey: string,
): Promise<GalleryEntryRecord | null> {
  const row = await client.galleryEntry.findFirst({
    where: { ...scopeWhere(scope), entryKey },
  })
  return row ? entryOfRow(row) : null
}

async function createClip(
  client: BusinessModels,
  input: Parameters<GalleryStore['createClip']>[0],
): Promise<GalleryHistoryClipRecord> {
  const created = await client.galleryHistoryClip.create({
    data: {
      id: input.id,
      ...projectWhere(input.scope),
      title: input.title,
      version: input.version,
      status: 'ready',
      ...licenseFields(input.authorization),
      createdByUserId: input.createdByUserId,
      createdAt: new Date(input.now),
      updatedAt: new Date(input.now),
    },
  })
  return clipOfRow(created)
}

async function listClips(
  client: BusinessModels,
  scope: GalleryProjectScope,
): Promise<GalleryHistoryClipRecord[]> {
  const rows = await client.galleryHistoryClip.findMany({
    where: projectWhere(scope),
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(clipOfRow)
}

async function clipById(
  client: BusinessModels,
  scope: GalleryProjectScope,
  clipId: string,
): Promise<GalleryHistoryClipRecord | null> {
  const row = await client.galleryHistoryClip.findFirst({
    where: { ...projectWhere(scope), id: clipId },
  })
  return row ? clipOfRow(row) : null
}

async function setClipStatus(
  client: BusinessModels,
  input: Parameters<GalleryStore['setClipStatus']>[0],
): Promise<GalleryHistoryClipRecord> {
  const updated = await client.galleryHistoryClip.updateMany({
    where: { ...projectWhere(input.scope), id: input.clipId },
    data: { status: input.status, updatedAt: new Date(input.now) },
  })
  if (updated.count === 0) throw new GalleryError('HISTORY_NOT_FOUND')
  const row = await clipById(client, input.scope, input.clipId)
  if (!row) throw new GalleryError('HISTORY_NOT_FOUND')
  return row
}

async function createTask(
  client: ConnectedBusinessClient,
  input: Parameters<GalleryStore['createTask']>[0],
): Promise<void> {
  const { task, scope } = input
  await client.$transaction(async (transaction) => {
    await transaction.galleryTask.create({
      data: {
        id: task.id,
        ...projectWhere(scope),
        title: task.title,
        templateId: task.templateId,
        templateVersion: task.templateVersion,
        templateSnapshotHash: task.templateSnapshotHash,
        templateFrozen: task.templateFrozen,
        createdByUserId: task.createdByUserId,
        createdAt: new Date(task.createdAt),
      },
    })
    for (const item of input.items) {
      await transaction.galleryTaskItem.create({
        data: {
          id: item.id,
          taskId: item.taskId,
          ...projectWhere(scope),
          position: item.position,
          itemKey: item.itemKey,
          label: item.label,
          bindingKind: item.bindingKind,
          sourceId: item.sourceId,
          binding: item.binding,
          createdAt: new Date(item.createdAt),
        },
      })
    }
  })
}

async function listTasks(client: BusinessModels, scope: GalleryProjectScope): Promise<GalleryTaskRecord[]> {
  const rows = await client.galleryTask.findMany({
    where: projectWhere(scope),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  return rows.map(taskOfRow)
}

async function taskById(
  client: BusinessModels,
  scope: GalleryProjectScope,
  taskId: string,
): Promise<{ task: GalleryTaskRecord; items: GalleryTaskItemRecord[] } | null> {
  const taskRow = await client.galleryTask.findFirst({
    where: { ...projectWhere(scope), id: taskId },
  })
  if (!taskRow) return null
  const itemRows = await client.galleryTaskItem.findMany({
    where: { ...projectWhere(scope), taskId },
    orderBy: [{ position: 'asc' }],
  })
  return { task: taskOfRow(taskRow), items: itemRows.map(taskItemOfRow) }
}

export async function connectGalleryStore(url: string): Promise<GalleryStore> {
  const client = await connectGeneratedClient('business', url)
  return {
    createEntry: (input) => createEntry(client, input),
    listEntries: (scope) => listEntries(client, scope),
    entryByKey: (scope, entryKey) => entryByKey(client, scope, entryKey),
    createClip: (input) => createClip(client, input),
    listClips: (scope) => listClips(client, scope),
    clipById: (scope, clipId) => clipById(client, scope, clipId),
    setClipStatus: (input) => setClipStatus(client, input),
    createTask: (input) => createTask(client, input),
    listTasks: (scope) => listTasks(client, scope),
    taskById: (scope, taskId) => taskById(client, scope, taskId),
    disconnect: () => client.$disconnect(),
  }
}
