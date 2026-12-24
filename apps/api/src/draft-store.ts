import type { ConnectedBusinessClient } from '@optisensus/database'
import type { BusinessModels } from '@optisensus/database'
import {
  toDraftRecord,
  toDraftReferenceRecord,
  toDraftRenderRequestRecord,
  toDraftVersionRecord,
  type DraftRecord,
  type DraftReferenceRecord,
  type DraftRenderRequestRecord,
  type DraftVersionRecord,
} from './draft-records.js'

export type DraftScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: string
  projectId: string
}

export type DraftBundleInput = {
  draft: DraftRecord
  version: DraftVersionRecord
  references: readonly DraftReferenceRecord[]
}

export type DraftVersionAppendInput = {
  draftId: string
  scope: DraftScope
  expectedCurrentVersion: number
  title: string
  version: DraftVersionRecord
  references: readonly DraftReferenceRecord[]
  now: Date
}

type DraftRow = Record<string, unknown>

export class DraftStoreConflictError extends Error {
  override readonly name = 'DraftStoreConflict'
}

function scopeWhere(scope: DraftScope): Record<string, unknown> {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function versionData(version: DraftVersionRecord) {
  return {
    id: version.id,
    draftId: version.draftId,
    workspaceId: version.workspaceId,
    ownerNamespace: version.ownerNamespace,
    workbench: version.workbench,
    projectId: version.projectId,
    version: version.version,
    title: version.title,
    text: version.text,
    createdByUserId: version.createdByUserId,
    createdAt: new Date(version.createdAt),
  }
}

async function insertDraftReferences(
  transaction: BusinessModels,
  references: readonly DraftReferenceRecord[],
): Promise<void> {
  if (references.length === 0) return
  await transaction.assetDraftReference.createMany({
    data: references.map((reference) => ({
      id: reference.id,
      draftId: reference.draftId,
      draftVersionId: reference.draftVersionId,
      workspaceId: reference.workspaceId,
      ownerNamespace: reference.ownerNamespace,
      workbench: reference.workbench,
      projectId: reference.projectId,
      position: reference.position,
      assetId: reference.assetId,
      referenceId: reference.referenceId,
      createdAt: new Date(reference.createdAt),
    })),
  })
}

async function createBundleRows(transaction: BusinessModels, input: DraftBundleInput): Promise<void> {
  const { draft, version, references } = input
  await transaction.assetDraft.create({
    data: {
      id: draft.id,
      workspaceId: draft.workspaceId,
      ownerNamespace: draft.ownerNamespace,
      workbench: draft.workbench,
      projectId: draft.projectId,
      title: draft.title,
      currentVersion: draft.currentVersion,
      publishedVersion: draft.publishedVersion,
      publishedAt: draft.publishedAt === null ? null : new Date(draft.publishedAt),
      authorizationState: draft.authorizationState,
      authorizationExpiresAt: new Date(draft.authorizationExpiresAt),
      createdByUserId: draft.createdByUserId,
      createdAt: new Date(draft.createdAt),
      updatedAt: new Date(draft.updatedAt),
    },
  })
  await transaction.assetDraftVersion.create({ data: versionData(version) })
  await insertDraftReferences(transaction, references)
}

async function draftById(
  assetsClient: ConnectedBusinessClient,
  draftId: string,
  scope: DraftScope,
): Promise<DraftRecord | null> {
  const row = await assetsClient.assetDraft.findFirst({
    where: { id: draftId, ...scopeWhere(scope) },
  })
  return row ? toDraftRecord(row as DraftRow) : null
}

async function listDrafts(assetsClient: ConnectedBusinessClient, scope: DraftScope): Promise<DraftRecord[]> {
  const rows = await assetsClient.assetDraft.findMany({
    where: scopeWhere(scope),
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
  })
  return rows.map((row) => toDraftRecord(row as DraftRow))
}

async function versionsForDraft(
  assetsClient: ConnectedBusinessClient,
  draftId: string,
  scope: DraftScope,
): Promise<DraftVersionRecord[]> {
  const rows = await assetsClient.assetDraftVersion.findMany({
    where: { draftId, ...scopeWhere(scope) },
    orderBy: [{ version: 'desc' }, { id: 'asc' }],
  })
  return rows.map((row) => toDraftVersionRecord(row as DraftRow))
}

async function draftReferencesForDraft(
  assetsClient: ConnectedBusinessClient,
  draftId: string,
  scope: DraftScope,
): Promise<DraftReferenceRecord[]> {
  const rows = await assetsClient.assetDraftReference.findMany({
    where: { draftId, ...scopeWhere(scope) },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  })
  return rows.map((row) => toDraftReferenceRecord(row as DraftRow))
}

async function renderRequestsForDraft(
  assetsClient: ConnectedBusinessClient,
  draftId: string,
  scope: DraftScope,
): Promise<DraftRenderRequestRecord[]> {
  const rows = await assetsClient.assetDraftRenderRequest.findMany({
    where: { draftId, ...scopeWhere(scope) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map((row) => toDraftRenderRequestRecord(row as DraftRow))
}

async function createDraftBundle(
  assetsClient: ConnectedBusinessClient,
  input: DraftBundleInput,
): Promise<DraftRecord> {
  return assetsClient.$transaction(async (transaction) => {
    await createBundleRows(transaction, input)
    return input.draft
  })
}

async function appendDraftVersion(
  assetsClient: ConnectedBusinessClient,
  input: DraftVersionAppendInput,
): Promise<DraftRecord> {
  return assetsClient.$transaction(async (transaction) => {
    const updated = await transaction.assetDraft.updateMany({
      where: {
        id: input.draftId,
        ...scopeWhere(input.scope),
        currentVersion: input.expectedCurrentVersion,
      },
      data: {
        title: input.title,
        currentVersion: input.expectedCurrentVersion + 1,
        updatedAt: input.now,
      },
    })
    if (updated.count !== 1) throw new DraftStoreConflictError('draft changed concurrently')
    await transaction.assetDraftVersion.create({ data: versionData(input.version) })
    await insertDraftReferences(transaction, input.references)
    const row = await transaction.assetDraft.findFirst({
      where: { id: input.draftId, ...scopeWhere(input.scope) },
    })
    if (!row) throw new DraftStoreConflictError('draft missing after update')
    return toDraftRecord(row as DraftRow)
  })
}

async function updateDraftAuthorization(
  assetsClient: ConnectedBusinessClient,
  draftId: string,
  scope: DraftScope,
  expiresAt: Date,
  now: Date,
): Promise<DraftRecord | null> {
  const updated = await assetsClient.assetDraft.updateMany({
    where: { id: draftId, ...scopeWhere(scope) },
    data: { authorizationState: 'active', authorizationExpiresAt: expiresAt, updatedAt: now },
  })
  if (updated.count !== 1) return null
  return draftById(assetsClient, draftId, scope)
}

async function publishDraft(
  assetsClient: ConnectedBusinessClient,
  input: {
    draftId: string
    scope: DraftScope
    expectedCurrentVersion: number
    publishedAt: Date
    now: Date
  },
): Promise<DraftRecord | null> {
  const updated = await assetsClient.assetDraft.updateMany({
    where: {
      id: input.draftId,
      ...scopeWhere(input.scope),
      currentVersion: input.expectedCurrentVersion,
    },
    data: {
      publishedVersion: input.expectedCurrentVersion,
      publishedAt: input.publishedAt,
      updatedAt: input.now,
    },
  })
  if (updated.count !== 1) return null
  return draftById(assetsClient, input.draftId, input.scope)
}

function renderRequestInput(input: {
  id: string
  draftId: string
  draftVersionId: string
  scope: DraftScope
  requestKey: string
  createdByUserId: string
  now: Date
}) {
  return {
    id: input.id,
    draftId: input.draftId,
    draftVersionId: input.draftVersionId,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: input.scope.workbench,
    projectId: input.scope.projectId,
    requestKey: input.requestKey,
    status: 'queued',
    createdByUserId: input.createdByUserId,
    createdAt: input.now,
  }
}

async function createRenderRequest(
  assetsClient: ConnectedBusinessClient,
  input: {
    id: string
    draftId: string
    draftVersionId: string
    scope: DraftScope
    requestKey: string
    createdByUserId: string
    now: Date
  },
): Promise<{ request: DraftRenderRequestRecord; created: boolean }> {
  const where = {
    draftId: input.draftId,
    ...scopeWhere(input.scope),
    requestKey: input.requestKey,
  }
  const existing = await assetsClient.assetDraftRenderRequest.findFirst({ where })
  if (existing) {
    return { request: toDraftRenderRequestRecord(existing as DraftRow), created: false }
  }
  try {
    const row = await assetsClient.assetDraftRenderRequest.create({
      data: renderRequestInput(input),
    })
    return { request: toDraftRenderRequestRecord(row as DraftRow), created: true }
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'P2002') throw error
    const raced = await assetsClient.assetDraftRenderRequest.findFirst({ where })
    if (!raced) throw error
    return { request: toDraftRenderRequestRecord(raced as DraftRow), created: false }
  }
}

export function draftStoreOperations(assetsClient: ConnectedBusinessClient) {
  return {
    listDrafts: (scope: DraftScope) => listDrafts(assetsClient, scope),
    draftById: (draftId: string, scope: DraftScope) => draftById(assetsClient, draftId, scope),
    versionsForDraft: (draftId: string, scope: DraftScope) => versionsForDraft(assetsClient, draftId, scope),
    draftReferencesForDraft: (draftId: string, scope: DraftScope) =>
      draftReferencesForDraft(assetsClient, draftId, scope),
    renderRequestsForDraft: (draftId: string, scope: DraftScope) =>
      renderRequestsForDraft(assetsClient, draftId, scope),
    createDraftBundle: (input: DraftBundleInput) => createDraftBundle(assetsClient, input),
    appendDraftVersion: (input: DraftVersionAppendInput) => appendDraftVersion(assetsClient, input),
    updateDraftAuthorization: (draftId: string, scope: DraftScope, expiresAt: Date, now: Date) =>
      updateDraftAuthorization(assetsClient, draftId, scope, expiresAt, now),
    publishDraft: (
      draftId: string,
      scope: DraftScope,
      expectedCurrentVersion: number,
      publishedAt: Date,
      now: Date,
    ) => publishDraft(assetsClient, { draftId, scope, expectedCurrentVersion, publishedAt, now }),
    createRenderRequest: (input: {
      id: string
      draftId: string
      draftVersionId: string
      scope: DraftScope
      requestKey: string
      createdByUserId: string
      now: Date
    }) => createRenderRequest(assetsClient, input),
  }
}
