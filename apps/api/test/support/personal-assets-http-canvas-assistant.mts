import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { databaseAdminUrl } from '@optisensus/database'
import type { AssetStore } from '../../src/asset-store.ts'
import type { CanvasDocument, CanvasNode } from '../../src/canvas/index.ts'
import {
  installIc011ReceiptFailureTrigger,
  seedIc011AssistantChange,
} from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { canvasOf, createCanvas, openCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import {
  listPersonal,
  requestPersonal,
  syntheticPng,
  type IcWorkspace,
  type PersonalAssetEntryView,
} from './personal-assets-http-setup.mts'

type Group = ReturnType<typeof groupOf>
type AssetBinding = { assetId: string; versionLinkId: string; referenceId: string; versionId: string }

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

function assistantPath(workspaceId: string, canvasId: string, suffix: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/canvases/${canvasId}/assistant${suffix}`
}

function canvasNode(title: string): CanvasNode {
  return {
    id: randomUUID(),
    type: 'image',
    title,
    position: { x: 80, y: 80 },
    width: 288,
    height: 232,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: {},
  }
}

function bindingOf(node: CanvasNode): AssetBinding {
  const value = node.metadata.assetReference
  assert.ok(value && typeof value === 'object' && !Array.isArray(value))
  const binding = value as Partial<AssetBinding>
  assert.ok(binding.assetId && binding.versionLinkId && binding.referenceId && binding.versionId)
  return binding as AssetBinding
}

async function createImageEntry(
  ctx: FlowContext,
  workspace: IcWorkspace,
  seed: number,
): Promise<PersonalAssetEntryView> {
  const response = await requestPersonal(ctx, workspace.account.cookie, workspace.workspaceId, '/entries', {
    body: {
      kind: 'image',
      title: `助手释放图片 ${seed}`,
      fileName: `assistant-release-${seed}.png`,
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

async function importedCanvas(
  ctx: FlowContext,
  group: Group,
  workspace: IcWorkspace,
  image: PersonalAssetEntryView,
  name: string,
): Promise<CanvasProjectView> {
  const canvas = await createCanvas(ctx, group, { name })
  const node = canvasNode(name + '节点')
  const response = await ctx.client.request(canvasDocumentPath(group.workspaceId, canvas.id), {
    method: 'PUT',
    cookie: group.account.cookie,
    body: {
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes: [node] },
      imports: [{ nodeId: node.id, entryId: image.id, requestId: randomUUID() }],
    },
  })
  return canvasOf(response)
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

async function createGrant(
  ctx: FlowContext,
  group: Group,
  canvasId: string,
  nodeId: string,
): Promise<string> {
  const response = await ctx.client.request(assistantPath(group.workspaceId, canvasId, '/grants'), {
    method: 'POST',
    cookie: group.account.cookie,
    body: { allowedTools: ['delete_node'], allowedNodeIds: [nodeId] },
  })
  assert.equal(response.status, 201, response.text)
  const grant = (response.body as { grant?: { id: string } }).grant
  assert.ok(grant)
  return grant.id
}

async function seedChange(
  adminUrl: string,
  group: Group,
  input: {
    canvasId: string
    grantId: string
    nodeId: string
    baseVersion: number
    before: CanvasDocument
    after: CanvasDocument
    status: 'pending' | 'applied'
    appliedVersion?: number
  },
): Promise<string> {
  return seedIc011AssistantChange(adminUrl, {
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    userId: group.account.userId,
    canvasId: input.canvasId,
    grantId: input.grantId,
    nodeId: input.nodeId,
    baseVersion: input.baseVersion,
    beforeDocument: input.before,
    afterDocument: input.after,
    status: input.status,
    ...(input.appliedVersion === undefined ? {} : { appliedVersion: input.appliedVersion }),
  })
}

async function installReceiptFailureTrigger(adminUrl: string, userId: string): Promise<() => Promise<void>> {
  return installIc011ReceiptFailureTrigger(adminUrl, userId)
}

async function referenceCount(ctx: FlowContext, group: Group, entryId: string): Promise<number> {
  const entries = (await listPersonal(ctx, group.account.cookie, group.workspaceId)).entries
  return entries.find((entry) => entry.id === entryId)?.references.length ?? 0
}

async function projectReferenceState(
  env: ApiHttpTestEnvironment,
  group: Group,
  canvasId: string,
  binding: AssetBinding,
): Promise<string | undefined> {
  return withAssetStore(
    env,
    async (store) =>
      (await store.referenceFor(canvasId, binding.assetId, group.workspaceId, group.namespace))?.state,
  )
}

function canvasPersonalHolder(
  versionId: string,
  activeHolds: string[],
  canvasId: string,
  nodeId: string,
): string {
  const prefix = `canvas-personal:${canvasId}:${nodeId}:`
  const holders = activeHolds.filter(
    (holderId) => holderId.startsWith(prefix) && /^[0-9a-f]{8}$/.test(holderId.slice(prefix.length)),
  )
  assert.equal(holders.length, 1, `版本 ${versionId} 应有唯一项目持有`)
  return holders[0]!
}

async function pendingCanvasOutboxes(env: ApiHttpTestEnvironment, group: Group): Promise<number> {
  return withAssetStore(
    env,
    async (store) => (await store.pendingOutbox(group.workspaceId, group.namespace)).length,
  )
}

export async function runAssistantResourceReleaseScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const adminUrl = databaseAdminUrl(env.container.adminUrl, env.space.database)
  const platform = env.platform
  const image = await createImageEntry(ctx, workspace, 83)

  const confirmCanvas = await importedCanvas(ctx, group, workspace, image, '助手确认释放')
  const confirmNode = confirmCanvas.document.nodes[0]!
  const confirmBinding = bindingOf(confirmNode)
  const confirmHolder = canvasPersonalHolder(
    confirmBinding.versionId,
    platform.activeHolds(confirmBinding.versionId),
    confirmCanvas.id,
    confirmNode.id,
  )
  assert.equal(
    platform.isHeld(
      image.assetVersionId!,
      `personal-ref:${
        (await listPersonal(ctx, group.account.cookie, group.workspaceId)).entries.find(
          (entry) => entry.id === image.id,
        )!.references[0]!.id
      }`,
    ),
    true,
  )
  const confirmGrant = await createGrant(ctx, group, confirmCanvas.id, confirmNode.id)
  const confirmAfter = { ...confirmCanvas.document, nodes: [] }
  const confirmChange = await seedChange(adminUrl, group, {
    canvasId: confirmCanvas.id,
    grantId: confirmGrant,
    nodeId: confirmNode.id,
    baseVersion: confirmCanvas.version,
    before: confirmCanvas.document,
    after: confirmAfter,
    status: 'pending',
  })

  const dropConfirmTrigger = await installReceiptFailureTrigger(adminUrl, group.account.userId)
  let failedConfirm
  try {
    failedConfirm = await ctx.client.request(
      assistantPath(group.workspaceId, confirmCanvas.id, `/changes/${confirmChange}/confirm`),
      { method: 'POST', cookie: group.account.cookie, body: {} },
    )
  } finally {
    await dropConfirmTrigger()
  }
  assert.ok(failedConfirm.status >= 500, failedConfirm.text)
  assert.deepEqual(await openCanvas(ctx, group, confirmCanvas.id), confirmCanvas)
  assert.equal(await referenceCount(ctx, group, image.id), 1)
  assert.equal(platform.isHeld(confirmBinding.versionId, confirmHolder), true)
  assert.equal(await pendingCanvasOutboxes(env, group), 0)

  const confirmedResponse = await ctx.client.request(
    assistantPath(group.workspaceId, confirmCanvas.id, `/changes/${confirmChange}/confirm`),
    { method: 'POST', cookie: group.account.cookie, body: {} },
  )
  const confirmed = canvasOf(confirmedResponse)
  assert.equal(confirmed.version, confirmCanvas.version + 1)
  assert.equal(confirmed.document.nodes.length, 0)
  assert.equal(await projectReferenceState(env, group, confirmCanvas.id, confirmBinding), 'released')
  assert.equal(await referenceCount(ctx, group, image.id), 0)
  assert.equal(platform.isHeld(confirmBinding.versionId, confirmHolder), false)
  assert.equal(await pendingCanvasOutboxes(env, group), 0)

  const undoCanvas = await importedCanvas(ctx, group, workspace, image, '助手撤销释放')
  const undoNode = undoCanvas.document.nodes[0]!
  const undoBinding = bindingOf(undoNode)
  const undoHolder = canvasPersonalHolder(
    undoBinding.versionId,
    platform.activeHolds(undoBinding.versionId),
    undoCanvas.id,
    undoNode.id,
  )
  const undoGrant = await createGrant(ctx, group, undoCanvas.id, undoNode.id)
  const undoBefore = { ...undoCanvas.document, nodes: [] }
  const undoChange = await seedChange(adminUrl, group, {
    canvasId: undoCanvas.id,
    grantId: undoGrant,
    nodeId: undoNode.id,
    baseVersion: undoCanvas.version - 1,
    before: undoBefore,
    after: undoCanvas.document,
    status: 'applied',
    appliedVersion: undoCanvas.version,
  })

  const dropUndoTrigger = await installReceiptFailureTrigger(adminUrl, group.account.userId)
  let failedUndo
  try {
    failedUndo = await ctx.client.request(
      assistantPath(group.workspaceId, undoCanvas.id, `/changes/${undoChange}/undo`),
      { method: 'POST', cookie: group.account.cookie, body: {} },
    )
  } finally {
    await dropUndoTrigger()
  }
  assert.ok(failedUndo.status >= 500, failedUndo.text)
  assert.deepEqual(await openCanvas(ctx, group, undoCanvas.id), undoCanvas)
  assert.equal(await referenceCount(ctx, group, image.id), 1)
  assert.equal(platform.isHeld(undoBinding.versionId, undoHolder), true)
  assert.equal(await pendingCanvasOutboxes(env, group), 0)

  const undoneResponse = await ctx.client.request(
    assistantPath(group.workspaceId, undoCanvas.id, `/changes/${undoChange}/undo`),
    { method: 'POST', cookie: group.account.cookie, body: {} },
  )
  const undone = canvasOf(undoneResponse)
  assert.equal(undone.version, undoCanvas.version + 1)
  assert.equal(undone.document.nodes.length, 0)
  assert.equal(await projectReferenceState(env, group, undoCanvas.id, undoBinding), 'released')
  assert.equal(await referenceCount(ctx, group, image.id), 0)
  assert.equal(platform.isHeld(undoBinding.versionId, undoHolder), false)
  assert.equal(await pendingCanvasOutboxes(env, group), 0)
}
