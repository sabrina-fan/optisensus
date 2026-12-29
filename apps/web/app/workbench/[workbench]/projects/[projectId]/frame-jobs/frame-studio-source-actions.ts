'use client'

import {
  evaluateSourceReadiness,
  listStudioAssets,
  type StudioAsset,
  type StudioAssetVersion,
  type StudioReadinessResponse,
} from '../../../../../../lib/frame-studio-api.ts'
import { EMPTY_ATTACHMENT_STATE } from '../../../../../../lib/frame-studio-attachments.ts'
import type { StudioSourceKind } from '../../../../../../lib/frame-studio-job.ts'
import { displaySecondsToSourcePoint } from '../../../../../../lib/frame-studio-rational.ts'
import { resolveProbePoint } from '../../../../../../lib/frame-studio-frame-table.ts'
import type { StudioAttachmentActions } from './frame-studio-attachment-actions.ts'
import { useStudioRequestGuard } from './frame-studio-request-control.ts'
import { kindLabel, type SourceSelection } from './frame-studio-workspace-model.ts'
import type {
  StudioJobState,
  StudioNoticeState,
  StudioPlayerState,
  StudioSourceState,
} from './frame-studio-workspace-state.ts'

type SourceActionDeps = {
  readonly base: string
  readonly source: StudioSourceState
  readonly player: StudioPlayerState
  readonly attachments: StudioAttachmentActions
  readonly jobs: StudioJobState
  readonly notice: StudioNoticeState
}

function buildSelection(
  asset: StudioAsset,
  version: StudioAssetVersion,
  kind: StudioSourceKind,
): SourceSelection {
  return {
    assetId: asset.id,
    versionId: version.versionId,
    fileName: version.fileName,
    sha256: version.sha256,
    byteSize: version.byteSize,
    contentType: version.contentType,
    kind,
  }
}

function resetPlayerForSelection(player: StudioPlayerState): void {
  player.locateTokenRef.current += 1
  player.setLocatingBusy(false)
  player.setMapping(null)
  player.setPoint(null)
  player.setMappingError('')
  player.setProof(null)
}

function resetVersionScoped(
  deps: SourceActionDeps,
  selectedSource: SourceSelection | null,
  version: StudioAssetVersion,
): void {
  if (selectedSource?.versionId === version.versionId) return
  deps.player.setObservation(null)
  deps.player.lastObservationRef.current = null
  deps.attachments.clearAttachmentPreviews()
  deps.attachments.updateAttachments(EMPTY_ATTACHMENT_STATE)
}

function clearSelectionFields(deps: SourceActionDeps): void {
  deps.player.setVideoError('')
  deps.attachments.setAttachmentError('')
  deps.jobs.setPreview(null)
  deps.player.setPointInput('0')
  deps.attachments.dropCurrentAttachment()
}

function failedReadiness(
  payload: StudioReadinessResponse,
  code: string,
  message: string,
): StudioReadinessResponse {
  return { ...payload, readiness: { state: 'failed', reason: code, message } }
}

async function verifyDefaultPoint(
  deps: SourceActionDeps,
  payload: StudioReadinessResponse,
  target: {
    readonly asset: StudioAsset
    readonly version: StudioAssetVersion
    readonly kind: StudioSourceKind
    readonly guard: ReturnType<typeof useStudioRequestGuard>
    readonly token: number
  },
): Promise<void> {
  const { asset, version, kind, guard, token } = target
  if (!guard.isLatest('source', token)) return
  deps.source.setReadiness(payload)
  const baseProbe = payload.probe ?? payload.readiness.probe ?? null
  if (!baseProbe) {
    deps.player.setMappingError('尚未取得视频探测结果，无法确定显示帧')
    return
  }
  const checkPoint = displaySecondsToSourcePoint('0', baseProbe)
  if (!checkPoint.ok) {
    deps.player.setMappingError(checkPoint.message)
    return
  }
  const resolved = resolveProbePoint(baseProbe, checkPoint.point)
  if (!resolved.ok) {
    deps.player.setMappingError(resolved.message)
    deps.source.setReadiness(failedReadiness(payload, resolved.code, resolved.message))
    return
  }
  deps.player.setMapping(resolved.mapping)
  deps.player.setPoint(checkPoint.point)
  if (!guard.isLatest('source', token)) return
  const verified = await evaluateSourceReadiness(deps.base, {
    kind: 'version',
    assetId: asset.id,
    versionId: version.versionId,
    mapping: resolved.mapping,
    requestPoint: checkPoint.point,
  })
  if (!guard.isLatest('source', token)) return
  if (!verified.ok) {
    deps.source.setReadinessError(verified.error)
    deps.notice.setActionError(verified.error)
    return
  }
  deps.source.setReadiness(verified.data)
  deps.notice.setNoticeSafe(`已核对 ${version.versionId} · ${version.fileName}（${kindLabel(kind)}）`)
}

