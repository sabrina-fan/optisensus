import type { TaskStore } from '../task-store.js'
import type { AuthorizedWorkbenchScope } from '../workbench-access.service.js'
import type { PersonalAssetStore } from '../personal-assets/store.js'
import type { AssetStore } from '../asset-store.js'
import type { PlatformAssetsClient } from '../platform-assets.client.js'
import type { PersonalAssetScope } from '../personal-assets/types.js'
import { accessFail } from '../access-policy.js'
import type { CanvasProject, CanvasNode } from '../canvas/index.js'
import { librarySource } from '../canvas-archive-preview.js'
import { newVersionRecordId } from '../personal-assets/common.js'
import { archivePrefix } from './receipt.js'
export type Request = {
  scope: PersonalAssetScope
  canvasId: string
  nodeId: string
  open: () => Promise<CanvasProject>
  reauthorize: () => Promise<AuthorizedWorkbenchScope>
  tasks: () => Promise<TaskStore>
  personal: PersonalAssetStore
  assetStore: AssetStore
  platform: PlatformAssetsClient
}

function denied(): never {
  return accessFail('CANVAS_SOURCE_FORBIDDEN', '未找到本人可用的原始素材回执', 403, 'canvas_source_forbidden')
}

async function personalImport(request: Request, node: CanvasNode, sha256: string, importedAt: string) {
  const { entries } = await request.personal.snapshot(request.scope)
  const target = 'canvas:' + request.canvasId + ':node:' + node.id
  return entries.some(
    (entry) =>
      entry.kind === node.type &&
      entry.file?.sha256 === sha256 &&
      entry.references.some(
        (ref) =>
          ref.target === target &&
          ref.state === 'active' &&
          ref.updatedAt === importedAt &&
          ref.assetVersionId === entry.file?.assetVersionId,
      ),
  )
}

export async function mediaFile(request: Request, canvas: CanvasProject, node: CanvasNode) {
  const { scope, assetStore: assets, canvasId } = request
  const { workspaceId, ownerNamespace, userId } = scope
  if (node.metadata.dataUrl !== undefined) return denied()
  const source = await librarySource({ ...request, version: canvas.version, assets })
  const link = await assets.versionLinkByPlatformId(source.versionId, workspaceId, ownerNamespace)
  if (!link) return denied()
  const ref = await assets.referenceFor(canvasId, link.assetId, workspaceId, ownerNamespace)
  if (
    !ref ||
    ref.state !== 'active' ||
    ref.versionLinkId !== link.id ||
    ref.platformVersionId !== source.versionId
  )
    return denied()
  const archive = imported(ref, archivePrefix(userId, ownerNamespace), source.pngHolder)
  if (!archive && !(await ownsOutput(request, node, ref, source))) return denied()
  return {
    versionRecordId: newVersionRecordId(),
    assetVersionId: source.versionId,
    platformUploadId: link.platformUploadId,
    fileName: link.fileName,
    byteSize: source.bytes,
    contentType: source.contentType,
    sha256: source.sha256,
    width: null,
    height: null,
    durationMs: null,
  }
}

function imported(ref: { id: string; holderId: string }, prefix: string, pngHolder: string | undefined) {
  return ref.id.startsWith(prefix) && (ref.holderId === 'ref:' + ref.id || pngHolder === ref.holderId)
}
async function ownsOutput(
  request: Request,
  node: CanvasNode,
  ref: { holderId: string; createdAt: string },
  source: { versionId: string; sha256: string },
) {
  const { canvasId } = request
  const prefix = 'canvas-personal:' + canvasId + ':' + node.id + ':'
  if (ref.holderId === 'canvas-derived:' + canvasId + ':' + node.id) return derived(request, node.id, source)
  return (
    ref.holderId.startsWith(prefix) &&
    ref.holderId.length === prefix.length + 8 &&
    personalImport(request, node, source.sha256, ref.createdAt)
  )
}
async function derived(request: Request, nodeId: string, source: { versionId: string; sha256: string }) {
  if (!nodeId.startsWith('derived-tsk_')) return false
  const { workspaceId, ownerNamespace, userId } = request.scope
  const task = await (
    await request.tasks()
  ).findTask({ workspaceId, ownerNamespace, workbench: 'ic', projectId: request.canvasId }, nodeId.slice(8))
  if (
    !task ||
    task.status !== 'succeeded' ||
    task.createdByUserId !== userId ||
    task.operation !== 'canvas.derive'
  )
    return false
  return matchesOutput(task.outputJson, nodeId, source)
}
function matchesOutput(output: unknown, nodeId: string, source: { versionId: string; sha256: string }) {
  return (
    !!output &&
    typeof output === 'object' &&
    'versionId' in output &&
    output.versionId === source.versionId &&
    'nodeId' in output &&
    output.nodeId === nodeId &&
    'sha256' in output &&
    output.sha256 === source.sha256
  )
}
