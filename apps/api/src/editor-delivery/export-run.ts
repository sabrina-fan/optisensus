import { createHash, randomUUID } from 'node:crypto'
import { isIdentifier } from '../access-policy.js'
import type { VersionLinkRecord } from '../asset-records.js'
import type { AssetStore } from '../asset-store.js'
import type { EditorDeliveryPlatformService } from '../editor-delivery-platform.service.js'
import type { EditorDeliveryStore } from '../editor-delivery-store.js'
import { accessibleVersion, type AssetAccessScope } from './asset-access.js'
import { EDITOR_DELIVERY_FAILURES, EditorDeliveryError, type EditorDeliveryErrorCode } from './errors.js'
import { buildProjectPackage } from './package.js'
import { renderProjectVideo } from './render.js'
import type { DeliveryServiceScope } from './service-support.js'
import { buildSubtitleSrt } from './srt.js'
import type {
  EditorDeliveryScope,
  ExportItemKind,
  ExportItemRecord,
  ExportRecord,
  ExportResolution,
  VideoOutput,
  HandoffRecord,
  ProjectPackageMetadata,
} from './types.js'
import { editorAssetKey } from '../editor/timeline.js'
import type { EditorAssetRef, EditorRevisionRecord, EditorScope, EditorSnapshot } from '../editor/types.js'
import type { PlatformCaller } from '../platform-assets.client.js'

export type AssetLoadDeps = {
  assets: AssetStore
  platform: EditorDeliveryPlatformService
  caller: PlatformCaller
  scope: AssetAccessScope
}

export type ExportItemDeps = {
  renderBookMix: (record: ExportRecord) => Promise<Buffer>
  store: EditorDeliveryStore
  platform: EditorDeliveryPlatformService
  scope: EditorDeliveryScope
  caller: PlatformCaller
}

export type ItemRunContext = {
  record: ExportRecord
  item: ExportItemRecord
  assets: ReadonlyMap<string, Buffer>
  sourceTask?: ProjectPackageMetadata['sourceTask']
}

export type ItemRunResult = {
  item: ExportItemRecord
  error: EditorDeliveryError | null
}

type ItemKindSpec = readonly [ExportItemKind, string, string]

const ITEM_KINDS: readonly ItemKindSpec[] = [
  ['video', '.mp4', 'video/mp4'],
  ['subtitle', '.srt', 'application/x-subrip'],
  ['project', '.zip', 'application/zip'],
]

export function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function genericMessageOf(code: EditorDeliveryErrorCode): string {
  return EDITOR_DELIVERY_FAILURES[code].message
}

export function editorScopeOfDelivery(scope: DeliveryServiceScope): EditorScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    projectId: scope.projectId,
  }
}

function refsOf(snapshot: EditorSnapshot): EditorAssetRef[] {
  const refs = new Map<string, EditorAssetRef>()
  const add = (ref: EditorAssetRef): void => {
    refs.set(editorAssetKey(ref.assetId, ref.versionId), ref)
  }
  add(snapshot.source.asset)
  for (const replacement of snapshot.replacements) add(replacement.asset)
  return [...refs.values()]
}

function linkMatchesRef(link: VersionLinkRecord, ref: EditorAssetRef): boolean {
  return (
    link.platformVersionId === ref.versionId && link.sha256 === ref.sha256 && link.byteSize === ref.byteSize
  )
}

export async function loadSnapshotAssets(
  deps: AssetLoadDeps,
  snapshot: EditorSnapshot,
): Promise<Map<string, Buffer>> {
  const result = new Map<string, Buffer>()
  for (const ref of refsOf(snapshot)) {
    const accessible = await accessibleVersion(deps.assets, deps.scope, {
      assetId: ref.assetId,
      versionId: ref.versionId,
    })
    if (!accessible || !linkMatchesRef(accessible.link, ref)) {
      throw new EditorDeliveryError('EXPORT_ASSET_MISSING')
    }
    const bytes = await deps.platform.downloadBytes(deps.caller, ref.versionId, 'EXPORT_ASSET_MISSING')
    if (bytes.length !== ref.byteSize || sha256Of(bytes) !== ref.sha256) {
      throw new EditorDeliveryError('EXPORT_ASSET_MISSING')
    }
    result.set(editorAssetKey(ref.assetId, ref.versionId), bytes)
  }
  return result
}

