import type { ConnectedBusinessClient } from '@optisensus/database'
import { toReferenceRecord, type HoldOutboxRecord, type ReferenceRecord } from './asset-records.js'
import { AssetStoreConflictError, insertOutbox, selectReference } from './asset-store-tx.js'
import type {
  CreatePendingReferenceInput,
  CreateReferenceInput,
  ReferenceKey,
  ReplaceReferenceInput,
  StoreInput,
} from './asset-store-types.js'

function refKeyOf(
  referenceId: string,
  projectId: string,
  assetId: string,
  workspaceId: string,
  ownerNamespace: string,
): ReferenceKey {
  return { referenceId, projectId, assetId, workspaceId, ownerNamespace }
}

async function createReference(
  assetsClient: ConnectedBusinessClient,
  input: CreateReferenceInput,
): Promise<ReferenceRecord> {
  const now = new Date()
  const row = await assetsClient.assetReference.create({
    data: {
      id: input.id,
      assetId: input.assetId,
      versionLinkId: input.versionLinkId,
      platformVersionId: input.platformVersionId,
      projectId: input.projectId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      holderId: input.holderId,
      state: input.state,
      createdAt: now,
      updatedAt: now,
    },
  })
  return toReferenceRecord(row)
}

async function createPendingReference(
  assetsClient: ConnectedBusinessClient,
  input: CreatePendingReferenceInput,
): Promise<ReferenceRecord> {
  return assetsClient.$transaction(async (transaction) => {
    const now = new Date()
    const row = await transaction.assetReference.create({
      data: {
        id: input.id,
        assetId: input.assetId,
        versionLinkId: input.versionLinkId,
        platformVersionId: input.platformVersionId,
        projectId: input.projectId,
        workspaceId: input.workspaceId,
        ownerNamespace: input.ownerNamespace,
        holderId: input.holderId,
        state: 'pending_hold',
        createdAt: now,
        updatedAt: now,
      },
    })
    await insertOutbox(transaction, {
      id: input.outboxId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      platformVersionId: input.platformVersionId,
      holderId: input.holderId,
      operation: 'acquire',
    })
    return toReferenceRecord(row)
  })
}

async function activatePendingReference(
  assetsClient: ConnectedBusinessClient,
  ref: ReferenceKey,
): Promise<ReferenceRecord | null> {
  const updated = await assetsClient.assetReference.updateMany({
    where: {
      id: ref.referenceId,
      projectId: ref.projectId,
      assetId: ref.assetId,
      workspaceId: ref.workspaceId,
      ownerNamespace: ref.ownerNamespace,
      state: 'pending_hold',
    },
    data: { state: 'active', updatedAt: new Date() },
  })
  if (updated.count === 0) return null
  return selectReference(assetsClient, ref)
}

async function markPendingReselect(
  assetsClient: ConnectedBusinessClient,
  ref: ReferenceKey,
): Promise<ReferenceRecord | null> {
  const updated = await assetsClient.assetReference.updateMany({
    where: {
      id: ref.referenceId,
      projectId: ref.projectId,
      assetId: ref.assetId,
      workspaceId: ref.workspaceId,
      ownerNamespace: ref.ownerNamespace,
      state: 'pending_hold',
    },
    data: { state: 'needs_reselect', updatedAt: new Date() },
  })
  if (updated.count === 0) return selectReference(assetsClient, ref)
  return selectReference(assetsClient, ref)
}

async function setReferenceState(
  assetsClient: ConnectedBusinessClient,
  ref: ReferenceKey,
  state: string,
): Promise<ReferenceRecord | null> {
  const updated = await assetsClient.assetReference.updateMany({
    where: {
      id: ref.referenceId,
      projectId: ref.projectId,
      assetId: ref.assetId,
      workspaceId: ref.workspaceId,
      ownerNamespace: ref.ownerNamespace,
    },
    data: { state, updatedAt: new Date() },
  })
  if (updated.count === 0) return null
  return selectReference(assetsClient, ref)
}

async function replaceReference(
  assetsClient: ConnectedBusinessClient,
  input: ReplaceReferenceInput,
): Promise<{ reference: ReferenceRecord; outbox: HoldOutboxRecord }> {
  return assetsClient.$transaction(async (transaction) => {
    const now = new Date()
    const updated = await transaction.assetReference.updateMany({
      where: {
        id: input.referenceId,
        assetId: input.assetId,
        projectId: input.projectId,
        workspaceId: input.workspaceId,
        ownerNamespace: input.ownerNamespace,
        state: 'active',
        platformVersionId: input.expectedPlatformVersionId,
      },
      data: {
        versionLinkId: input.versionLinkId,
        platformVersionId: input.platformVersionId,
        updatedAt: now,
      },
    })
    if (updated.count !== 1) throw new AssetStoreConflictError('reference changed concurrently')
    const updatedRow = await selectReference(
      transaction,
      refKeyOf(input.referenceId, input.projectId, input.assetId, input.workspaceId, input.ownerNamespace),
    )
    if (updatedRow === null) throw new AssetStoreConflictError('reference missing after update')
    const outbox = await insertOutbox(transaction, {
      id: input.outboxId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      platformVersionId: input.oldPlatformVersionId,
      holderId: input.holderId,
    })
    return { reference: updatedRow, outbox }
  })
}

