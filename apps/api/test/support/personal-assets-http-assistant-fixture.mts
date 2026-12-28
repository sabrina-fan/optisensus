import assert from 'node:assert/strict'
import { createPrivateKey, randomUUID } from 'node:crypto'
import { databaseAdminUrl } from '@optisensus/database'
import type { CanvasDocument } from '../../src/canvas/index.ts'
import {
  readIc011PersonalReferenceById,
  readIc011StoredReceipt,
  readIc011PendingAssetOutboxes,
  installIc011ReceiptFailureTrigger,
  seedIc011AssistantChange,
} from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import {
  canvasOf,
  canvasPath,
  createCanvas,
  openCanvas,
  type CanvasProjectView,
} from './canvas-http-client.mts'
import {
  listPersonal,
  requestPersonal,
  syntheticPng,
  type IcWorkspace,
  type PersonalAssetEntryView,
} from './personal-assets-http-setup.mts'
import {
  canvasNode,
  createEntry,
  groupOf,
  saveDocument,
  withAssetStore,
  type Group,
  type AssetBinding,
} from './personal-assets-http-canvas-shared.mts'

function assistantPath(workspaceId: string, canvasId: string, suffix: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/canvases/${canvasId}/assistant${suffix}`
}

async function createImageEntry(
  ctx: FlowContext,
  workspace: IcWorkspace,
  seed: number,
): Promise<PersonalAssetEntryView> {
  return createEntry(ctx, workspace, {
    kind: 'image',
    title: `助手释放图片 ${seed}`,
    fileName: `assistant-release-${seed}.png`,
    contentType: 'image/png',
    contentBase64: syntheticPng(seed, 240).toString('base64'),
    width: 240,
    height: 160,
  })
}

async function importedCanvas(
  ctx: FlowContext,
  group: Group,
  image: PersonalAssetEntryView,
  name: string,
): Promise<CanvasProjectView> {
  const canvas = await createCanvas(ctx, group, { name })
  const node = { ...canvasNode('image', name + '节点', 80), type: image.kind }
  const response = await saveDocument(ctx, {
    group,
    canvasId: canvas.id,
    expectedVersion: canvas.version,
    document: { ...canvas.document, nodes: [node] },
    imports: [{ nodeId: node.id, entryId: image.id, requestId: randomUUID() }],
  })
  return canvasOf(response)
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

export function fixture(ctx: FlowContext, env: ApiHttpTestEnvironment, workspace: IcWorkspace) {
  const group = groupOf(workspace)
  const adminUrl = databaseAdminUrl(env.container.adminUrl, env.space.database)
  const { workspaceId, namespace: ownerNamespace, account } = group
  const key = { workspaceId, ownerNamespace, userId: account.userId }
  const list = () => listPersonal(ctx, account.cookie, workspaceId)
  const methods = changeMethods(ctx, group, adminUrl)
  const path = (id: string) => canvasPath(group, id)
  return {
    ctx,
    env,
    group,
    adminUrl,
    platform: env.platform,
    list,
    ...methods,
    drain: (id: string) => drainRelease(ctx, env, group, id),
    pending: () => readIc011PendingAssetOutboxes(adminUrl, key),
    ref: (id: string) => readIc011PersonalReferenceById(adminUrl, id),
    stored: () => readIc011StoredReceipt(adminUrl, key),
    addImage: (seed: number) => createImageEntry(ctx, workspace, seed),
    imported: (entry: PersonalAssetEntryView, name: string) => importedCanvas(ctx, group, entry, name),
    open: (id: string) => openCanvas(ctx, group, id),
    project: (id: string, binding: AssetBinding) => projectReferenceState(env, group, id, binding),
    personal: (suffix: string, body = {}) =>
      requestPersonal(ctx, account.cookie, workspaceId, suffix, { body }),
    preview: (canvas: CanvasProjectView) =>
      ctx.client.request(
        path(canvas.id) + `/media/preview?version=${canvas.version}&nodeId=${canvas.document.nodes[0]!.id}`,
        { cookie: account.cookie },
      ),
    async save(canvas: CanvasProjectView, document: CanvasDocument, entryId?: string) {
      const imports = entryId ? [{ requestId: randomUUID(), entryId, nodeId: document.nodes[0]!.id }] : []
      return canvasOf(
        await ctx.client.request(path(canvas.id) + '/document', {
          method: 'PUT',
          cookie: account.cookie,
          body: { expectedVersion: canvas.version, document, imports },
        }),
      )
    },
    async refs(entry: PersonalAssetEntryView) {
      return (await list()).entries.find((row) => row.id === entry.id)?.references ?? []
    },
    receiptFailure: () => installIc011ReceiptFailureTrigger(adminUrl, account.userId),
  }
}

export type Fixture = ReturnType<typeof fixture>

function changeMethods(ctx: FlowContext, group: Group, adminUrl: string) {
  const { account, workspaceId } = group
  const change = async (canvas: CanvasProjectView, other: CanvasDocument, legacy = false) => {
    const nodeId = canvas.document.nodes[0]?.id ?? other.nodes[0]!.id
    const grantId = await createGrant(ctx, group, canvas.id, nodeId)
    const id = await seedChange(adminUrl, group, {
      canvasId: canvas.id,
      grantId,
      nodeId,
      baseVersion: legacy ? canvas.version - 1 : canvas.version,
      before: legacy ? other : canvas.document,
      after: legacy ? canvas.document : other,
      status: legacy ? 'applied' : 'pending',
      ...(legacy ? { appliedVersion: canvas.version } : {}),
    })
    const path = assistantPath(workspaceId, canvas.id, `/changes/${id}`)
    const post = (action: string, cookie = account.cookie) =>
      ctx.client.request(path + '/' + action, { method: 'POST', cookie, body: {} })
    return {
      confirm: (cookie?: string) => post('confirm', cookie),
      undo: (cookie?: string) => post('undo', cookie),
      detail: () => ctx.client.request(path, { cookie: account.cookie }),
    }
  }
  return {
    propose: (before: CanvasProjectView, after: CanvasDocument) => change(before, after),
    deleteNode: (before: CanvasProjectView, legacy = false) =>
      change(before, { ...before.document, nodes: [] }, legacy),
  }
}

async function drainRelease(ctx: FlowContext, env: ApiHttpTestEnvironment, group: Group, id: string) {
  const { drainAssetOutboxRow } = (await import(
    new URL('../../dist/asset-outbox-drain.js', import.meta.url).href
  )) as typeof import('../../src/asset-outbox-drain.ts')
  const { PlatformAssetsClient } = (await import(
    new URL('../../dist/platform-assets.client.js', import.meta.url).href
  )) as typeof import('../../src/platform-assets.client.ts')
  const platform = new PlatformAssetsClient(
    { baseUrl: env.platform.url, timeoutMs: 3000, requestTimeoutMs: 30000 },
    { ...ctx.identity, privateKey: createPrivateKey(ctx.privatePem), environment: 'test', ttlSeconds: 30 },
  )
  const { workspaceId, namespace: ownerNamespace } = group
  await withAssetStore(env, async (assetStore) => {
    const row = await assetStore.claimOutboxLease(
      id,
      'worker:' + randomUUID(),
      new Date(),
      new Date(Date.now() + 60_000),
      {
        where: { workspaceId, ownerNamespace, operation: 'release' },
      },
    )
    assert.ok(row?.leaseToken)
    const caller = { ownerNamespace, actorId: 'outbox-worker' }
    const result = await drainAssetOutboxRow(
      { assetStore, platform, caller, workspaceId, ownerNamespace, workbench: 'ic' },
      row,
    )
    assert.equal(result, 'done')
  })
}