function safeStem(projectId: string): string {
  const cleaned = projectId
    .replace(/[^A-Za-z0-9_-]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .slice(0, 48)
  return cleaned.length > 0 ? cleaned : 'project'
}

function pendingItemOf(input: {
  id: string
  exportId: string
  scope: DeliveryServiceScope
  kind: ExportItemKind
  fileName: string
  contentType: string
  now: string
}): ExportItemRecord {
  return {
    id: input.id,
    exportId: input.exportId,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    workbench: 'cy',
    projectId: input.scope.projectId,
    kind: input.kind,
    status: 'pending',
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: null,
    sha256: null,
    platformVersionId: null,
    errorCode: null,
    errorMessage: null,
    attemptCount: 0,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

function newItemRecords(
  scope: DeliveryServiceScope,
  exportId: string,
  revision: number,
  now: string,
  output?: VideoOutput,
): ExportItemRecord[] {
  const stem = `project-${safeStem(scope.projectId)}-r${revision}`
  return ITEM_KINDS.map(([kind, extension, contentType]) =>
    pendingItemOf({
      id: `exi_${randomUUID()}`,
      exportId,
      scope,
      kind,
      fileName: `${stem}${output ? '-' + output.resolution : ''}${extension}`,
      contentType,
      now,
    }),
  )
}

function videoOutput(source: EditorSnapshot['source'], resolution: ExportResolution): VideoOutput {
  const short = resolution === '1080p' ? 1080 : 720
  const long = (short * 16) / 9
  return {
    resolution,
    width: source.width > source.height ? long : short,
    height: source.height > source.width ? long : short,
  }
}

export function newExportRecord(
  scope: DeliveryServiceScope,
  revision: EditorRevisionRecord,
  now: string,
  resolution?: ExportResolution,
  requestId?: string,
): ExportRecord {
  const output = resolution && videoOutput(revision.snapshot.source, resolution)
  const key = [
    scope.workspaceId,
    scope.ownerNamespace,
    scope.workbench,
    scope.projectId,
    scope.userId,
    revision.revision,
    resolution ?? 'source',
    requestId,
  ]
  const exportId = requestId ? 'exp_' + sha256Of(Buffer.from(JSON.stringify(key))) : `exp_${randomUUID()}`
  return {
    id: exportId,
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: 'cy',
    projectId: scope.projectId,
    revision: revision.revision,
    snapshot: revision.snapshot,
    summary: revision.summary,
    createdByUserId: scope.userId,
    createdAt: now,
    ...(output ? { output } : {}),
    items: newItemRecords(scope, exportId, revision.revision, now, output),
  }
}

export function sourceTaskOf(handoff: HandoffRecord | null): ProjectPackageMetadata['sourceTask'] {
  if (!handoff) return undefined
  return {
    kind: handoff.sourceKind,
    id: handoff.sourceId,
    version: handoff.sourceVersion,
    title: handoff.sourceTitle,
    ...(handoff.metadata.book === undefined ? {} : { book: handoff.metadata.book }),
  }
}

function buildFailureCodeOf(kind: ExportItemKind): EditorDeliveryErrorCode {
  if (kind === 'video') return 'EXPORT_RENDER_FAILED'
  if (kind === 'project') return 'EXPORT_PACKAGE_FAILED'
  return 'EXPORT_UPLOAD_FAILED'
}

async function buildItemBytes(
  kind: ExportItemKind,
  record: ExportRecord,
  assets: ReadonlyMap<string, Buffer>,
  sourceTask: ProjectPackageMetadata['sourceTask'],
  renderBookMix: ExportItemDeps['renderBookMix'],
): Promise<Buffer> {
  if (kind === 'subtitle') return buildSubtitleSrt(record.snapshot)
  try {
    if (kind === 'video') {
      const mix = record.snapshot.bookSound === undefined ? undefined : await renderBookMix(record)
      return await renderProjectVideo({ snapshot: record.snapshot, assets, mix, output: record.output })
    }
    return buildProjectPackage({
      snapshot: record.snapshot,
      metadata: {
        exportId: record.id,
        revision: record.revision,
        exportedAt: record.createdAt,
        ...(sourceTask === undefined ? {} : { sourceTask }),
      },
      assets,
    })
  } catch (error) {
    if (error instanceof EditorDeliveryError) throw error
    throw new EditorDeliveryError(buildFailureCodeOf(kind))
  }
}

async function recordItemFailure(
  deps: ExportItemDeps,
  item: ExportItemRecord,
  failure: EditorDeliveryError,
): Promise<ItemRunResult> {
  const updated = await deps.store.updateExportItem(deps.scope, item.exportId, item.id, {
    expected: item,
    status: 'failed',
    errorCode: failure.code,
    errorMessage: genericMessageOf(failure.code),
    markAttempt: true,
  })
  return { item: updated ?? item, error: failure }
}

export async function runExportItem(deps: ExportItemDeps, ctx: ItemRunContext): Promise<ItemRunResult> {
  let bytes: Buffer
  try {
    bytes = await buildItemBytes(ctx.item.kind, ctx.record, ctx.assets, ctx.sourceTask, deps.renderBookMix)
  } catch (error) {
    const failure =
      error instanceof EditorDeliveryError
        ? error
        : new EditorDeliveryError(buildFailureCodeOf(ctx.item.kind))
    return recordItemFailure(deps, ctx.item, failure)
  }
  try {
    const uploaded = await deps.platform.uploadResult({
      caller: deps.caller,
      bytes,
      contentType: ctx.item.contentType,
      fileName: ctx.item.fileName,
      holderId: `exportitem:${ctx.item.id}`,
    })
    const updated = await deps.store.updateExportItem(deps.scope, ctx.record.id, ctx.item.id, {
      expected: ctx.item,
      status: 'ready',
      byteSize: uploaded.byteSize,
      sha256: uploaded.sha256,
      platformVersionId: uploaded.versionId,
      errorCode: null,
      errorMessage: null,
      markAttempt: true,
    })
    if (!updated) throw new EditorDeliveryError('EXPORT_ITEM_NOT_FOUND')
    return { item: updated, error: null }
  } catch (error) {
    const failure =
      error instanceof EditorDeliveryError ? error : new EditorDeliveryError('EXPORT_UPLOAD_FAILED')
    return recordItemFailure(deps, ctx.item, failure)
  }
}

export function exportIdParam(raw: string): string {
  if (!isIdentifier(raw)) throw new EditorDeliveryError('EXPORT_NOT_FOUND')
  return raw
}

export function itemIdParam(raw: string): string {
  if (!isIdentifier(raw)) throw new EditorDeliveryError('EXPORT_ITEM_NOT_FOUND')
  return raw
}

export function downloadHeadersOf(item: ExportItemRecord): Record<string, string> {
  const safeName = item.fileName.replace(/[^A-Za-z0-9._-]+/gu, '_') || `${item.kind}.bin`
  return {
    'Content-Disposition': `attachment; filename="${safeName}"`,
    'Content-Length': String(item.byteSize ?? 0),
    'X-Content-SHA256': item.sha256 ?? '',
    'X-Content-Type-Options': 'nosniff',
    'X-Export-Item-Kind': item.kind,
  }
}
