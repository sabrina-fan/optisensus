import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { accessFail } from './access-policy.ts'
import type { AssetStore } from './asset-store.ts'
import type { ImportNewAssetInput } from './asset-store-import.ts'
import { normalizedContentType } from './asset-views.ts'
import { CanvasError, type CanvasDocument, type CanvasNode, type CanvasProject } from './canvas/index.ts'
import { resolveFrameSource } from './canvas-frame-request.ts'
import type { CanvasStore } from './canvas-store.ts'
import type { PlatformAssetsClient, PlatformVersion } from './platform-assets.client.ts'
import type { AuthorizedWorkbenchScope } from './workbench-access.service.ts'

export type CanvasDerivedAssetInput = {
  scope: { workspaceId: string; ownerNamespace: string; userId: string; workbench: 'ic'; canWrite?: boolean }
  store: Pick<CanvasStore, 'open' | 'saveDocument'>
  assetStore: AssetStore
  platform: Pick<PlatformAssetsClient, 'getVersion' | 'acquireHold' | 'releaseHold'>
  canvasId: string
  expectedVersion: number
  document: CanvasDocument
  nodeId: string
  version: PlatformVersion
  reauthorize?: (() => Promise<AuthorizedWorkbenchScope>) | undefined
}

function unavailable(): never {
  return accessFail(
    'CANVAS_MEDIA_UNAVAILABLE',
    '派生媒体或来源版本不可用',
    409,
    'canvas_derived_asset_invalid',
  )
}

function conflict(): never {
  throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
}

async function checkAccess(input: CanvasDerivedAssetInput) {
  const { scope } = input
  const current = input.reauthorize ? await input.reauthorize() : scope
  if (
    !current.canWrite ||
    current.workbench !== 'ic' ||
    current.workspaceId !== scope.workspaceId ||
    current.ownerNamespace !== scope.ownerNamespace ||
    current.userId !== scope.userId
  ) {
    accessFail('ROLE_FORBIDDEN', '没有写入画布的权限', 403, 'canvas_write_revoked')
  }
}

function canvasScope({ scope }: CanvasDerivedAssetInput) {
  return { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: scope.workbench }
}

function callerOf({ scope }: CanvasDerivedAssetInput) {
  return { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
}

function sameVersion(actual: PlatformVersion, expected: PlatformVersion) {
  return (
    expected.status === 'ready' &&
    actual.status === 'ready' &&
    actual.versionId === expected.versionId &&
    actual.sha256 === expected.sha256 &&
    actual.byteSize === expected.byteSize &&
    normalizedContentType(actual.contentType) === normalizedContentType(expected.contentType) &&
    Date.parse(actual.retentionUntil) > Date.now()
  )
}

async function validateOutput(input: CanvasDerivedAssetInput, node: CanvasNode) {
  const { version, document, platform } = input
  const media = document.media.find((item) => item.storageKey === node.metadata.storageKey)
  if (!media || media.bytes !== version.byteSize || media.sha256 !== version.sha256 || media.bytes <= 0)
    return unavailable()
  if (
    node.metadata.derivedAssetVersionId !== undefined &&
    node.metadata.derivedAssetVersionId !== version.versionId
  )
    return unavailable()
  const type = normalizedContentType(version.contentType)
  if (normalizedContentType(media.mimeType) !== type || !type.startsWith(node.type + '/'))
    return unavailable()
  const actual = await platform.getVersion(callerOf(input), version.versionId)
  if (!sameVersion(actual, version)) return unavailable()
}

function sourceReference(source: CanvasNode) {
  const ref = source.metadata.assetReference
  if (!ref || typeof ref !== 'object' || Array.isArray(ref) || typeof ref.assetId !== 'string')
    return unavailable()
  return { ref, assetId: ref.assetId }
}

function assertFrameVersion(node: CanvasNode, link: { platformVersionId: string; sha256: string }) {
  if (node.metadata.derivedKind !== 'video-frame') return
  if (
    node.metadata.sourceAssetVersionId !== link.platformVersionId ||
    node.metadata.sourceSha256 !== link.sha256
  )
    return unavailable()
}

async function implicitFrameReference(input: CanvasDerivedAssetInput, source: CanvasNode, node: CanvasNode) {
  if (node.metadata.derivedKind !== 'video-frame') return unavailable()
  const {
    assetStore,
    canvasId,
    scope: { workspaceId, ownerNamespace },
  } = input
  const { link } = await resolveFrameSource({
    document: input.document,
    sourceNodeId: source.id,
    canvasId,
    assetStore,
    workspaceId,
    ownerNamespace,
  })
  assertFrameVersion(node, link)
  const ref = await assetStore.referenceFor(canvasId, link.assetId, workspaceId, ownerNamespace)
  if (
    ref?.state !== 'active' ||
    ref.versionLinkId !== link.id ||
    ref.platformVersionId !== link.platformVersionId
  )
    return unavailable()
  return {
    assetId: link.assetId,
    referenceId: ref.id,
    versionId: link.platformVersionId,
    versionLinkId: link.id,
  }
}

async function verifySource(input: CanvasDerivedAssetInput, source: CanvasNode, node: CanvasNode) {
  if (source.metadata.assetReference === undefined) return implicitFrameReference(input, source, node)
  return explicitSourceReference(input, source, node)
}

async function explicitSourceReference(input: CanvasDerivedAssetInput, source: CanvasNode, node: CanvasNode) {
  const { ref, assetId } = sourceReference(source)
  const { workspaceId, ownerNamespace } = input.scope
  const asset = await input.assetStore.assetById(assetId, workspaceId, ownerNamespace)
  if (!asset || asset.status !== 'active') return unavailable()
  const links = await input.assetStore.versionLinksForAsset(asset.id, workspaceId, ownerNamespace)
  const id = ref.versionId ?? ref.versionLinkId ?? asset.currentVersionLinkId
  const link = links.find((item) => item.platformVersionId === id || item.id === id)
  if (!link || link.assetId !== asset.id) return unavailable()
  if (ref.versionLinkId !== undefined && ref.versionLinkId !== link.id) return unavailable()
  assertFrameVersion(node, link)
  const references = await input.assetStore.referencesForAsset(asset.id, workspaceId, ownerNamespace)
  const active = references.some(
    (r) =>
      r.state === 'active' &&
      r.versionLinkId === link.id &&
      r.platformVersionId === link.platformVersionId &&
      (ref.referenceId === undefined ? r.projectId === input.canvasId : r.id === ref.referenceId),
  )
  if (!active) return unavailable()
  return ref
}

async function currentSource(input: CanvasDerivedAssetInput, node: CanvasNode) {
  const { canvasId, expectedVersion, store } = input
  const canvas = await store.open({ scope: canvasScope(input), projectId: canvasId })
  if (canvas.version !== expectedVersion) return conflict()
  const source = canvas.document.nodes.find((entry) => entry.id === node.metadata.sourceNodeId)
  if (!source || source.metadata.storageKey !== node.metadata.sourceStorageKey) return unavailable()
  assertAppend(input.document, canvas.document, source, node)
  return source
}

function assertAppend(
  document: CanvasDocument,
  previous: CanvasDocument,
  source: CanvasNode,
  node: CanvasNode,
) {
  const { nodes, edges, media, ...rest } = document
  const before = { ...rest, nodes: nodes.slice(0, -1), edges: edges.slice(0, -1), media: media.slice(0, -1) }
  if (
    !isDeepStrictEqual(before, previous) ||
    edges.at(-1)?.fromNodeId !== source.id ||
    edges.at(-1)?.toNodeId !== node.id ||
    media.at(-1)?.storageKey !== node.metadata.storageKey
  )
    return unavailable()
}

function registration(input: CanvasDerivedAssetInput, node: CanvasNode): ImportNewAssetInput {
  const { scope, canvasId, version } = input
  const prefix = node.metadata.derivedKind === 'video-frame' ? 'canvas-frame' : 'canvas-derived'
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: canvasId,
    assetId: 'ast_' + randomUUID(),
    linkId: 'alv_' + randomUUID(),
    name: node.title,
    category: node.type,
    purpose: 'output',
    platformVersionId: version.versionId,
    platformUploadId: null,
    sha256: version.sha256,
    byteSize: version.byteSize,
    contentType: normalizedContentType(version.contentType),
    fileName: version.fileName,
    references: [
      {
        pendingHold: true,
        referenceId: 'ref_' + randomUUID(),
        projectId: canvasId,
        holderId: prefix + ':' + canvasId + ':' + node.id,
      },
    ],
  }
}

