import { randomUUID } from 'node:crypto'
import { accessFail } from './access-policy.js'
import type { AssetContext, AssetKernel } from './asset-kernel.js'
import type { SourceCanvas } from './asset-policy.js'
import type { AssetRecord, ReferenceRecord, VersionLinkRecord } from './asset-records.js'
import type { AssetRoute } from './asset-views.js'
import { previewCanvasMedia } from './canvas-archive-preview.js'
import type { CanvasDatabaseService } from './canvas-database.service.js'
import { CanvasError, type CanvasNode, type CanvasProject } from './canvas/index.js'
import { resolveApiConfig } from './platform-readiness.js'

type Selection = { link: VersionLinkRecord; source?: SourceCanvas | undefined; action: string }
type Origin = { canvasId: string; ref: ReferenceRecord; link: VersionLinkRecord }

function denied(): never {
  return accessFail(
    'ASSET_REFERENCE_FORBIDDEN',
    '画布原件不存在或无权访问，请重新打开画布',
    403,
    'canvas_source_forbidden',
  )
}

function conflict(): never {
  return accessFail(
    'CANVAS_VERSION_CONFLICT',
    '画布项目版本已变化，请重新打开画布',
    412,
    'canvas_source_changed',
  )
}

function matchesHolder(origin: Origin, node: CanvasNode) {
  const { ref, link, canvasId } = origin
  if (ref.holderId.startsWith('canvas-png:'))
    return (
      /^canvas-png:[a-f0-9]{64}$/u.test(ref.holderId) &&
      node.type === 'image' &&
      node.metadata.storageKey === 'image:' + link.assetId &&
      link.contentType === 'image/png' &&
      link.fileName === link.assetId + '.png'
    )
  const key = canvasId + ':' + node.id
  return (
    ref.holderId === 'canvas-frame:' + key ||
    ref.holderId === 'canvas-derived:' + key ||
    (ref.holderId.startsWith('canvas-personal:' + key + ':') &&
      ref.holderId.length === key.length + 'canvas-personal::'.length + 8) ||
    ref.holderId === 'ref:' + ref.id
  )
}

function matchesNode(origin: Origin, node: CanvasNode) {
  const value = node.metadata.assetReference
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return (
    value.assetId === origin.link.assetId &&
    value.versionId === origin.link.platformVersionId &&
    value.versionLinkId === origin.link.id &&
    value.referenceId === origin.ref.id &&
    node.metadata.dataUrl === undefined &&
    matchesHolder(origin, node)
  )
}

async function original(context: AssetContext, asset: AssetRecord, link: VersionLinkRecord) {
  const { workspace, entitlement, assetStore } = context
  const canvasId = asset.projectId
  if (!canvasId || asset.status !== 'active' || asset.currentVersionLinkId !== link.id) return denied()
  const ref = await assetStore.referenceFor(canvasId, asset.id, workspace.id, entitlement.ownerNamespace)
  if (
    !ref ||
    ref.state !== 'active' ||
    ref.versionLinkId !== link.id ||
    ref.platformVersionId !== link.platformVersionId ||
    ref.projectId !== canvasId ||
    ref.assetId !== link.assetId
  )
    return denied()
  return { canvasId, ref, link }
}

async function openOriginal(canvases: CanvasDatabaseService, origin: Origin, version?: number) {
  const { workspaceId, ownerNamespace } = origin.link
  const store = await canvases.store()
  try {
    const canvas = await store.open({
      scope: { workspaceId, ownerNamespace, workbench: 'ic' },
      projectId: origin.canvasId,
    })
    if (version !== undefined && canvas.version !== version) return conflict()
    return canvas
  } catch (error) {
    if (error instanceof CanvasError) return denied()
    throw error
  }
}

function selectedNode(canvas: CanvasProject, origin: Origin, source?: SourceCanvas) {
  const matches = canvas.document.nodes.filter((node) => matchesNode(origin, node))
  const node = source ? matches.find((n) => n.id === source.nodeId) : matches[0]
  if (!node || (origin.ref.holderId.startsWith('canvas-png:') && matches.length !== 1)) return denied()
  return node.id
}

