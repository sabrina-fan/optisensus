import { businessDbNull, connectGeneratedClient, type BusinessModels } from '@optisensus/database'
import {
  scriptDocumentRecord,
  scriptDocumentRow,
  scriptDraftPatchRow,
  scriptDraftRecord,
  scriptDraftRow,
  scriptVideoRecord,
  scriptVideoRow,
  type ScriptDraftPatch,
} from './script-pairing-records.js'
import type {
  ScriptDocumentRecord,
  ScriptDraftRecord,
  ScriptPairingChoice,
  ScriptPairingScope,
  ScriptPairingVideoRecord,
} from './script-pairing/types.js'

type Row = Record<string, unknown>

type ScriptVideoPatch = {
  choice?: ScriptPairingChoice
  scriptId?: string | null
  manuscriptText?: string | null
  updatedAt?: string
}

type ScriptDocumentPatch = {
  fileName?: string
  stem?: string
  format?: 'txt' | 'md'
  updatedAt?: string
}

export type ScriptPairingStore = {
  listVideos(scope: ScriptPairingScope): Promise<ScriptPairingVideoRecord[]>
  findVideo(scope: ScriptPairingScope, videoId: string): Promise<ScriptPairingVideoRecord | null>
  findVideoByFileName(scope: ScriptPairingScope, fileName: string): Promise<ScriptPairingVideoRecord | null>
  createVideo(record: ScriptPairingVideoRecord): Promise<ScriptPairingVideoRecord>
  updateVideo(
    scope: ScriptPairingScope,
    videoId: string,
    patch: ScriptVideoPatch,
  ): Promise<ScriptPairingVideoRecord | null>
  listDocuments(scope: ScriptPairingScope): Promise<ScriptDocumentRecord[]>
  findDocument(scope: ScriptPairingScope, scriptId: string): Promise<ScriptDocumentRecord | null>
  findDocumentByFileName(scope: ScriptPairingScope, fileName: string): Promise<ScriptDocumentRecord | null>
  createDocument(record: ScriptDocumentRecord): Promise<ScriptDocumentRecord>
  updateDocument(
    scope: ScriptPairingScope,
    scriptId: string,
    patch: ScriptDocumentPatch,
  ): Promise<ScriptDocumentRecord | null>
  deleteDocument(scope: ScriptPairingScope, scriptId: string): Promise<void>
  listDrafts(scope: ScriptPairingScope): Promise<ScriptDraftRecord[]>
  findDraftByVideo(scope: ScriptPairingScope, videoId: string): Promise<ScriptDraftRecord | null>
  createDraft(record: ScriptDraftRecord): Promise<ScriptDraftRecord>
  updateDraft(
    scope: ScriptPairingScope,
    videoId: string,
    patch: ScriptDraftPatch,
  ): Promise<ScriptDraftRecord | null>
  disconnect(): Promise<void>
}

function checkedScope(scope: ScriptPairingScope): ScriptPairingScope {
  if (
    scope.workbench !== 'cy' ||
    scope.workspaceId.length === 0 ||
    scope.ownerNamespace.length === 0 ||
    scope.projectId.length === 0
  ) {
    throw new Error('原片配稿数据范围无效')
  }
  return scope
}

