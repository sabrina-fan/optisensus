import { accessFail, type AccessResult } from './access-policy.ts'
import type { AssetStore } from './asset-store.ts'
import type { ReferenceRecord, VersionLinkRecord } from './asset-records.ts'
import { normalizedContentType } from './asset-views.ts'
import { CanvasError, type CanvasMediaSummary, type CanvasNode, type CanvasProject } from './canvas/index.ts'
import { MAX_CANVAS_ARCHIVE_BYTES } from './canvas-archive-zip.ts'
import { readPreview, safeFormat, type PreviewSource } from './canvas-preview-source.ts'
import type { PlatformVersion, PlatformAssetsClient } from './platform-assets.client.ts'
import type { AuthorizedWorkbenchScope } from './workbench-access.service.ts'

type Preview = {
  open: () => Promise<CanvasProject>
  reauthorize: () => Promise<AuthorizedWorkbenchScope>
  version: number
  nodeId: string
  range: string | undefined
  scope: Pick<AuthorizedWorkbenchScope, 'workspaceId' | 'userId' | 'ownerNamespace'>
  assets: Pick<AssetStore, 'versionLinksBySha256' | 'referenceFor' | 'assetById'>
  platform: Pick<PlatformAssetsClient, 'getVersion' | 'issueReadGrant'>
  baseUrl: string
}

function unavailable(): never {
  return accessFail('CANVAS_MEDIA_UNAVAILABLE', '画布媒体不可用', 404, 'canvas_media_unavailable')
}

function matchesOptional(value: unknown, expected: string | number) {
  return value === undefined || value === expected
}

function matchesReference(node: CanvasNode, ref: ReferenceRecord, link: VersionLinkRecord) {
  const explicit = node.metadata.assetReference
  if (explicit === undefined) return true
  if (!explicit || typeof explicit !== 'object' || Array.isArray(explicit)) return false
  return (
    explicit.assetId === link.assetId &&
    matchesOptional(explicit.referenceId, ref.id) &&
    matchesOptional(explicit.versionId, link.platformVersionId) &&
    matchesOptional(explicit.versionLinkId, link.id)
  )
}

type AuthorizedSource = PreviewSource & { pngHolder: string | undefined }

function pngHolder(node: CanvasNode, link: VersionLinkRecord, ref: ReferenceRecord) {
  const explicit = node.metadata.assetReference
  if (!explicit || typeof explicit !== 'object' || Array.isArray(explicit)) return
  if (
    explicit.referenceId === ref.id &&
    explicit.versionLinkId === link.id &&
    explicit.versionId === link.platformVersionId &&
    node.metadata.storageKey === 'image:' + link.assetId &&
    /^canvas-png:[a-f0-9]{64}$/u.test(ref.holderId)
  )
    return ref.holderId
  return undefined
}

function validReference(canvasId: string, node: CanvasNode, link: VersionLinkRecord, ref: ReferenceRecord) {
  return (
    ref.state === 'active' &&
    ref.projectId === canvasId &&
    ref.assetId === link.assetId &&
    ref.versionLinkId === link.id &&
    ref.platformVersionId === link.platformVersionId &&
    matchesReference(node, ref, link)
  )
}

async function authorizedLink(
  request: Preview,
  canvas: CanvasProject,
  node: CanvasNode,
  link: VersionLinkRecord,
) {
  const { assets, scope } = request
  const { workspaceId, ownerNamespace } = scope
  const ref = await assets.referenceFor(canvas.id, link.assetId, workspaceId, ownerNamespace)
  if (!ref || !validReference(canvas.id, node, link, ref)) return
  const asset = await assets.assetById(link.assetId, workspaceId, ownerNamespace)
  if (asset?.status !== 'active') return
  return {
    pngHolder:
      asset.projectId === canvas.id && asset.currentVersionLinkId === link.id
        ? pngHolder(node, link, ref)
        : undefined,
  }
}

function checkModelSource(node: CanvasNode, media: CanvasMediaSummary) {
  if (
    node.type === 'model' &&
    (!node.metadata.assetReference ||
      media.bytes > 524288 ||
      !media.storageKey.startsWith('canvas-personal:'))
  )
    return unavailable()
}
function checkedType(node: CanvasNode, media: CanvasMediaSummary) {
  const type = normalizedContentType(media.mimeType)
  const kind = node.type === 'panorama' ? 'image' : node.type
  checkModelSource(node, media)
  if (!safeFormat(type) || !type.startsWith(kind + '/')) return unavailable()
  if (
    !matchesOptional(node.metadata.bytes, media.bytes) ||
    !matchesOptional(node.metadata.sha256, media.sha256 ?? '')
  )
    return unavailable()
  const declared = node.metadata.mimeType
  if (declared !== undefined && (typeof declared !== 'string' || normalizedContentType(declared) !== type))
    return unavailable()
  return type
}