async function needsCanvas(context: AssetContext, asset: AssetRecord, source?: SourceCanvas) {
  if (source) {
    if (asset.projectId !== source.canvasId) return denied()
    return true
  }
  const { workspaceId, ownerNamespace, projectId } = asset
  // 来源以资产初次登记的项目为准。后续项目的有效引用不能替代原画布。
  if (!projectId) {
    const refs = await context.assetStore.referencesForAsset(asset.id, workspaceId, ownerNamespace)
    if (refs.some((ref) => ref.holderId.startsWith('canvas-'))) return denied()
    return false
  }
  return !(await context.accessStore.projectFor(workspaceId, 'ic', ownerNamespace, projectId))
}

function projectCheck(kernel: AssetKernel, route: AssetRoute, context: AssetContext, action: string) {
  const scope = {
    userId: context.userId,
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
  }
  const reauthorize = async () => {
    const current = await kernel.requireProject(route, action)
    kernel.requireWrite(current, action)
    if (
      current.userId !== scope.userId ||
      current.entitlement.ownerNamespace !== scope.ownerNamespace ||
      current.entitlement.id !== context.entitlement.id
    )
      return denied()
    return {
      ...scope,
      workbench: current.entitlement.workbench,
      role: current.membership.role,
      canWrite: true,
    }
  }
  return { scope, reauthorize }
}

// 同一项目引用的并发替换共用持有者，失败方不能释放已提交版本。
export async function releaseUncommitted(
  kernel: AssetKernel,
  context: AssetContext,
  platformVersionId: string,
  holderId: string,
) {
  const key = {
    workspaceId: context.workspace.id,
    ownerNamespace: context.entitlement.ownerNamespace,
    platformVersionId,
    holderId,
  }
  if (await context.assetStore.holderIsActive({ ...key, workbench: 'ic' })) return
  try {
    await context.platform.releaseHold(kernel.caller(context), platformVersionId, holderId)
  } catch {
    await context.assetStore.enqueueReleaseOutbox({ ...key, id: 'obx_' + randomUUID() })
  }
}

export async function authorizeCanvasSource(
  kernel: AssetKernel,
  canvases: CanvasDatabaseService | undefined,
  route: AssetRoute,
  context: AssetContext,
  { link, source, action }: Selection,
) {
  if (context.entitlement.workbench !== 'ic') {
    if (source) return denied()
    return
  }
  // 普通素材软删除后仍需走原补登流程，由中台判定是否需要重选。
  const asset = await kernel.loadAsset(context, link.assetId, action, true)
  if (!(await needsCanvas(context, asset, source))) return
  if (!canvases) return denied()
  const origin = await original(context, asset, link)
  const canvas = await openOriginal(canvases, origin, source?.version)
  const nodeId = selectedNode(canvas, origin, source)
  const { scope, reauthorize } = projectCheck(kernel, route, context, action)
  const open = async () => {
    const fresh = await kernel.loadAsset(context, link.assetId, action)
    const latest = await original(context, fresh, link)
    if (latest.ref.id !== origin.ref.id || latest.ref.holderId !== origin.ref.holderId) return denied()
    return openOriginal(canvases, origin, canvas.version)
  }
  // 小文件整读校验摘要。大图沿用画布原件校验，核对中台版本、大小、摘要和文件签名。
  const range = link.byteSize > 512 * 1024 ? 'bytes=0-11' : undefined
  const preview = await previewCanvasMedia({
    open,
    reauthorize,
    scope,
    nodeId,
    version: canvas.version,
    range,
    assets: context.assetStore,
    platform: context.platform,
    baseUrl: resolveApiConfig(process.env).platform.baseUrl,
  })
  if (preview.status !== (range ? 206 : 200)) return denied()
  return async () => {
    await reauthorize()
    await open()
  }
}
