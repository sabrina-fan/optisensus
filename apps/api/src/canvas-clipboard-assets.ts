import type { ReferenceRecord, VersionLinkRecord } from './asset-records.ts'
import { randomUUID } from 'node:crypto'
import { AccessError } from './access-policy.ts'
import { CanvasError } from './canvas/index.ts'
import { normalizedContentType } from './asset-views.ts'
import {
  reservationFor,
  reserveCanvasHold,
  acquireReservedHold,
  type CanvasReservation,
} from './canvas-hold-reservations.js'
import type { AssetStore } from './asset-store.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'
import type { AuthorizedWorkbenchScope } from './workbench-access.service.ts'
import type {
  ClipboardSnapshot,
  ClipboardSnapshotMedia,
  ResolvedClipboardMedia,
} from './canvas-clipboard-snapshot.ts'
import { clipboardStorageKey } from './canvas-clipboard-paste.ts'
type ClipboardAssets = AssetStore

type ClipboardPlatform = Pick<PlatformAssetsClient, 'getVersion' | 'acquireHold' | 'releaseHold'>

type ClipboardScope = AuthorizedWorkbenchScope & { workbench: 'ic' }

type Decision =
  | { pending: true; versionId?: string }
  | {
      pending: false
      assetId: string
      versionId: string
      versionLinkId: string
      sha256: string
      bytes: number
      contentType: string
      targetReferenceId: string
      holderId?: string
      decision: 'reuse' | 'new'
      sourceReferenceId: string
    }

async function candidateLinks(entry: ClipboardSnapshotMedia, assets: ClipboardAssets, scope: ClipboardScope) {
  const { workspaceId, ownerNamespace } = scope
  if (entry.versionId) {
    const link = await assets.versionLinkByPlatformId(entry.versionId, workspaceId, ownerNamespace)
    return link ? [link] : []
  }
  if (!entry.sha256 || entry.unavailable) return []
  return assets.versionLinksBySha256(entry.sha256, workspaceId, ownerNamespace)
}
function matchesLink(entry: ClipboardSnapshotMedia, link: VersionLinkRecord) {
  if (entry.assetId && entry.assetId !== link.assetId) return false
  if (entry.versionLinkId && entry.versionLinkId !== link.id) return false
  return summaryMatches(entry, {
    mimeType: normalizedContentType(link.contentType),
    bytes: link.byteSize,
    sha256: link.sha256,
  })
}
function activeReference(
  ref: ReferenceRecord | null,
  linkId: string,
  versionId: string,
): ref is ReferenceRecord {
  return ref?.state === 'active' && ref.versionLinkId === linkId && ref.platformVersionId === versionId
}
export async function bindSource(
  entry: ClipboardSnapshotMedia,
  assets: ClipboardAssets,
  scope: ClipboardScope,
  canvasId: string,
) {
  const { workspaceId, ownerNamespace } = scope
  const links = await candidateLinks(entry, assets, scope)
  const matches = []
  for (const link of links) {
    if (!matchesLink(entry, link)) continue
    const ref = await assets.referenceFor(canvasId, link.assetId, workspaceId, ownerNamespace)
    if (entry.unavailable || (entry.referenceId && entry.referenceId !== ref?.id)) continue
    if (activeReference(ref, link.id, link.platformVersionId)) matches.push(link)
  }
  delete entry.referenceId
  delete entry.versionLinkId
  delete entry.assetId
  delete entry.versionId
  if (matches.length === 1) {
    const link = matches[0]!
    entry.assetId = link.assetId
    entry.versionId = link.platformVersionId
  } else entry.unavailable = true
}

function isVersionUnavailable(error: unknown): boolean {
  return (
    error instanceof AccessError &&
    ['ASSET_VERSION_UNAVAILABLE', 'CANVAS_MEDIA_UNAVAILABLE'].includes(error.code)
  )
}

function pendingEntries(entries: readonly ClipboardSnapshotMedia[]): Map<string, Decision> {
  return new Map(
    entries.map((entry) => [
      entry.key,
      {
        pending: true as const,
        ...(entry.versionId === undefined ? {} : { versionId: entry.versionId }),
      },
    ]),
  )
}

function summaryMatches(
  entry: ClipboardSnapshotMedia,
  link: { mimeType: string; bytes: number; sha256: string },
): boolean {
  if (entry.mimeType !== undefined && normalizedContentType(entry.mimeType) !== link.mimeType) return false
  if (entry.bytes !== undefined && entry.bytes !== link.bytes) return false
  if (entry.sha256 !== undefined && entry.sha256 !== link.sha256) return false
  return true
}

