import type { DraftLiveReference } from './draft-live.js'
import type { DraftRecord, DraftRenderRequestRecord, DraftVersionRecord } from './draft-records.js'

export function draftAuthorizationActive(draft: DraftRecord, now: Date): boolean {
  const expires = Date.parse(draft.authorizationExpiresAt)
  return draft.authorizationState === 'active' && Number.isFinite(expires) && expires > now.getTime()
}

function authorizationOf(
  draft: DraftRecord,
  now: Date,
): {
  state: 'active' | 'expired'
  expiresAt: string
  playbackPaused: boolean
  downloadPaused: boolean
} {
  const active = draftAuthorizationActive(draft, now)
  return {
    state: active ? 'active' : 'expired',
    expiresAt: draft.authorizationExpiresAt,
    playbackPaused: !active,
    downloadPaused: !active,
  }
}

function referenceMessage(entry: DraftLiveReference): string {
  if (entry.state === 'pending_hold') return '待确认：中台恢复后自动补登引用'
  if (entry.state === 'needs_reselect') return '素材不可用或权限变化，请重新选择素材后保存新版本'
  if (entry.state === 'released') return '引用已释放，请重新选择素材后保存新版本'
  return ''
}

function referenceViewOf(entry: DraftLiveReference) {
  return {
    referenceId: entry.draftReference.referenceId,
    assetId: entry.draftReference.assetId,
    versionId: entry.live?.platformVersionId ?? '',
    state: entry.state,
    publishable: entry.state === 'active',
    position: entry.draftReference.position,
    message: referenceMessage(entry),
  }
}

function versionHistoryView(version: DraftVersionRecord, currentVersion: number, referenceCount: number) {
  return {
    version: version.version,
    title: version.title,
    text: version.text,
    referenceCount,
    current: version.version === currentVersion,
    createdAt: version.createdAt,
  }
}

function renderRequestView(request: DraftRenderRequestRecord, versionById: Map<string, number>) {
  return {
    requestId: request.id,
    version: versionById.get(request.draftVersionId) ?? 0,
    requestKey: request.requestKey,
    status: request.status,
    createdAt: request.createdAt,
  }
}

export type DraftViewParts = {
  draft: DraftRecord
  versions: readonly DraftVersionRecord[]
  references: readonly DraftLiveReference[]
  renderRequests: readonly DraftRenderRequestRecord[]
  now: Date
}

function summaryFields(parts: DraftViewParts) {
  const { draft, references, now } = parts
  const authorization = authorizationOf(draft, now)
  const referencesConfirmed = references.every((entry) => entry.state === 'active')
  const pendingCount = references.filter((entry) => entry.state === 'pending_hold').length
  const reselectCount = references.filter(
    (entry) => entry.state === 'needs_reselect' || entry.state === 'released',
  ).length
  const ready = authorization.state === 'active' && referencesConfirmed
  return {
    draftId: draft.id,
    projectId: draft.projectId,
    title: draft.title,
    status: draft.publishedVersion === draft.currentVersion ? 'published' : 'draft',
    currentVersion: draft.currentVersion,
    publishedVersion: draft.publishedVersion,
    publishedAt: draft.publishedAt,
    authorization,
    referencesConfirmed,
    publishable: ready,
    renderable: ready,
    referenceCount: references.length,
    pendingReferenceCount: pendingCount,
    needsReselectCount: reselectCount,
  }
}

export function draftSummaryView(parts: DraftViewParts) {
  return {
    ...summaryFields(parts),
    updatedAt: parts.draft.updatedAt,
  }
}

export function draftDetailView(parts: DraftViewParts) {
  const { draft, versions, references, renderRequests } = parts
  const versionNumbers = new Map(versions.map((version) => [version.id, version.version]))
  const refCounts = new Map<string, number>()
  for (const version of versions) {
    refCounts.set(
      version.id,
      references.filter((entry) => entry.draftReference.draftVersionId === version.id).length,
    )
  }
  return {
    ...summaryFields(parts),
    references: references.map(referenceViewOf),
    versions: versions.map((version) =>
      versionHistoryView(version, draft.currentVersion, refCounts.get(version.id) ?? 0),
    ),
    renderRequests: renderRequests.map((request) => renderRequestView(request, versionNumbers)),
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  }
}

export function renderRequestResponse(request: DraftRenderRequestRecord, version: number) {
  return {
    requestId: request.id,
    version,
    requestKey: request.requestKey,
    status: request.status,
    createdAt: request.createdAt,
  }
}
