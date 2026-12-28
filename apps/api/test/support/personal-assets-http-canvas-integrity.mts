import assert from 'node:assert/strict'
import { createPrivateKey, randomUUID } from 'node:crypto'
import { databaseAdminUrl } from '@optisensus/database'
import type { HoldOutboxRecord } from '../../src/asset-records.ts'
import type { AssetStore } from '../../src/asset-store.ts'
import type { PlatformAssetsClient } from '../../src/platform-assets.client.ts'
import type { CanvasDocument, CanvasNode } from '../../src/canvas/index.ts'
import {
  findIc011PendingAssetOutboxes,
  findIc011PersonalReferenceByTarget,
  insertIc011AssetOutbox,
  insertIc011PersonalReference,
  installIc011AssetConflictTrigger,
  installIc011OutboxUpdateFailureTrigger,
  installIc011ReceiptFailureTrigger,
  readIc011AssetOutboxStatus,
  readIc011PendingAssetOutboxes,
  readIc011PendingAssetOutboxesByHolderPrefix,
  readIc011PersonalReferenceById,
  readIc011PersonalReferenceState,
  readIc011StoredReceipt,
} from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { identityConfig, privatePem } from './identity-http-fixtures.mts'
import { canvasPath, createCanvas, openCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import {
  listPersonal,
  requestPersonal,
  syntheticPng,
  type IcWorkspace,
  type PersonalAssetEntryView,
} from './personal-assets-http-setup.mts'

type Group = ReturnType<typeof groupOf>
type ImportDeclaration = { nodeId: string; entryId: string; requestId: string }
type AssetBinding = { assetId: string; versionLinkId: string; referenceId: string; versionId: string }
type ReferenceMutation = { reference?: { id: string; state: string } }
type OutboxSummary = { outbox?: { drained: number; pending: number } }

function groupOf(workspace: IcWorkspace) {
  return {
    account: workspace.account,
    workspaceId: workspace.workspaceId,
    namespace: workspace.namespace,
    workbench: 'ic' as const,
  }
}

function canvasDocumentPath(workspaceId: string, canvasId: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/canvases/${canvasId}/document`
}

function canvasNode(type: 'image' | 'text', title: string, x: number): CanvasNode {
  return {
    id: randomUUID(),
    type,
    title,
    position: { x, y: 80 },
    width: 288,
    height: type === 'image' ? 232 : 168,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: type === 'text' ? { content: '引用目标文本' } : {},
  }
}

function bindingOf(node: CanvasNode): AssetBinding {
  const value = node.metadata.assetReference
  assert.ok(value && typeof value === 'object' && !Array.isArray(value))
  const binding = value as Partial<AssetBinding>
  assert.ok(binding.assetId && binding.versionLinkId && binding.referenceId && binding.versionId)
  return binding as AssetBinding
}

function codeOf(response: ApiResponse): string {
  const code = (response.body as { code?: unknown }).code
  return typeof code === 'string' ? code : ''
}

async function createImageEntry(
  ctx: FlowContext,
  workspace: IcWorkspace,
  seed: number,
): Promise<PersonalAssetEntryView> {
  const response = await requestPersonal(ctx, workspace.account.cookie, workspace.workspaceId, '/entries', {
    body: {
      kind: 'image',
      title: `完整性图片 ${seed}`,
      fileName: `integrity-${seed}.png`,
      contentType: 'image/png',
      contentBase64: syntheticPng(seed, 240).toString('base64'),
      width: 240,
      height: 160,
    },
  })
  assert.equal(response.status, 201, response.text)
  const entry = (response.body as { entry?: PersonalAssetEntryView }).entry
  assert.ok(entry)
  return entry
}

async function saveDocument(
  ctx: FlowContext,
  group: Group,
  canvasId: string,
  expectedVersion: number,
  document: CanvasDocument,
  imports?: readonly ImportDeclaration[],
): Promise<ApiResponse> {
  return ctx.client.request(canvasDocumentPath(group.workspaceId, canvasId), {
    method: 'PUT',
    cookie: group.account.cookie,
    body: {
      expectedVersion,
      document,
      ...(imports?.length ? { imports } : {}),
    },
  })
}

function savedCanvas(response: ApiResponse): CanvasProjectView {
  assert.equal(response.status, 200, response.text)
  const canvas = (response.body as { canvas?: CanvasProjectView }).canvas
  assert.ok(canvas)
  return canvas
}

async function withAssetStore<T>(
  env: ApiHttpTestEnvironment,
  run: (store: AssetStore) => Promise<T>,
): Promise<T> {
  const { connectAssetStore } = (await import(
    new URL('../../dist/asset-store.js', import.meta.url).href
  )) as typeof import('../../src/asset-store.ts')
  const store = await connectAssetStore(env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  try {
    return await run(store)
  } finally {
    await store.disconnect()
  }
}

async function listedEntry(
  ctx: FlowContext,
  group: Group,
  entryId: string,
): Promise<PersonalAssetEntryView | undefined> {
  return (await listPersonal(ctx, group.account.cookie, group.workspaceId)).entries.find(
    (entry) => entry.id === entryId,
  )
}

function canvasPersonalHolder(
  platform: AssetsPlatformStub,
  versionId: string,
  canvasId: string,
  nodeId: string,
): string {
  const prefix = `canvas-personal:${canvasId}:${nodeId}:`
  const holders = platform
    .activeHolds(versionId)
    .filter((holderId) => holderId.startsWith(prefix) && /^[0-9a-f]{8}$/.test(holderId.slice(prefix.length)))
  assert.equal(holders.length, 1)
  return holders[0]!
}

function adminUrlOf(env: ApiHttpTestEnvironment): string {
  return databaseAdminUrl(env.container.adminUrl, env.space.database)
}

async function platformClientOf(env: ApiHttpTestEnvironment): Promise<PlatformAssetsClient> {
  const { PlatformAssetsClient: Client } = (await import(
    new URL('../../dist/platform-assets.client.js', import.meta.url).href
  )) as typeof import('../../src/platform-assets.client.ts')
  return new Client(
    { baseUrl: env.platform.url, timeoutMs: 3000, requestTimeoutMs: 30000 },
    {
      privateKey: createPrivateKey(privatePem),
      keyId: identityConfig.keyId,
      issuer: identityConfig.issuer,
      audience: identityConfig.audience,
      clientId: identityConfig.clientId,
      environment: 'test',
      tenantId: identityConfig.tenantId,
      ownerNamespace: identityConfig.ownerNamespace,
      scope: identityConfig.scope,
      ttlSeconds: 30,
    },
  )
}

async function addPersonalReference(
  ctx: FlowContext,
  workspace: IcWorkspace,
  entryId: string,
  target: string,
): Promise<ReferenceMutation['reference']> {
  const response = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${entryId}/references`,
    { body: { target } },
  )
  assert.equal(response.status, 201, response.text)
  const reference = (response.body as ReferenceMutation).reference
  assert.ok(reference)
  return reference
}

