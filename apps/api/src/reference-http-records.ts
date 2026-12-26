import { randomUUID } from 'node:crypto'
import type { AssetRecord, VersionLinkRecord } from './asset-records.js'
import type { AssetStore } from './asset-store.js'
import { normalizedContentType } from './animation/values.js'
import { previewDurationSeconds } from './mp-003-preview.js'
import { formatRational } from './remake-rational.js'
import { ReferenceError } from './reference-proposals/errors.js'
import { matchesStoredInterval, NO_REFERENCE_BINDING } from './reference-proposals/interval.js'
import type {
  ModelInvocationTrace,
  ProposalContent,
  ProposalRecord,
  ReferenceAnalysisRecord,
  ReferenceScope,
  ReferenceSource,
  ReferenceState,
} from './reference-proposals/types.js'
import { frameSummaryOf } from './reference-views.js'

export type LinkResult = { asset: AssetRecord; link: VersionLinkRecord }
type ClosedProbe = ReferenceAnalysisRecord['probe']
type StateChange = Pick<ReferenceState, 'kind' | 'bindingKey' | 'detail' | 'activeProposalId'>

export async function accessibleVideoLink(
  assets: AssetStore,
  scope: ReferenceScope,
  input: { assetId: string; versionId: string },
): Promise<LinkResult> {
  const asset = await assets.assetById(input.assetId, scope.workspaceId, scope.ownerNamespace)
  if (!asset || asset.status !== 'active') {
    throw new ReferenceError('CY_REFERENCE_ASSET_UNAVAILABLE', '参考片不存在或无权访问')
  }
  if (asset.projectId !== scope.projectId) {
    const reference = await assets.referenceFor(
      scope.projectId,
      asset.id,
      scope.workspaceId,
      scope.ownerNamespace,
    )
    if (!reference || reference.state !== 'active' || reference.platformVersionId !== input.versionId) {
      throw new ReferenceError('CY_REFERENCE_ASSET_UNAVAILABLE', '参考片不存在或无权访问')
    }
  }
  const link = await assets.versionLinkByPlatformId(input.versionId, scope.workspaceId, scope.ownerNamespace)
  if (!link || link.assetId !== asset.id) {
    throw new ReferenceError('CY_REFERENCE_ASSET_VERSION_UNAVAILABLE', '参考片版本不存在或无权访问')
  }
  if (!normalizedContentType(link.contentType).startsWith('video/')) {
    throw new ReferenceError('CY_REFERENCE_ASSET_UNSUPPORTED', '参考片仅支持视频素材')
  }
  return { asset, link }
}

export function sourceSnapshot(
  asset: AssetRecord,
  link: VersionLinkRecord,
  probe: ClosedProbe,
): ReferenceSource {
  const duration = previewDurationSeconds(probe)
  if (duration === undefined) {
    throw new ReferenceError('CY_REFERENCE_PROBE_INVALID', '参考片探测结果缺少有效时长')
  }
  return {
    assetId: asset.id,
    versionId: link.platformVersionId,
    objectVersion: link.platformVersionId,
    sha256: link.sha256,
    byteSize: link.byteSize,
    contentType: normalizedContentType(link.contentType),
    fileName: link.fileName,
    name: asset.name,
    durationSeconds: formatRational(duration),
  }
}

export function stateRecordFor(
  current: ReferenceState | null,
  scope: ReferenceScope,
  userId: string,
  change: StateChange,
): ReferenceState {
  const now = new Date().toISOString()
  return {
    id: current?.id || `cyref-state-${randomUUID()}`,
    scope,
    kind: change.kind,
    bindingKey: change.bindingKey,
    detail: change.detail,
    activeProposalId: change.activeProposalId,
    updatedByUserId: userId,
    createdAt: current?.createdAt || now,
    updatedAt: now,
  }
}

export function analysisReplayMatches(
  existing: ReferenceAnalysisRecord,
  input: { assetId: string; versionId: string; startSeconds: number; endSeconds: number },
): boolean {
  return (
    existing.source.assetId === input.assetId &&
    existing.source.versionId === input.versionId &&
    matchesStoredInterval(existing.probe, existing.interval, input)
  )
}

export function referenceProposalRecord(input: {
  scope: ReferenceScope
  userId: string
  requestKey: string
  profileKey: string
  analysis: ReferenceAnalysisRecord
  content: ProposalContent
  invocation: ModelInvocationTrace
}): ProposalRecord {
  const now = new Date().toISOString()
  return {
    id: `cyref-prop-${randomUUID()}`,
    scope: input.scope,
    kind: 'reference',
    analysisId: input.analysis.id,
    bindingKey: input.analysis.bindingKey,
    requestKey: input.requestKey,
    source: {
      kind: 'reference',
      analysisId: input.analysis.id,
      source: input.analysis.source,
      interval: input.analysis.interval,
      frames: input.analysis.frames.map(frameSummaryOf),
    },
    profileKey: input.profileKey,
    invocation: input.invocation,
    content: input.content,
    originalContent: input.content,
    history: [{ revision: 1, content: input.content, editedByUserId: input.userId, editedAt: now }],
    revision: 1,
    editedByUserId: null,
    createdByUserId: input.userId,
    createdAt: now,
    updatedAt: now,
  }
}

export function layoutProposalRecord(input: {
  scope: ReferenceScope
  userId: string
  requestKey: string
  content: ProposalContent
}): ProposalRecord {
  const now = new Date().toISOString()
  return {
    id: `cyref-prop-${randomUUID()}`,
    scope: input.scope,
    kind: 'layouts',
    analysisId: null,
    bindingKey: NO_REFERENCE_BINDING,
    requestKey: input.requestKey,
    source: { kind: 'no-reference' },
    profileKey: null,
    invocation: { status: 'not_invoked' },
    content: input.content,
    originalContent: input.content,
    history: [{ revision: 1, content: input.content, editedByUserId: input.userId, editedAt: now }],
    revision: 1,
    editedByUserId: null,
    createdByUserId: input.userId,
    createdAt: now,
    updatedAt: now,
  }
}