type ResolveInput = {
  snapshot: ClipboardSnapshot
  scope: ClipboardScope
  sourceCanvasId: string
  targetCanvasId: string
  assets: ClipboardAssets
  platform: ClipboardPlatform
  caller: PlatformCaller
  acquireHolds: CanvasReservation[]
}
async function authorizedSource(input: ResolveInput, assetId: string, entries: ClipboardSnapshotMedia[]) {
  const { scope, sourceCanvasId, assets } = input
  const versionId = entries[0]!.versionId!
  if (entries.some((e) => e.versionId !== versionId)) return
  const asset = await assets.assetById(assetId, scope.workspaceId, scope.ownerNamespace)
  if (asset?.status !== 'active') return
  const link = await assets.versionLinkByPlatformId(versionId, scope.workspaceId, scope.ownerNamespace)
  if (!link || asset.currentVersionLinkId !== link.id || link.assetId !== assetId) return
  const summary = {
    mimeType: normalizedContentType(link.contentType),
    bytes: link.byteSize,
    sha256: link.sha256,
  }
  if (!entries.every((e) => summaryMatches(e, summary))) return
  const source = await assets.referenceFor(sourceCanvasId, assetId, scope.workspaceId, scope.ownerNamespace)
  if (!activeReference(source, link.id, versionId)) return
  return {
    assetId,
    versionId,
    versionLinkId: link.id,
    sha256: link.sha256,
    bytes: link.byteSize,
    contentType: summary.mimeType,
    sourceReferenceId: source.id,
  }
}
async function resolveAsset(
  input: ResolveInput,
  assetId: string,
  entries: ClipboardSnapshotMedia[],
): Promise<Decision | undefined> {
  const { scope, assets, platform, caller, targetCanvasId, acquireHolds } = input
  const source = await authorizedSource(input, assetId, entries)
  if (!source) return
  const { versionId } = source
  const version = await platform.getVersion(caller, versionId)
  if (
    version.status !== 'ready' ||
    version.versionId !== versionId ||
    version.sha256 !== source.sha256 ||
    version.byteSize !== source.bytes ||
    normalizedContentType(version.contentType) !== source.contentType
  )
    return
  const target = await assets.referenceFor(targetCanvasId, assetId, scope.workspaceId, scope.ownerNamespace)
  if (target) {
    if (!activeReference(target, source.versionLinkId, versionId)) return
    return { ...source, pending: false, decision: 'reuse', targetReferenceId: target.id }
  }
  const targetReferenceId = 'ref_' + randomUUID()
  const holderId = 'ref:' + targetReferenceId
  const reservation = reservationFor('clipboard:' + randomUUID(), holderId, versionId)
  const storage = { scope, platform, caller, assetStore: assets }
  await reserveCanvasHold(storage, reservation)
  acquireHolds.push(reservation)
  await acquireReservedHold(
    storage,
    reservation,
    () => platform.acquireHold(caller, versionId, holderId),
    () => {
      throw new CanvasError('CANVAS_CLIPBOARD_ASSET_CONFLICT', '素材持有已过期')
    },
  )
  return { ...source, pending: false, decision: 'new', targetReferenceId, holderId }
}
function groupByAsset(snapshot: ClipboardSnapshot) {
  const byAsset = new Map<string, ClipboardSnapshotMedia[]>()
  for (const entry of snapshot.media) {
    if (!entry.assetId || !entry.versionId || entry.unavailable) continue
    const group = byAsset.get(entry.assetId) ?? []
    group.push(entry)
    byAsset.set(entry.assetId, group)
  }

  return byAsset
}
export async function resolveSnapshotMedia(input: ResolveInput) {
  const { snapshot } = input
  const decisions = pendingEntries(snapshot.media)
  for (const [assetId, entries] of groupByAsset(snapshot)) {
    try {
      const decision = await resolveAsset(input, assetId, entries)
      if (decision) for (const entry of entries) decisions.set(entry.key, decision)
    } catch (error) {
      if (!isVersionUnavailable(error)) throw error
    }
  }
  return decisions
}
export function resolvedMedia(
  snapshot: ClipboardSnapshot,
  decisions: ReadonlyMap<string, Decision>,
  pasteId: string,
): Map<string, ResolvedClipboardMedia> {
  const resolved = new Map<string, ResolvedClipboardMedia>()
  for (const entry of snapshot.media) {
    const decision = decisions.get(entry.key)
    const placeholder: ResolvedClipboardMedia = {
      key: entry.key,
      storageKey: '',
      path: '',
      pending: true,
    }
    if (!decision || decision.pending) {
      resolved.set(entry.key, placeholder)
      continue
    }
    const withKey = clipboardStorageKey(pasteId, entry.key, {
      ...placeholder,
      pending: false,
      reference: {
        assetId: decision.assetId,
        versionLinkId: decision.versionLinkId,
        referenceId: decision.targetReferenceId,
        versionId: decision.versionId,
      },
      ...(entry.hasFile
        ? {
            media: {
              storageKey: '',
              path: '',
              mimeType: decision.contentType,
              bytes: decision.bytes,
              sha256: decision.sha256,
            },
          }
        : {}),
    })
    resolved.set(entry.key, withKey)
  }
  return resolved
}
export function usedReferences(snapshot: ClipboardSnapshot, decisions: ReadonlyMap<string, Decision>) {
  const usedKeys = new Set(
    snapshot.nodes
      .filter(
        (node) =>
          !node.clipboard.unverifiable &&
          node.clipboard.mediaKeys.every((key) => !decisions.get(key)?.pending),
      )
      .flatMap((node) => node.clipboard.mediaKeys),
  )
  const assetReferences = [
    ...new Map(
      [...usedKeys]
        .map((key) => decisions.get(key)!)
        .filter((decision): decision is Extract<Decision, { pending: false }> => !decision.pending)
        .map((decision) => [decision.assetId, decision]),
    ).values(),
  ].map((decision) => ({
    assetId: decision.assetId,
    versionId: decision.versionId,
    versionLinkId: decision.versionLinkId,
    sourceReferenceId: decision.sourceReferenceId,
    targetReferenceId: decision.targetReferenceId,
    ...(decision.holderId === undefined ? {} : { holderId: decision.holderId }),
    decision: decision.decision,
  }))
  return assetReferences
}
