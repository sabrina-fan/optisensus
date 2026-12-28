import assert from 'node:assert/strict'
import { createPrivateKey } from 'node:crypto'
import { databaseAdminUrl } from '@optisensus/database'
import type { HoldOutboxRecord } from '../../src/asset-records.ts'
import type { PlatformAssetsClient } from '../../src/platform-assets.client.ts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { identityConfig, privatePem } from './identity-http-fixtures.mts'
import { syntheticPng, type IcWorkspace, type PersonalAssetEntryView } from './personal-assets-http-setup.mts'
import {
  createEntry,
  withAssetStore,
  type Group,
  type SaveDocumentRequest,
} from './personal-assets-http-canvas-shared.mts'
import type { CanvasProjectView } from './canvas-http-client.mts'

export function nodeChange(
  group: Group,
  canvas: CanvasProjectView,
  nodes: CanvasProjectView['document']['nodes'],
): SaveDocumentRequest {
  return {
    group,
    canvasId: canvas.id,
    expectedVersion: canvas.version,
    document: { ...canvas.document, nodes },
  }
}

export async function createImageEntry(
  ctx: FlowContext,
  workspace: IcWorkspace,
  seed: number,
): Promise<PersonalAssetEntryView> {
  return createEntry(ctx, workspace, {
    kind: 'image',
    title: `完整性图片 ${seed}`,
    fileName: `integrity-${seed}.png`,
    contentType: 'image/png',
    contentBase64: syntheticPng(seed, 240).toString('base64'),
    width: 240,
    height: 160,
  })
}

export function canvasPersonalHolder(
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

export function adminUrlOf(env: ApiHttpTestEnvironment): string {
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

export async function pendingOutbox(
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

export async function drainPendingOutboxByHolder(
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

export function adminKey(workspace: IcWorkspace) {
  return {
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    userId: workspace.account.userId,
  }
}
