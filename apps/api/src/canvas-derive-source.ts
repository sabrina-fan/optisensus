import { resolveCanvasMediaSource } from './canvas-frame-request.js'
import { accessFail, AccessError } from './access-policy.js'
import type { AssetStore } from './asset-store.js'
import type { VersionLinkRecord } from './asset-records.js'
import { normalizedContentType } from './asset-views.js'
import type { CanvasProject, CanvasScope } from './canvas/index.js'
import type { CanvasDeriveRequest } from './canvas-http-policy.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'

type SourceInput = {
  scope: CanvasScope & { userId: string }
  assetStore: AssetStore
  platform: PlatformAssetsClient
  body: CanvasDeriveRequest
  canvas: CanvasProject
}

function invalid(): never {
  return accessFail(
    'CANVAS_DERIVE_SOURCE_INVALID',
    '画布来源媒体不存在或不可用',
    422,
    'canvas_derive_source_invalid',
  )
}

async function verifyVersion({ platform, scope }: SourceInput, link: VersionLinkRecord) {
  const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
  const version = await platform.getVersion(caller, link.platformVersionId)
  if (
    version.status !== 'ready' ||
    !(Date.parse(version.retentionUntil) > Date.now()) ||
    version.versionId !== link.platformVersionId ||
    version.sha256 !== link.sha256 ||
    version.byteSize !== link.byteSize ||
    normalizedContentType(version.contentType) !== normalizedContentType(link.contentType)
  )
    return invalid()
  return link
}

export async function resolveDeriveSource(input: SourceInput): Promise<VersionLinkRecord> {
  const { scope, assetStore, canvas, body } = input
  try {
    const { link } = await resolveCanvasMediaSource(
      {
        document: canvas.document,
        sourceNodeId: body.sourceNodeId,
        canvasId: canvas.id,
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        assetStore,
      },
      body.operation === 'audio-trim' ? 'audio' : 'video',
    )
    return verifyVersion(input, link)
  } catch (error) {
    if (error instanceof AccessError && error.code === 'CANVAS_FRAME_SOURCE_INVALID') return invalid()
    throw error
  }
}