async function selectSourceVersion(
  deps: SourceActionDeps,
  asset: StudioAsset,
  version: StudioAssetVersion,
  kind: StudioSourceKind,
  guard: ReturnType<typeof useStudioRequestGuard>,
): Promise<void> {
  const token = guard.next('source')
  const previous = deps.source.selectedSource
  const selection = buildSelection(asset, version, kind)
  deps.source.selectedSourceRef.current = selection
  deps.source.setSelectedSource(selection)
  deps.source.setSourceBusy(true)
  deps.notice.setActionError(null)
  deps.source.setReadinessError(null)
  resetPlayerForSelection(deps.player)
  resetVersionScoped(deps, previous, version)
  clearSelectionFields(deps)
  const baseResult = await evaluateSourceReadiness(deps.base, {
    kind: 'version',
    assetId: asset.id,
    versionId: version.versionId,
  })
  if (!guard.isLatest('source', token)) return
  deps.source.setSourceBusy(false)
  if (!baseResult.ok) {
    deps.source.setReadinessError(baseResult.error)
    deps.notice.setActionError(baseResult.error)
    return
  }
  await verifyDefaultPoint(deps, baseResult.data, { asset, version, kind, guard, token })
}

async function refreshAssets(
  deps: SourceActionDeps,
  guard: ReturnType<typeof useStudioRequestGuard>,
): Promise<void> {
  const token = guard.next('assets')
  const result = await listStudioAssets(deps.base)
  if (!guard.isLatest('assets', token)) return
  if (result.ok) deps.source.setAssets(result.data)
  else deps.notice.setActionError(result.error)
}

async function handleCheckAsset(
  deps: SourceActionDeps,
  guard: ReturnType<typeof useStudioRequestGuard>,
): Promise<void> {
  const asset = deps.source.assets.find((entry) => entry.id === deps.source.selectedAssetId)
  if (!asset || !asset.currentVersion) {
    deps.notice.setActionError({
      status: 400,
      code: 'ASSET_NOT_SELECTED',
      message: '请先选择已登记的视频素材',
      network: false,
    })
    return
  }
  await selectSourceVersion(deps, asset, asset.currentVersion, deps.source.sourceKind, guard)
}

function handleSourceKindChange(deps: SourceActionDeps, kind: StudioSourceKind): void {
  deps.source.setSourceKind(kind)
  deps.source.setSelectedSource((previous) => (previous ? { ...previous, kind } : previous))
}

export function useStudioSourceActions(deps: SourceActionDeps) {
  const guard = useStudioRequestGuard(deps.base)
  return {
    refreshAssets: () => refreshAssets(deps, guard),
    handleSourceKindChange: (kind: StudioSourceKind) => handleSourceKindChange(deps, kind),
    selectSourceVersion: (asset: StudioAsset, version: StudioAssetVersion, kind: StudioSourceKind) =>
      selectSourceVersion(deps, asset, version, kind, guard),
    handleCheckAsset: () => handleCheckAsset(deps, guard),
  }
}

export type StudioSourceActions = ReturnType<typeof useStudioSourceActions>