async function rollback(input: CanvasDerivedAssetInput, asset: ImportNewAssetInput) {
  const { assetStore, platform } = input
  const ref = asset.references[0]!
  const release = {
    id: 'out_' + randomUUID(),
    platformVersionId: asset.platformVersionId,
    holderId: ref.holderId,
  }
  await assetStore.deleteImportedAssets({
    workspaceId: asset.workspaceId,
    ownerNamespace: asset.ownerNamespace,
    assetIds: [asset.assetId],
    linkIds: [asset.linkId],
    referenceIds: [ref.referenceId],
    release,
  })
  // The durable release remains pending if either request fails.
  try {
    await platform.releaseHold(callerOf(input), asset.platformVersionId, ref.holderId)
    await assetStore.markOutboxDone(release.id)
  } catch {
    return
  }
}

async function reserve(assetStore: AssetStore, asset: ImportNewAssetInput) {
  // Reserve the unique platform version and holder before acquiring a hold. A losing writer must not release another writer's hold.
  try {
    await assetStore.registerImportedAssets({ assets: [asset], reusedReferences: [] })
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'P2002') return conflict()
    throw error
  }
}

export async function saveCanvasDerivedAsset(input: CanvasDerivedAssetInput): Promise<CanvasProject> {
  const { document, assetStore, canvasId, expectedVersion } = input
  const node = document.nodes.at(-1)
  if (!node || node.id !== input.nodeId) return unavailable()
  await checkAccess(input)
  const source = await currentSource(input, node)
  await validateOutput(input, node)
  const asset = registration(input, node)
  const ref = asset.references[0]!
  await checkAccess(input)
  await reserve(assetStore, asset)
  try {
    await input.platform.acquireHold(callerOf(input), asset.platformVersionId, ref.holderId)
    const sourceAssetReference = await verifySource(input, source, node)
    await checkAccess(input)
    const active = await assetStore.activatePendingReference({
      workspaceId: asset.workspaceId,
      ownerNamespace: asset.ownerNamespace,
      projectId: canvasId,
      assetId: asset.assetId,
      referenceId: ref.referenceId,
    })
    if (
      !active ||
      active.platformVersionId !== asset.platformVersionId ||
      active.versionLinkId !== asset.linkId
    )
      return unavailable()
    const assetReference = {
      assetId: asset.assetId,
      versionLinkId: asset.linkId,
      referenceId: ref.referenceId,
      versionId: asset.platformVersionId,
    }
    const derived = { ...node, metadata: { ...node.metadata, sourceAssetReference, assetReference } }
    const nodes = [...document.nodes.slice(0, -1), derived]
    await checkAccess(input)
    return await input.store.saveDocument({
      scope: canvasScope(input),
      projectId: canvasId,
      expectedVersion,
      document: { ...document, nodes },
    })
  } catch (error) {
    await rollback(input, asset)
    throw error
  }
}