async function releaseReference(
  assetsClient: ConnectedBusinessClient,
  input: StoreInput & { referenceId: string; assetId: string; projectId: string; outboxId: string },
): Promise<{ reference: ReferenceRecord; outbox: HoldOutboxRecord | null } | null> {
  return assetsClient.$transaction(async (transaction) => {
    const key = refKeyOf(
      input.referenceId,
      input.projectId,
      input.assetId,
      input.workspaceId,
      input.ownerNamespace,
    )
    const current = await selectReference(transaction, key)
    if (current === null) return null
    if (current.state === 'released') return { reference: current, outbox: null }
    const updatedRow = await markReferenceReleased(transaction, key)
    const outbox = await insertOutbox(transaction, {
      id: input.outboxId,
      workspaceId: input.workspaceId,
      ownerNamespace: input.ownerNamespace,
      platformVersionId: current.platformVersionId,
      holderId: current.holderId,
    })
    return { reference: updatedRow, outbox }
  })
}

async function markReferenceReleased(
  transaction: Parameters<typeof selectReference>[0],
  key: ReferenceKey,
): Promise<ReferenceRecord> {
  const updated = await transaction.assetReference.updateMany({
    where: {
      id: key.referenceId,
      projectId: key.projectId,
      assetId: key.assetId,
      workspaceId: key.workspaceId,
      ownerNamespace: key.ownerNamespace,
      state: { in: ['active', 'pending_hold', 'needs_reselect'] },
    },
    data: { state: 'released', updatedAt: new Date() },
  })
  if (updated.count !== 1) throw new AssetStoreConflictError('reference state changed')
  const updatedRow = await selectReference(transaction, key)
  if (updatedRow === null) throw new AssetStoreConflictError('reference missing after release')
  return updatedRow
}

async function referenceForOperation(
  assetsClient: ConnectedBusinessClient,
  projectId: string,
  assetId: string,
  workspaceId: string,
  ownerNamespace: string,
): Promise<ReferenceRecord | null> {
  const row = await assetsClient.assetReference.findFirst({
    where: { projectId, assetId, workspaceId, ownerNamespace },
  })
  return row ? toReferenceRecord(row) : null
}

async function referencesForAssetOperation(
  assetsClient: ConnectedBusinessClient,
  assetId: string,
  workspaceId: string,
  ownerNamespace: string,
): Promise<ReferenceRecord[]> {
  const rows = await assetsClient.assetReference.findMany({
    where: { assetId, workspaceId, ownerNamespace },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toReferenceRecord)
}

async function referencesForProjectOperation(
  assetsClient: ConnectedBusinessClient,
  projectId: string,
  workspaceId: string,
  ownerNamespace: string,
): Promise<ReferenceRecord[]> {
  const rows = await assetsClient.assetReference.findMany({
    where: { projectId, workspaceId, ownerNamespace },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toReferenceRecord)
}

async function referenceByHolderOperation(
  assetsClient: ConnectedBusinessClient,
  holderId: string,
  workspaceId: string,
  ownerNamespace: string,
): Promise<ReferenceRecord | null> {
  const row = await assetsClient.assetReference.findFirst({
    where: { holderId, workspaceId, ownerNamespace },
  })
  return row ? toReferenceRecord(row) : null
}

export function referenceStoreOperations(assetsClient: ConnectedBusinessClient) {
  return {
    referenceFor: (projectId: string, assetId: string, workspaceId: string, ownerNamespace: string) =>
      referenceForOperation(assetsClient, projectId, assetId, workspaceId, ownerNamespace),

    referenceById: (
      referenceId: string,
      projectId: string,
      assetId: string,
      workspaceId: string,
      ownerNamespace: string,
    ) =>
      selectReference(assetsClient, refKeyOf(referenceId, projectId, assetId, workspaceId, ownerNamespace)),

    referencesForAsset: (assetId: string, workspaceId: string, ownerNamespace: string) =>
      referencesForAssetOperation(assetsClient, assetId, workspaceId, ownerNamespace),
    referencesForProject: (projectId: string, workspaceId: string, ownerNamespace: string) =>
      referencesForProjectOperation(assetsClient, projectId, workspaceId, ownerNamespace),
    referenceByHolder: (holderId: string, workspaceId: string, ownerNamespace: string) =>
      referenceByHolderOperation(assetsClient, holderId, workspaceId, ownerNamespace),

    createReference: (input: CreateReferenceInput) => createReference(assetsClient, input),
    createPendingReference: (input: CreatePendingReferenceInput) =>
      createPendingReference(assetsClient, input),
    activatePendingReference: (ref: ReferenceKey) => activatePendingReference(assetsClient, ref),
    markPendingReselect: (ref: ReferenceKey) => markPendingReselect(assetsClient, ref),
    setReferenceState: (ref: ReferenceKey, state: string) => setReferenceState(assetsClient, ref, state),
    replaceReference: (input: ReplaceReferenceInput) => replaceReference(assetsClient, input),
    releaseReference: (
      input: StoreInput & { referenceId: string; assetId: string; projectId: string; outboxId: string },
    ) => releaseReference(assetsClient, input),
  }
}