async function pendingOutbox(
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  holderId?: string,
): Promise<HoldOutboxRecord[]> {
  return withAssetStore(env, (store) =>
    store
      .pendingOutbox(workspace.workspaceId, workspace.namespace)
      .then((rows) => (holderId === undefined ? rows : rows.filter((row) => row.holderId === holderId))),
  )
}

async function drainPendingOutboxByHolder(
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  holderId: string,
): Promise<void> {
  const { drainAssetOutboxRow } = (await import(
    new URL('../../dist/asset-outbox-drain.js', import.meta.url).href
  )) as typeof import('../../src/asset-outbox-drain.ts')
  await withAssetStore(env, async (assetStore) => {
    const row = (await assetStore.pendingOutbox(workspace.workspaceId, workspace.namespace)).find(
      (candidate) => candidate.holderId === holderId,
    )
    assert.ok(row)
    const result = await drainAssetOutboxRow(
      {
        assetStore,
        platform: await platformClientOf(env),
        caller: { ownerNamespace: workspace.namespace, actorId: workspace.account.userId },
        workspaceId: workspace.workspaceId,
        ownerNamespace: workspace.namespace,
        workbench: 'ic',
      },
      row,
    )
    assert.equal(result, 'done')
  })
}

function adminKey(workspace: IcWorkspace) {
  return {
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    userId: workspace.account.userId,
  }
}