function scopeWhere(scope: ScriptPairingScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

async function findVideo(
  client: BusinessModels,
  scope: ScriptPairingScope,
  videoId: string,
): Promise<ScriptPairingVideoRecord | null> {
  const row: Row | null = await client.projectScriptVideo.findFirst({
    where: { ...scopeWhere(scope), id: videoId },
  })
  return row ? scriptVideoRecord(row) : null
}

async function findDocument(
  client: BusinessModels,
  scope: ScriptPairingScope,
  scriptId: string,
): Promise<ScriptDocumentRecord | null> {
  const row: Row | null = await client.projectScriptDocument.findFirst({
    where: { ...scopeWhere(scope), id: scriptId },
  })
  return row ? scriptDocumentRecord(row) : null
}

async function findDraftByVideo(
  client: BusinessModels,
  scope: ScriptPairingScope,
  videoId: string,
): Promise<ScriptDraftRecord | null> {
  const row: Row | null = await client.projectScriptDraft.findFirst({
    where: { ...scopeWhere(scope), videoId },
  })
  return row ? scriptDraftRecord(row) : null
}

type VideoStore = Pick<
  ScriptPairingStore,
  'listVideos' | 'findVideo' | 'findVideoByFileName' | 'createVideo' | 'updateVideo'
>

type DocumentStore = Pick<
  ScriptPairingStore,
  | 'listDocuments'
  | 'findDocument'
  | 'findDocumentByFileName'
  | 'createDocument'
  | 'updateDocument'
  | 'deleteDocument'
>

type DraftStore = Pick<ScriptPairingStore, 'listDrafts' | 'findDraftByVideo' | 'createDraft' | 'updateDraft'>

function videoStore(client: BusinessModels): VideoStore {
  return {
    async listVideos(scope) {
      const rows: Row[] = await client.projectScriptVideo.findMany({
        where: scopeWhere(checkedScope(scope)),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(scriptVideoRecord)
    },
    async findVideo(scope, videoId) {
      return findVideo(client, checkedScope(scope), videoId)
    },
    async findVideoByFileName(scope, fileName) {
      const row: Row | null = await client.projectScriptVideo.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), fileName },
      })
      return row ? scriptVideoRecord(row) : null
    },
    async createVideo(record) {
      const row: Row = await client.projectScriptVideo.create({
        data: scriptVideoRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return scriptVideoRecord(row)
    },
    async updateVideo(scope, videoId, patch) {
      const checked = checkedScope(scope)
      const data: Row = {}
      if (patch.choice !== undefined) data.choice = patch.choice
      if (patch.scriptId !== undefined) data.scriptId = patch.scriptId
      if (patch.manuscriptText !== undefined) data.manuscriptText = patch.manuscriptText
      if (patch.updatedAt !== undefined) data.updatedAt = new Date(patch.updatedAt)
      await client.projectScriptVideo.updateMany({
        where: { ...scopeWhere(checked), id: videoId },
        data,
      })
      return findVideo(client, checked, videoId)
    },
  }
}

function documentStore(client: BusinessModels): DocumentStore {
  return {
    async listDocuments(scope) {
      const rows: Row[] = await client.projectScriptDocument.findMany({
        where: scopeWhere(checkedScope(scope)),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(scriptDocumentRecord)
    },
    async findDocument(scope, scriptId) {
      return findDocument(client, checkedScope(scope), scriptId)
    },
    async findDocumentByFileName(scope, fileName) {
      const row: Row | null = await client.projectScriptDocument.findFirst({
        where: { ...scopeWhere(checkedScope(scope)), fileName },
      })
      return row ? scriptDocumentRecord(row) : null
    },
    async createDocument(record) {
      const row: Row = await client.projectScriptDocument.create({
        data: scriptDocumentRow({ ...record, scope: checkedScope(record.scope) }),
      })
      return scriptDocumentRecord(row)
    },
    async updateDocument(scope, scriptId, patch) {
      const checked = checkedScope(scope)
      const data: Row = {}
      if (patch.fileName !== undefined) data.fileName = patch.fileName
      if (patch.stem !== undefined) data.stem = patch.stem
      if (patch.format !== undefined) data.format = patch.format
      if (patch.updatedAt !== undefined) data.updatedAt = new Date(patch.updatedAt)
      await client.projectScriptDocument.updateMany({
        where: { ...scopeWhere(checked), id: scriptId },
        data,
      })
      return findDocument(client, checked, scriptId)
    },
    async deleteDocument(scope, scriptId) {
      await client.projectScriptDocument.deleteMany({
        where: { ...scopeWhere(checkedScope(scope)), id: scriptId },
      })
    },
  }
}

function draftStore(client: BusinessModels, dbNull: object): DraftStore {
  return {
    async listDrafts(scope) {
      const rows: Row[] = await client.projectScriptDraft.findMany({
        where: scopeWhere(checkedScope(scope)),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(scriptDraftRecord)
    },
    async findDraftByVideo(scope, videoId) {
      return findDraftByVideo(client, checkedScope(scope), videoId)
    },
    async createDraft(record) {
      const row: Row = await client.projectScriptDraft.create({
        data: scriptDraftRow({ ...record, scope: checkedScope(record.scope) }, dbNull),
      })
      return scriptDraftRecord(row)
    },
    async updateDraft(scope, videoId, patch) {
      const checked = checkedScope(scope)
      await client.projectScriptDraft.updateMany({
        where: { ...scopeWhere(checked), videoId },
        data: scriptDraftPatchRow(patch, dbNull),
      })
      return findDraftByVideo(client, checked, videoId)
    },
  }
}

export async function connectScriptPairingStore(projectUrl: string): Promise<ScriptPairingStore> {
  const client = await connectGeneratedClient('business', projectUrl)
  const dbNull = await businessDbNull()
  return {
    ...videoStore(client),
    ...documentStore(client),
    ...draftStore(client, dbNull),
    async disconnect() {
      await client.$disconnect()
    },
  }
}
