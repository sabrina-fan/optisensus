import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { AssetStore } from '../../src/asset-store.ts'
import type { CanvasDocument, CanvasNode } from '../../src/canvas/index.ts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { ActiveAccount } from './permissions-http-flow.mts'
import { canvasPath, type CanvasProjectView } from './canvas-http-client.mts'
import {
  listPersonal,
  requestPersonal,
  type IcWorkspace,
  type PersonalAssetEntryView,
} from './personal-assets-http-setup.mts'

export type Group = {
  account: ActiveAccount
  workspaceId: string
  namespace: string
  workbench: 'ic'
}

export type ImportDeclaration = { nodeId: string; entryId: string; requestId: string }
export type AssetBinding = { assetId: string; versionLinkId: string; referenceId: string; versionId: string }

export type SaveDocumentRequest = {
  group: Group
  canvasId: string
  expectedVersion: number
  document: CanvasDocument
  imports?: readonly ImportDeclaration[]
}

export function groupOf(workspace: IcWorkspace, account = workspace.account): Group {
  return {
    account,
    workspaceId: workspace.workspaceId,
    namespace: workspace.namespace,
    workbench: 'ic',
  }
}

export function canvasDocumentPath(workspaceId: string, canvasId: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/canvases/${canvasId}/document`
}

export function canvasNode(type: 'text' | 'image' | 'video' | 'audio', title: string, x: number): CanvasNode {
  const size = {
    video: { width: 416, height: 300 },
    audio: { width: 416, height: 144 },
    image: { width: 288, height: 232 },
    text: { width: 288, height: 168 },
  }[type]
  return {
    id: randomUUID(),
    type,
    title,
    position: { x, y: 80 },
    ...size,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: {},
  }
}

export function bindingOf(node: CanvasNode): AssetBinding {
  const value = node.metadata.assetReference
  assert.ok(value && typeof value === 'object' && !Array.isArray(value))
  const binding = value as Partial<AssetBinding>
  assert.ok(binding.assetId && binding.versionLinkId && binding.referenceId && binding.versionId)
  return binding as AssetBinding
}

export function hasCanvasPersonalHold(
  platform: AssetsPlatformStub,
  versionId: string,
  canvasId: string,
  nodeId: string,
): boolean {
  const prefix = `canvas-personal:${canvasId}:${nodeId}:`
  return platform
    .activeHolds(versionId)
    .some((holderId) => holderId.startsWith(prefix) && /^[0-9a-f]{8}$/.test(holderId.slice(prefix.length)))
}

export function codeOf(response: ApiResponse): string {
  const code = (response.body as { code?: unknown }).code
  return typeof code === 'string' ? code : ''
}

export async function createEntry(
  ctx: FlowContext,
  workspace: IcWorkspace,
  body: Record<string, unknown>,
): Promise<PersonalAssetEntryView> {
  const response = await requestPersonal(ctx, workspace.account.cookie, workspace.workspaceId, '/entries', {
    body,
  })
  assert.equal(response.status, 201, response.text)
  const entry = (response.body as { entry?: PersonalAssetEntryView }).entry
  assert.ok(entry)
  return entry
}

export async function saveDocument(
  ctx: FlowContext,
  { group, canvasId, expectedVersion, document, imports }: SaveDocumentRequest,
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

export function savedCanvas(response: ApiResponse, status = 200): CanvasProjectView {
  assert.equal(response.status, status, response.text)
  const canvas = (response.body as { canvas?: CanvasProjectView }).canvas
  assert.ok(canvas)
  return canvas
}

export async function previewMedia(
  ctx: FlowContext,
  group: Group,
  canvas: CanvasProjectView,
  nodeId: string,
): Promise<ApiResponse> {
  return ctx.client.request(
    canvasPath(group, canvas.id) +
      `/media/preview?version=${canvas.version}&nodeId=${encodeURIComponent(nodeId)}`,
    { cookie: group.account.cookie },
  )
}

export async function withAssetStore<T>(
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

export async function listedEntry(
  ctx: FlowContext,
  group: Group,
  entryId: string,
): Promise<PersonalAssetEntryView | undefined> {
  return (await listPersonal(ctx, group.account.cookie, group.workspaceId)).entries.find(
    (entry) => entry.id === entryId,
  )
}

export async function projectReference(
  env: ApiHttpTestEnvironment,
  group: Group,
  canvasId: string,
  binding: AssetBinding,
) {
  return withAssetStore(env, (store) =>
    store.referenceFor(canvasId, binding.assetId, group.workspaceId, group.namespace),
  )
}

export async function projectAssetCount(
  env: ApiHttpTestEnvironment,
  group: Group,
  canvasId: string,
): Promise<number> {
  return withAssetStore(
    env,
    async (store) => (await store.assetsForProject(canvasId, group.workspaceId, group.namespace)).length,
  )
}

export function mediaCopies(document: CanvasDocument, nodeId: string): CanvasNode {
  const source = document.nodes.find((node) => node.id === nodeId)!
  const metadata = { ...source.metadata }
  delete metadata.importRequestId
  return {
    ...source,
    id: randomUUID(),
    title: source.title + ' · 共享副本',
    position: { x: source.position.x + 360, y: source.position.y },
    metadata,
  }
}