export async function runReferenceRestoreScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform
  const canvas = await createCanvas(ctx, group, { name: '引用恢复与代际' })
  const node = canvasNode('text', '引用目标', 80)
  const saved = savedCanvas(
    await saveDocument(ctx, group, canvas.id, canvas.version, { ...canvas.document, nodes: [node] }),
  )
  const image = await createImageEntry(ctx, workspace, 61)
  const target = `canvas:${canvas.id}:node:${node.id}`
  const first = await addPersonalReference(ctx, workspace, image.id, target)
  const oldHolder = `personal-ref:${first!.id}`
  assert.equal(platform.isHeld(image.assetVersionId!, oldHolder), true)

  platform.failNext('release')
  const removed = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${image.id}/references/${first!.id}/delete`,
    { body: {} },
  )
  assert.equal(removed.status, 200, removed.text)
  assert.equal((removed.body as OutboxSummary).outbox?.pending, 1)
  assert.equal(platform.isHeld(image.assetVersionId!, oldHolder), true)
  assert.equal((await pendingOutbox(env, workspace, oldHolder)).length, 1)

  const gate = platform.pauseNextHold()
  const restoreA = requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${image.id}/references`,
    { body: { target } },
  )
  const restoreB = requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${image.id}/references`,
    { body: { target } },
  )
  await gate.started
  gate.release()
  const [outcomeA, outcomeB] = await Promise.all([restoreA, restoreB])
  const statuses = [outcomeA.status, outcomeB.status].sort((left, right) => left - right)
  assert.deepEqual(statuses, [201, 409])
  assert.equal(outcomeA.status === 409 ? codeOf(outcomeA) : codeOf(outcomeB), 'PERSONAL_ASSET_CONFLICT')

  const adminUrl = adminUrlOf(env)
  const reference = await readIc011PersonalReferenceById(adminUrl, first!.id)
  assert.ok(reference)
  assert.equal(reference.state, 'active')
  assert.equal(Number(reference.generation), 2)
  assert.match(reference.holderId, new RegExp(`^personal-ref:${first!.id}:g2:[0-9a-f]{8}$`))
  const newHolder = reference.holderId
  assert.notEqual(newHolder, oldHolder)
  assert.equal(platform.isHeld(image.assetVersionId!, oldHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), true)
  assert.deepEqual(
    platform.activeHolds(image.assetVersionId!).sort(),
    [`personal-entry:${image.id}`, newHolder].sort(),
  )
  assert.equal((await pendingOutbox(env, workspace, oldHolder)).length, 0)

  const activeOutboxId = `out_test_active_${randomUUID()}`
  await insertIc011AssetOutbox(adminUrl, {
    id: activeOutboxId,
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    platformVersionId: image.assetVersionId!,
    holderId: newHolder,
  })
  const { drainAssetOutboxRow } = (await import(
    new URL('../../dist/asset-outbox-drain.js', import.meta.url).href
  )) as typeof import('../../src/asset-outbox-drain.ts')
  let releaseCalls = 0
  await withAssetStore(env, async (assetStore) => {
    const row = (await assetStore.pendingOutbox(workspace.workspaceId, workspace.namespace)).find(
      (candidate) => candidate.id === activeOutboxId,
    )
    assert.ok(row)
    const result = await drainAssetOutboxRow(
      {
        assetStore,
        platform: {
          acquireHold: async () => {
            throw new Error('active holder must not reacquire')
          },
          releaseHold: async () => {
            releaseCalls += 1
          },
        },
        caller: { ownerNamespace: workspace.namespace, actorId: workspace.account.userId },
        workspaceId: workspace.workspaceId,
        ownerNamespace: workspace.namespace,
        workbench: 'ic',
      },
      row,
    )
    assert.equal(result, 'done')
  })
  assert.equal(releaseCalls, 0)
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), true)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, activeOutboxId), 'done')

  const activeOutboxId2 = `out_test_active_${randomUUID()}`
  await insertIc011AssetOutbox(adminUrl, {
    id: activeOutboxId2,
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    platformVersionId: image.assetVersionId!,
    holderId: newHolder,
  })
  const reconciled = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    '/reconcile',
    { body: {} },
  )
  assert.equal(reconciled.status, 200, reconciled.text)
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), true)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)

  platform.failNext('release')
  const removedAgain = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${image.id}/references/${first!.id}/delete`,
    { body: {} },
  )
  assert.equal(removedAgain.status, 200, removedAgain.text)
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), true)
  assert.equal((await pendingOutbox(env, workspace, newHolder)).length, 1)

  const dropOutboxFailure = await installIc011OutboxUpdateFailureTrigger(adminUrl, newHolder)
  let restoredWhileOutboxUpdateFails: ApiResponse
  try {
    restoredWhileOutboxUpdateFails = await requestPersonal(
      ctx,
      workspace.account.cookie,
      workspace.workspaceId,
      `/entries/${image.id}/references`,
      { body: { target } },
    )
  } finally {
    await dropOutboxFailure()
  }
  assert.equal(restoredWhileOutboxUpdateFails.status, 201, restoredWhileOutboxUpdateFails.text)
  const third = await readIc011PersonalReferenceById(adminUrl, first!.id)
  assert.ok(third)
  assert.equal(third.state, 'active')
  assert.equal(Number(third.generation), 3)
  assert.match(third.holderId, new RegExp(`^personal-ref:${first!.id}:g3:[0-9a-f]{8}$`))
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, third.holderId), true)
  assert.equal((await pendingOutbox(env, workspace, newHolder)).length, 1)

  await drainPendingOutboxByHolder(env, workspace, newHolder)
  assert.equal((await pendingOutbox(env, workspace, newHolder)).length, 0)
  assert.equal(platform.isHeld(image.assetVersionId!, third.holderId), true)

  const legacyCanvas = await createCanvas(ctx, group, { name: '旧引用空版本恢复' })
  const legacyNode = canvasNode('text', '旧引用目标', 80)
  savedCanvas(
    await saveDocument(ctx, group, legacyCanvas.id, legacyCanvas.version, {
      ...legacyCanvas.document,
      nodes: [legacyNode],
    }),
  )
  const legacyImage = await createImageEntry(ctx, workspace, 67)
  const legacyReferenceId = `prf_${randomUUID()}`
  const legacyHolder = `personal-ref:${legacyReferenceId}`
  const legacyTarget = `canvas:${legacyCanvas.id}:node:${legacyNode.id}`
  const legacyOutboxId = `out_test_legacy_${randomUUID()}`
  await insertIc011PersonalReference(adminUrl, {
    id: legacyReferenceId,
    ...adminKey(workspace),
    entryId: legacyImage.id,
    assetVersionId: null,
    target: legacyTarget,
    holderId: legacyHolder,
    state: 'released',
    generation: 1,
  })
  assert.equal(platform.seedHold(legacyImage.assetVersionId!, legacyHolder), true)
  await insertIc011AssetOutbox(adminUrl, {
    id: legacyOutboxId,
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    platformVersionId: legacyImage.assetVersionId!,
    holderId: legacyHolder,
  })

  const restoredLegacy = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${legacyImage.id}/references`,
    { body: { target: legacyTarget } },
  )
  assert.equal(restoredLegacy.status, 201, restoredLegacy.text)
  const legacyReference = await readIc011PersonalReferenceById(adminUrl, legacyReferenceId)
  assert.ok(legacyReference)
  assert.equal(legacyReference.state, 'active')
  assert.equal(Number(legacyReference.generation), 2)
  assert.match(legacyReference.holderId, new RegExp(`^personal-ref:${legacyReferenceId}:g2:[0-9a-f]{8}$`))
  assert.equal(platform.isHeld(legacyImage.assetVersionId!, legacyHolder), false)
  assert.equal(platform.isHeld(legacyImage.assetVersionId!, legacyReference.holderId), true)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, legacyOutboxId), 'done')
  assert.equal((await pendingOutbox(env, workspace, legacyHolder)).length, 0)
}

export async function runCanvasImportReuseScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  const image = await createImageEntry(ctx, workspace, 67)
  const firstCanvas = await createCanvas(ctx, group, { name: '同节点重导' })
  const node = canvasNode('image', '可重导节点', 80)
  const imports = [{ nodeId: node.id, entryId: image.id, requestId: randomUUID() }]
  const initial = savedCanvas(
    await saveDocument(
      ctx,
      group,
      firstCanvas.id,
      firstCanvas.version,
      { ...firstCanvas.document, nodes: [node] },
      imports,
    ),
  )
  const original = bindingOf(initial.document.nodes[0]!)
  const oldHolder = canvasPersonalHolder(platform, original.versionId, firstCanvas.id, node.id)
  const initialEntry = (await listedEntry(ctx, group, image.id))!
  const initialReference = initialEntry.references[0]!
  const releasedReference = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${image.id}/references/${initialReference.id}/delete`,
    { body: {} },
  )
  assert.equal(releasedReference.status, 200, releasedReference.text)
  assert.equal((await listedEntry(ctx, group, image.id))?.references.length, 0)

  platform.failNext('release')
  const removed = savedCanvas(
    await saveDocument(ctx, group, firstCanvas.id, initial.version, {
      ...initial.document,
      nodes: [],
    }),
  )
  assert.equal(removed.version, 3)
  assert.equal(platform.isHeld(original.versionId, oldHolder), true)
  assert.equal((await pendingOutbox(env, workspace, oldHolder)).length, 1)

  const reimported = savedCanvas(
    await saveDocument(ctx, group, firstCanvas.id, removed.version, { ...removed.document, nodes: [node] }, [
      { nodeId: node.id, entryId: image.id, requestId: randomUUID() },
    ]),
  )
  const rebound = bindingOf(reimported.document.nodes[0]!)
  const newHolder = canvasPersonalHolder(platform, rebound.versionId, firstCanvas.id, node.id)
  assert.notEqual(newHolder, oldHolder)
  assert.equal(platform.isHeld(original.versionId, oldHolder), true)
  assert.equal(platform.isHeld(rebound.versionId, newHolder), true)
  const pendingOld = await pendingOutbox(env, workspace, oldHolder)
  assert.equal(pendingOld.length, 1)
  await drainPendingOutboxByHolder(env, workspace, oldHolder)
  assert.equal(platform.isHeld(original.versionId, oldHolder), false)
  assert.equal(platform.isHeld(rebound.versionId, newHolder), true)
  assert.equal((await pendingOutbox(env, workspace, oldHolder)).length, 0)
  const revived = await findIc011PersonalReferenceByTarget(adminUrl, {
    ...adminKey(workspace),
    target: `canvas:${firstCanvas.id}:node:${node.id}`,
  })
  assert.ok(revived)
  assert.equal(Number(revived.generation), 2)
  assert.match(revived.holderId, new RegExp(`^personal-ref:.*:g2:[0-9a-f]{8}$`))

  const secondCanvas = await createCanvas(ctx, group, { name: '导入冲突补偿' })
  const conflictNode = canvasNode('image', '冲突重试节点', 80)
  const conflictImports = [{ nodeId: conflictNode.id, entryId: image.id, requestId: randomUUID() }]
  const dropConflictTrigger = await installIc011AssetConflictTrigger(
    adminUrl,
    secondCanvas.id,
    original.assetId,
  )
  let conflictResponse: ApiResponse
  try {
    platform.failNext('release')
    conflictResponse = await saveDocument(
      ctx,
      group,
      secondCanvas.id,
      secondCanvas.version,
      { ...secondCanvas.document, nodes: [conflictNode] },
      conflictImports,
    )
  } finally {
    await dropConflictTrigger()
  }
  assert.equal(conflictResponse.status, 409, conflictResponse.text)
  assert.equal(codeOf(conflictResponse), 'PERSONAL_ASSET_CONFLICT')
  assert.deepEqual(await openCanvas(ctx, group, secondCanvas.id), secondCanvas)
  assert.equal(
    await withAssetStore(
      env,
      async (store) =>
        (await store.assetsForProject(secondCanvas.id, workspace.workspaceId, workspace.namespace)).length,
    ),
    0,
  )
  const failedHolders = await findIc011PendingAssetOutboxes(adminUrl, {
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
  })
  const failedHolder = failedHolders.find((row) =>
    row.holderId.startsWith(`canvas-personal:${secondCanvas.id}:${conflictNode.id}:`),
  )
  assert.ok(failedHolder)
  assert.equal(platform.isHeld(failedHolder.platformVersionId, failedHolder.holderId), true)

  const retried = savedCanvas(
    await saveDocument(
      ctx,
      group,
      secondCanvas.id,
      secondCanvas.version,
      { ...secondCanvas.document, nodes: [conflictNode] },
      conflictImports,
    ),
  )
  const retriedBinding = bindingOf(retried.document.nodes[0]!)
  const retriedHolder = canvasPersonalHolder(
    platform,
    retriedBinding.versionId,
    secondCanvas.id,
    conflictNode.id,
  )
  assert.notEqual(retriedHolder, failedHolder.holderId)
  assert.equal((await pendingOutbox(env, workspace, failedHolder.holderId)).length, 1)
  await drainPendingOutboxByHolder(env, workspace, failedHolder.holderId)
  assert.equal(platform.isHeld(failedHolder.platformVersionId, failedHolder.holderId), false)
  assert.equal(platform.isHeld(retriedBinding.versionId, retriedHolder), true)
  assert.equal((await pendingOutbox(env, workspace, failedHolder.holderId)).length, 0)

  const activeProjectOutboxId = `out_test_active_project_${randomUUID()}`
  await insertIc011AssetOutbox(adminUrl, {
    id: activeProjectOutboxId,
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    platformVersionId: retriedBinding.versionId,
    holderId: retriedHolder,
  })
  const reconciled = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    '/reconcile',
    { body: {} },
  )
  assert.equal(reconciled.status, 200, reconciled.text)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, activeProjectOutboxId), 'pending')
  await drainPendingOutboxByHolder(env, workspace, retriedHolder)
  assert.equal(platform.isHeld(retriedBinding.versionId, retriedHolder), true)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, activeProjectOutboxId), 'done')
  assert.equal(
    await withAssetStore(
      env,
      async (store) =>
        (await store.assetsForProject(secondCanvas.id, workspace.workspaceId, workspace.namespace)).length,
    ),
    1,
  )
}

export async function runCanvasReleaseAtomicityScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  const image = await createImageEntry(ctx, workspace, 71)
  const canvas = await createCanvas(ctx, group, { name: '原子释放回执' })
  const node = canvasNode('image', '原子释放节点', 80)
  const saved = savedCanvas(
    await saveDocument(ctx, group, canvas.id, canvas.version, { ...canvas.document, nodes: [node] }, [
      { nodeId: node.id, entryId: image.id, requestId: randomUUID() },
    ]),
  )
  const binding = bindingOf(saved.document.nodes[0]!)
  const projectHolder = canvasPersonalHolder(platform, binding.versionId, canvas.id, node.id)
  const entry = (await listedEntry(ctx, group, image.id))!
  const personalReference = entry.references[0]!
  const personalHolder = `personal-ref:${personalReference.id}`
  const baselineReceipt = (await listPersonal(ctx, group.account.cookie, workspace.workspaceId)).receipt

  const dropSaveTrigger = await installIc011ReceiptFailureTrigger(adminUrl, workspace.account.userId)
  let failedSave: ApiResponse
  try {
    failedSave = await saveDocument(ctx, group, canvas.id, saved.version, {
      ...saved.document,
      nodes: [],
    })
  } finally {
    await dropSaveTrigger()
  }
  assert.ok(failedSave.status >= 500, failedSave.text)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)
  assert.equal((await listedEntry(ctx, group, image.id))?.references.length, 1)
  assert.equal(platform.isHeld(binding.versionId, projectHolder), true)
  assert.equal(platform.isHeld(image.assetVersionId!, personalHolder), true)
  assert.equal((await pendingOutbox(env, workspace)).length, 0)
  assert.deepEqual(
    (await listPersonal(ctx, group.account.cookie, workspace.workspaceId)).receipt,
    baselineReceipt,
  )

  savedCanvas(
    await saveDocument(ctx, group, canvas.id, saved.version, {
      ...saved.document,
      nodes: [],
    }),
  )
  assert.equal((await listedEntry(ctx, group, image.id))?.references.length, 0)
  assert.equal(platform.isHeld(binding.versionId, projectHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, personalHolder), false)
  assert.equal((await pendingOutbox(env, workspace)).length, 0)
  const liveReceipt = (await listPersonal(ctx, group.account.cookie, workspace.workspaceId)).receipt
  assert.equal(liveReceipt.revision, baselineReceipt.revision + 1)
  assert.deepEqual(await readIc011StoredReceipt(adminUrl, adminKey(workspace)), {
    digest: liveReceipt.digest,
    revision: liveReceipt.revision,
    entryCount: liveReceipt.entryCount,
  })

  const deleteCanvasProject = await createCanvas(ctx, group, { name: '整画布孤立引用' })
  const deleteNode = canvasNode('image', '整画布节点', 80)
  const deleteSaved = savedCanvas(
    await saveDocument(
      ctx,
      group,
      deleteCanvasProject.id,
      deleteCanvasProject.version,
      { ...deleteCanvasProject.document, nodes: [deleteNode] },
      [{ nodeId: deleteNode.id, entryId: image.id, requestId: randomUUID() }],
    ),
  )
  const deleteBinding = bindingOf(deleteSaved.document.nodes[0]!)
  const deleteProjectHolder = canvasPersonalHolder(
    platform,
    deleteBinding.versionId,
    deleteCanvasProject.id,
    deleteNode.id,
  )
  const orphanId = `prf_${randomUUID()}`
  const orphanHolder = `personal-ref:${orphanId}`
  await insertIc011PersonalReference(adminUrl, {
    id: orphanId,
    ...adminKey(workspace),
    entryId: image.id,
    assetVersionId: image.assetVersionId!,
    target: `canvas:${deleteCanvasProject.id}:node:orphan-${randomUUID()}`,
    holderId: orphanHolder,
  })
  assert.equal(platform.seedHold(image.assetVersionId!, orphanHolder), true)

  const dropDeleteTrigger = await installIc011ReceiptFailureTrigger(adminUrl, workspace.account.userId)
  let failedDelete: ApiResponse
  try {
    failedDelete = await ctx.client.request(canvasPath(group, deleteCanvasProject.id), {
      method: 'DELETE',
      cookie: group.account.cookie,
      body: { expectedVersion: deleteSaved.version },
    })
  } finally {
    await dropDeleteTrigger()
  }
  assert.ok(failedDelete.status >= 500, failedDelete.text)
  assert.deepEqual(await openCanvas(ctx, group, deleteCanvasProject.id), deleteSaved)
  assert.equal(platform.isHeld(deleteBinding.versionId, deleteProjectHolder), true)
  assert.equal(platform.isHeld(image.assetVersionId!, orphanHolder), true)
  assert.equal((await pendingOutbox(env, workspace)).length, 0)

  const deleted = await ctx.client.request(canvasPath(group, deleteCanvasProject.id), {
    method: 'DELETE',
    cookie: group.account.cookie,
    body: { expectedVersion: deleteSaved.version },
  })
  assert.equal(deleted.status, 200, deleted.text)
  assert.equal(platform.isHeld(deleteBinding.versionId, deleteProjectHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, orphanHolder), false)
  assert.equal(await readIc011PersonalReferenceState(adminUrl, orphanId), 'released')
  assert.equal((await pendingOutbox(env, workspace)).length, 0)
  const finalReceipt = (await listPersonal(ctx, group.account.cookie, workspace.workspaceId)).receipt
  assert.deepEqual(await readIc011StoredReceipt(adminUrl, adminKey(workspace)), {
    digest: finalReceipt.digest,
    revision: finalReceipt.revision,
    entryCount: finalReceipt.entryCount,
  })

  const exactCanvas = await createCanvas(ctx, group, { name: '精确 outbox 与持有隔离' })
  const exactNode = canvasNode('image', '精确释放节点', 80)
  const exactSaved = savedCanvas(
    await saveDocument(
      ctx,
      group,
      exactCanvas.id,
      exactCanvas.version,
      { ...exactCanvas.document, nodes: [exactNode] },
      [{ nodeId: exactNode.id, entryId: image.id, requestId: randomUUID() }],
    ),
  )
  const exactBinding = bindingOf(exactSaved.document.nodes[0]!)
  const exactProjectHolder = canvasPersonalHolder(
    platform,
    exactBinding.versionId,
    exactCanvas.id,
    exactNode.id,
  )
  const exactReferences = (await listedEntry(ctx, group, image.id))!.references
  assert.equal(exactReferences.length, 1)
  const exactPersonalHolder = `personal-ref:${exactReferences[0]!.id}`

  const holderActivity = await withAssetStore(env, async (store) => {
    const personal = {
      workspaceId: workspace.workspaceId,
      ownerNamespace: workspace.namespace,
      workbench: 'ic' as const,
      holderId: exactPersonalHolder,
      platformVersionId: image.assetVersionId!,
    }
    const project = {
      workspaceId: workspace.workspaceId,
      ownerNamespace: workspace.namespace,
      workbench: 'ic' as const,
      holderId: exactProjectHolder,
      platformVersionId: exactBinding.versionId,
    }
    return {
      personalExact: await store.holderIsActive(personal),
      personalWorkspace: await store.holderIsActive({
        ...personal,
        workspaceId: `${workspace.workspaceId}-other`,
      }),
      personalOwner: await store.holderIsActive({
        ...personal,
        ownerNamespace: `${workspace.namespace}-other`,
      }),
      personalCy: await store.holderIsActive({ ...personal, workbench: 'cy' }),
      personalJm: await store.holderIsActive({ ...personal, workbench: 'jm' }),
      personalVersion: await store.holderIsActive({
        ...personal,
        platformVersionId: `av_other_${randomUUID()}`,
      }),
      personalHolder: await store.holderIsActive({
        ...personal,
        holderId: `personal-ref:${randomUUID()}`,
      }),
      projectExact: await store.holderIsActive(project),
      projectWorkspace: await store.holderIsActive({
        ...project,
        workspaceId: `${workspace.workspaceId}-other`,
      }),
      projectOwner: await store.holderIsActive({
        ...project,
        ownerNamespace: `${workspace.namespace}-other`,
      }),
      projectVersion: await store.holderIsActive({
        ...project,
        platformVersionId: `av_other_${randomUUID()}`,
      }),
      projectHolder: await store.holderIsActive({ ...project, holderId: `other-${randomUUID()}` }),
    }
  })
  assert.deepEqual(holderActivity, {
    personalExact: true,
    personalWorkspace: false,
    personalOwner: false,
    personalCy: false,
    personalJm: false,
    personalVersion: false,
    personalHolder: false,
    projectExact: true,
    projectWorkspace: false,
    projectOwner: false,
    projectVersion: false,
    projectHolder: false,
  })

  const unrelatedHolder = `personal-entry:unrelated-${randomUUID()}`
  const unrelatedOutboxId = `out_test_unrelated_${randomUUID()}`
  assert.equal(platform.seedHold(image.assetVersionId!, unrelatedHolder), true)
  await insertIc011AssetOutbox(adminUrl, {
    id: unrelatedOutboxId,
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    platformVersionId: image.assetVersionId!,
    holderId: unrelatedHolder,
  })

  savedCanvas(
    await saveDocument(ctx, group, exactCanvas.id, exactSaved.version, {
      ...exactSaved.document,
      nodes: [],
    }),
  )
  assert.equal(platform.isHeld(exactBinding.versionId, exactProjectHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, exactPersonalHolder), false)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, unrelatedOutboxId), 'pending')
  assert.equal(platform.isHeld(image.assetVersionId!, unrelatedHolder), true)

  await drainPendingOutboxByHolder(env, workspace, unrelatedHolder)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, unrelatedOutboxId), 'done')
  assert.equal(platform.isHeld(image.assetVersionId!, unrelatedHolder), false)
}

export async function runProvisionalOutboxLeaseScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  const image = await createImageEntry(ctx, workspace, 89)
  const canvas = await createCanvas(ctx, group, { name: '导入预占租约' })
  const node = canvasNode('image', '预占租约节点', 80)
  const requestId = randomUUID()
  const holderPrefix = `canvas-personal:${canvas.id}:${node.id}:`
  const gate = platform.pauseNextHold()
  const saving = saveDocument(ctx, group, canvas.id, canvas.version, { ...canvas.document, nodes: [node] }, [
    { nodeId: node.id, entryId: image.id, requestId },
  ])
  await gate.started
  const inFlight = await readIc011PendingAssetOutboxes(adminUrl, {
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
  })
  assert.equal(inFlight.length, 2, '临时项目副本与个人引用各一条 outbox')
  const inFlightProject = inFlight.find((row) => row.holderId.startsWith(holderPrefix))
  const inFlightPersonal = inFlight.find((row) => row.holderId.startsWith('personal-ref:'))
  assert.ok(inFlightProject)
  assert.ok(inFlightPersonal)
  assert.notEqual(inFlightProject.id, inFlightPersonal.id)
  assert.match(inFlightProject.holderId, /^canvas-personal:.*:[0-9a-f]{8}$/u)
  assert.equal(inFlightProject.platformVersionId !== image.assetVersionId, true)
  assert.equal(inFlightPersonal.platformVersionId, image.assetVersionId)
  for (const row of [inFlightProject, inFlightPersonal]) {
    assert.match(row.leaseOwner ?? '', /^canvas-import:/u)
    assert.ok(row.leaseExpiresAt instanceof Date)
    assert.ok(row.leaseExpiresAt.getTime() > Date.now())
  }
  const workerVisible = await withAssetStore(env, async (store) => {
    const claimable = (await store.claimableOutbox(new Date(), 500)).filter((row) =>
      inFlight.some((expected) => expected.id === row.id),
    )
    const pending = (await store.pendingOutbox(workspace.workspaceId, workspace.namespace)).filter((row) =>
      inFlight.some((expected) => expected.id === row.id),
    )
    return { claimable: claimable.map((row) => row.id), pending: pending.map((row) => row.id) }
  })
  assert.deepEqual(workerVisible, { claimable: [], pending: [] })

  gate.release()
  const saved = savedCanvas(await saving)
  const binding = bindingOf(saved.document.nodes[0]!)
  const holder = canvasPersonalHolder(platform, binding.versionId, canvas.id, node.id)
  assert.equal(platform.isHeld(binding.versionId, holder), true)
  assert.equal(platform.isHeld(image.assetVersionId!, inFlightPersonal.holderId), true)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, inFlightProject.id), 'done')
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, inFlightPersonal.id), 'done')
  assert.equal(
    (
      await readIc011PendingAssetOutboxesByHolderPrefix(adminUrl, {
        workspaceId: workspace.workspaceId,
        ownerNamespace: workspace.namespace,
        holderPrefix,
      })
    ).length,
    0,
  )
}
