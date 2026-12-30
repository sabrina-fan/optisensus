import { isRecord } from './mp-005-contract-base.ts'
import { randomUUID } from 'node:crypto'
import { accessFail, isIdentifier } from './access-policy.js'
import { referenceHolderId } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { normalizedContentType } from './asset-views.js'
import { safeFormat } from './canvas-preview-source.js'
import type { CanvasHttpScope } from './canvas-http-scope.js'
import type { CanvasStore } from './canvas-store.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'
import { CanvasError } from './canvas/errors.ts'
import { replaceable, replaceMedia, type BoundMedia } from './canvas-node-media-edit.ts'

export type NodeContext = {
  scope: CanvasHttpScope
  store: CanvasStore
  canvasId: string
  assets: AssetStore
  platform: PlatformAssetsClient
  check: (projectId: string) => Promise<void>
}
export function invalidNode(): never {
  throw new CanvasError('INVALID_CANVAS_INPUT', '节点或素材输入不匹配')
}
function denied(): never {
  return accessFail('ASSET_FORBIDDEN', '未获授权或素材版本已变化', 403, 'node_asset_unavailable')
}

export type VerifiedOutput = {
  assetId: string
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
}
export async function verifiedLink(
  ctx: NodeContext,
  projectId: string,
  assetId: string,
  versionId: string,
  receipt?: VerifiedOutput,
) {
  const { assets, scope, platform } = ctx
  const { workspaceId, ownerNamespace, userId } = scope
  await ctx.check(projectId)
  const asset = await assets.assetById(assetId, workspaceId, ownerNamespace)
  if (!asset || asset.projectId !== projectId || asset.status !== 'active') denied()
  const link = await assets.versionLinkByPlatformId(versionId, workspaceId, ownerNamespace)
  if (!link || link.assetId !== assetId) denied()
  const mime = normalizedContentType(link.contentType)
  const actual = receipt ?? (await platform.getVersion({ ownerNamespace, actorId: userId }, versionId))
  verifyVersion(actual, link, mime, versionId)
  return { ...link, mime }
}

type Link = Awaited<ReturnType<typeof verifiedLink>>
type Rollback = Array<() => Promise<unknown>>
export async function bindNode(ctx: NodeContext, link: Link, rollback: Rollback): Promise<BoundMedia> {
  const { assets, canvasId: projectId, scope, platform } = ctx
  const { workspaceId, ownerNamespace, userId } = scope
  const {
    assetId,
    platformVersionId: versionId,
    id: versionLinkId,
    mime: mimeType,
    byteSize: bytes,
    sha256,
  } = link
  let ref = await assets.referenceFor(projectId, assetId, workspaceId, ownerNamespace)
  if (!ref || ref.state === 'released') {
    const id = 'ref_' + randomUUID()
    const holderId = referenceHolderId(id)
    const caller = { actorId: userId, ownerNamespace }
    const key = { workspaceId, ownerNamespace, assetId, projectId }
    const pending = await assets.createReference({
      ...key,
      id,
      versionLinkId,
      platformVersionId: versionId,
      holderId,
      state: 'pending_hold',
    })
    const target = { ...key, referenceId: pending.id }
    rollback.push(() => assets.releaseReference({ ...target, outboxId: 'out_' + randomUUID() }))
    await platform.acquireHold(caller, versionId, holderId)
    ref = await assets.activatePendingReference(target)
  }
  if (
    !ref ||
    ref.state !== 'active' ||
    ref.versionLinkId !== versionLinkId ||
    ref.platformVersionId !== versionId
  )
    denied()
  const key = randomUUID()
  const extension = mimeType.split('/')[1]
  return {
    ref: { assetId, versionLinkId, versionId, referenceId: ref.id },
    media: { storageKey: 'node:' + key, path: 'media/' + key + '.' + extension, mimeType, bytes, sha256 },
  }
}

export async function rollbackNode(actions: Rollback) {
  await Promise.allSettled(actions.map((run) => run()))
}

function verifyVersion(
  actual: VerifiedOutput | import('./platform-assets.client.js').PlatformVersion,
  link: import('./asset-records.js').VersionLinkRecord,
  mime: string,
  versionId: string,
) {
  if (
    !safeFormat(mime) ||
    ('status' in actual &&
      (actual.status !== 'ready' || !(Date.parse(actual.retentionUntil) > Date.now()))) ||
    actual.versionId !== versionId ||
    actual.sha256 !== link.sha256 ||
    actual.byteSize !== link.byteSize ||
    normalizedContentType(actual.contentType) !== mime
  )
    denied()
}
export async function editNodeMedia(ctx: NodeContext, body: unknown) {
  if (!isRecord(body) || Object.keys(body).length !== 5) invalidNode()
  const { projectId, nodeId, expectedVersion, assetId, versionId } = body
  if (
    !isIdentifier(projectId) ||
    !isIdentifier(nodeId) ||
    !isIdentifier(assetId) ||
    !isIdentifier(versionId) ||
    !Number.isSafeInteger(expectedVersion)
  )
    invalidNode()
  const { workspaceId, ownerNamespace, workbench } = ctx.scope
  const scope = { workspaceId, ownerNamespace, workbench }
  const input = { scope, projectId: ctx.canvasId, expectedVersion, document: null }
  const link = await verifiedLink(ctx, projectId, assetId, versionId)
  return ctx.store.saveDocumentLocked(input, {
    state: [] as Rollback,
    abort: rollbackNode,
    async run(locked, rollback) {
      const { document, version } = locked.current
      if (version !== expectedVersion)
        throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布已变更，请重新打开')
      replaceable(document, nodeId, link.mime)
      await ctx.check(projectId)
      const bound = await bindNode(ctx, link, rollback)
      await ctx.check(projectId)
      return locked.persist(replaceMedia(document, nodeId, bound))
    },
  })
}