function selection(canvas: CanvasProject, nodeId: string) {
  const node = canvas.document.nodes.find((n) => n.id === nodeId)
  if (!node || typeof node.metadata.storageKey !== 'string') return unavailable()
  const media = canvas.document.media.find((m) => m.storageKey === node.metadata.storageKey)
  if (!media?.sha256 || media.bytes < 12 || media.bytes > MAX_CANVAS_ARCHIVE_BYTES) return unavailable()
  return { node, media, sha256: media.sha256, contentType: checkedType(node, media) }
}

async function sourceOf(request: Preview): Promise<AuthorizedSource> {
  const { scope, assets } = request
  const canvas = await request.open()
  if (canvas.version !== request.version)
    throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
  const { node, media, sha256, contentType } = selection(canvas, request.nodeId)
  const links = await assets.versionLinksBySha256(sha256, scope.workspaceId, scope.ownerNamespace)
  for (const link of links) {
    if (
      link.sha256 !== media.sha256 ||
      link.byteSize !== media.bytes ||
      normalizedContentType(link.contentType) !== contentType
    )
      continue
    const access = await authorizedLink(request, canvas, node, link)
    if (access)
      return { ...access, versionId: link.platformVersionId, sha256, contentType, bytes: media.bytes }
  }
  return unavailable()
}

function byteRange(range: string, size: number) {
  const match = /^bytes=(\d{0,16})-(\d{0,16})$/iu.exec(range)
  if (!match || (!match[1] && !match[2])) return
  const start = match[1] ? Number(match[1]) : size - Number(match[2])
  const end = match[1] && match[2] ? Number(match[2]) : size - 1
  if (start < 0 || end >= size || start > end) return
  return { start, end }
}

// MP-002 的 retentionUntil 是无持有临时对象的清理门槛。画布 PNG 仍须持有有效引用、
// 版本 ready 并取得当次未过期的 preview grant，读取后复核相同持有者。
function previewDeadline(source: AuthorizedSource, version: PlatformVersion) {
  const until = Date.parse(version.retentionUntil)
  if (!Number.isFinite(until)) return unavailable()
  if (source.pngHolder && version.retentionClass === 'temp' && source.contentType === 'image/png')
    return undefined
  if (until <= Date.now()) return unavailable()
  return until
}

async function verifyVersion(request: Preview, source: AuthorizedSource) {
  const { platform, scope } = request
  const caller = { actorId: scope.userId, ownerNamespace: scope.ownerNamespace }
  const version = await platform.getVersion(caller, source.versionId)
  if (
    version.status !== 'ready' ||
    version.versionId !== source.versionId ||
    version.sha256 !== source.sha256 ||
    version.byteSize !== source.bytes ||
    normalizedContentType(version.contentType) !== source.contentType
  )
    return unavailable()
  return { caller, until: previewDeadline(source, version) }
}

async function verifyAccess(request: Preview, source: AuthorizedSource) {
  const scope = await request.reauthorize()
  if (
    scope.userId !== request.scope.userId ||
    scope.workspaceId !== request.scope.workspaceId ||
    scope.ownerNamespace !== request.scope.ownerNamespace ||
    scope.workbench !== 'ic'
  )
    return unavailable()
  const current = await sourceOf(request)
  if (current.versionId !== source.versionId || current.pngHolder !== source.pngHolder) return unavailable()
}

export async function librarySource(input: Omit<Preview, 'baseUrl' | 'range'>) {
  const request = { ...input, baseUrl: '', range: undefined }
  const source = await sourceOf(request)
  await verifyVersion(request, source)
  await verifyAccess(request, source)
  return source
}

export async function previewCanvasMedia(request: Preview): Promise<AccessResult> {
  const source = await sourceOf(request)
  const { platform, baseUrl } = request
  const { caller, until } = await verifyVersion(request, source)
  const range = request.range === undefined ? undefined : byteRange(request.range, source.bytes)
  const headers = {
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  }
  if (request.range !== undefined && !range)
    return {
      status: 416,
      body: { code: 'UNSATISFIABLE_RANGE' },
      headers: { ...headers, 'Content-Range': 'bytes */' + source.bytes },
    }
  const grant = await platform.issueReadGrant(caller, source.versionId, 'preview')
  const body = await readPreview({ source, grant, baseUrl, range })
  await verifyAccess(request, source)
  if (Date.now() >= Date.parse(grant.expiresAt) || (until !== undefined && Date.now() >= until))
    return unavailable()
  return {
    status: range ? 206 : 200,
    contentType: source.contentType,
    body,
    headers: {
      ...headers,
      'Content-Length': String(body.length),
      ...(range ? { 'Content-Range': `bytes ${range.start}-${range.end}/${source.bytes}` } : {}),
    },
  }
}
