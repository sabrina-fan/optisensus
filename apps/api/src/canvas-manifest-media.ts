import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { accessFail } from './access-policy.ts'
import type { AssetStore } from './asset-store.ts'
import { referenceHolderId } from './asset-records.ts'
import type { ImportReusedReferenceInput } from './asset-store-import.ts'
import { normalizedContentType } from './asset-views.ts'
import { bindSource } from './canvas-clipboard-assets.ts'
import type { ClipboardSnapshotMedia } from './canvas-clipboard-snapshot.ts'
import type { CanvasHttpScope } from './canvas-http-scope.ts'
import type {
  CanvasDocument,
  CanvasJsonObject,
  CanvasMediaSummary,
  ImportedCanvasProject,
} from './canvas/index.ts'
import { collectNodeRefs } from './canvas/resource-references.ts'
import type { CanvasStore } from './canvas-store.ts'
import type { PlatformAssetsClient } from './platform-assets.client.ts'

export type ManifestContext = {
  scope: CanvasHttpScope
  store: CanvasStore
  assets: AssetStore
  platform: PlatformAssetsClient
  sourceVersion?: number
  projectId: string
  project: ImportedCanvasProject
}

export function rejectManifest(message: string): never {
  return accessFail('INVALID_CANVAS_PACKAGE', message, 400, 'invalid_canvas_manifest')
}

function binding(metadata: CanvasJsonObject, field: string) {
  const ref = metadata[field]
  if (!ref || typeof ref !== 'object' || Array.isArray(ref)) return rejectManifest('素材引用格式错误')
  return ref
}

function referenceKey(m: CanvasJsonObject, field: string) {
  const origin = m.sourceStorageKey ?? m.originalStorageKey
  return field === 'sourceAssetReference' || (origin && !m.sourceAssetReference) ? origin : m.storageKey
}

function typeMatches(declared: unknown, actual: string) {
  return (
    declared === undefined ||
    (typeof declared === 'string' && normalizedContentType(declared) === normalizedContentType(actual))
  )
}

function verifyNodes(document: CanvasDocument) {
  const files = new Map(document.media.map((f) => [f.storageKey, f]))
  const issues = []
  for (const { metadata: m, title } of document.nodes) {
    if (typeof m.storageKey !== 'string') continue
    const file = files.get(m.storageKey)
    if (!file) issues.push(title + ' 缺少媒体')
    else if (
      (m.sha256 !== undefined && m.sha256 !== file.sha256) ||
      (m.bytes !== undefined && m.bytes !== file.bytes) ||
      !typeMatches(m.mimeType, file.mimeType)
    )
      issues.push(file.path + ' 节点信息与媒体摘要不符')
  }
  if (issues.length) rejectManifest(issues.join('，'))
}

function references(document: CanvasDocument) {
  const byKey = new Map<string, CanvasJsonObject[]>()
  for (const file of document.media) byKey.set(file.storageKey, [])
  for (const node of document.nodes) {
    const m = node.metadata
    for (const key of collectNodeRefs(node).mediaKeys) {
      if (!byKey.has(key)) rejectManifest(node.title + '：清单缺少媒体')
    }
    for (const field of ['assetReference', 'sourceAssetReference']) {
      if (m[field] === undefined) continue
      const key = referenceKey(m, field)
      const refs = typeof key === 'string' ? byKey.get(key) : undefined
      if (!refs) rejectManifest(node.title + '：素材引用缺少媒体')
      refs.push(binding(m, field))
    }
  }
  return byKey
}

function candidate(file: CanvasMediaSummary, refs: CanvasJsonObject[]) {
  const entry: ClipboardSnapshotMedia = { key: file.storageKey, ...file }
  for (const ref of refs) {
    for (const field of ['assetId', 'versionId', 'versionLinkId', 'referenceId'] as const) {
      const id = ref[field]
      if (id === undefined) continue
      if (typeof id !== 'string' || !id || (entry[field] && entry[field] !== id))
        rejectManifest(file.path + '：素材版本冲突')
      entry[field] = id
    }
  }
  return entry
}

async function resolve(ctx: ManifestContext, file: CanvasMediaSummary, refs: CanvasJsonObject[]) {
  const { scope, assets, project } = ctx
  const { workspaceId, ownerNamespace } = scope
  const entry = candidate(file, refs)
  await bindSource(entry, assets, scope, project.sourceId)
  const { assetId, versionId } = entry
  if (!assetId || !versionId) return rejectManifest(file.path + '：缺少授权或版本不唯一')
  const asset = await assets.assetById(assetId, workspaceId, ownerNamespace)
  const link = await assets.versionLinkByPlatformId(versionId, workspaceId, ownerNamespace)
  if (!link || asset?.status !== 'active' || link.assetId !== assetId)
    return rejectManifest(file.path + '：素材不可用')
  await verifyVersion(ctx, file, versionId)
  return { assetId, platformVersionId: versionId, versionLinkId: link.id }
}

async function verifyVersion(ctx: ManifestContext, file: CanvasMediaSummary, versionId: string) {
  const {
    platform,
    scope: { userId, ownerNamespace },
  } = ctx
  const version = await platform.getVersion({ ownerNamespace, actorId: userId }, versionId)
  if (
    version.status !== 'ready' ||
    version.versionId !== versionId ||
    version.sha256 !== file.sha256 ||
    version.byteSize !== file.bytes ||
    normalizedContentType(version.contentType) !== normalizedContentType(file.mimeType) ||
    !(Date.parse(version.retentionUntil) > Date.now())
  )
    return rejectManifest(file.path + '：平台媒体已失效或摘要不符')
}

function nextReference(
  previous: ImportReusedReferenceInput | undefined,
  versionLinkId: string,
  path: string,
) {
  if (previous && previous.versionLinkId !== versionLinkId) rejectManifest(path + '：同一素材版本冲突')
  return previous?.referenceId ?? 'ref_' + randomUUID()
}

export async function manifestMedia(ctx: ManifestContext) {
  const { project, scope, store, projectId } = ctx
  const { workspaceId, ownerNamespace } = scope
  verifyNodes(project.document)
  const refs = references(project.document)
  const targets = new Map<string, ImportReusedReferenceInput>()
  if (!refs.size) return targets
  const source = await store.open({
    scope: { workspaceId, ownerNamespace, workbench: scope.workbench },
    projectId: project.sourceId,
  })
  ctx.sourceVersion = source.version
  const files = new Map(source.document.media.map((f) => [f.storageKey, f]))
  const originals = references(source.document)
  for (const file of project.document.media) {
    const group = refs.get(file.storageKey)!
    if (!file.sha256 || !isDeepStrictEqual(file, files.get(file.storageKey)))
      rejectManifest(file.path + '：源媒体缺失或摘要不符')
    if (!isDeepStrictEqual(group, originals.get(file.storageKey)))
      rejectManifest(file.path + '：源素材引用不匹配')
    const resolved = await resolve(ctx, file, group)
    const previous = targets.get(resolved.assetId)
    const referenceId = nextReference(previous, resolved.versionLinkId, file.path)
    targets.set(resolved.assetId, {
      ...resolved,
      workspaceId,
      ownerNamespace,
      projectId,
      referenceId,
      holderId: referenceHolderId(referenceId),
    })
    for (const ref of group) ref.referenceId = referenceId
  }
  return targets
}
