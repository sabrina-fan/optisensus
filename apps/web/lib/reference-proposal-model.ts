import { parseReferenceStudy } from './reference-proposal-parsers.ts'
import type { PreviewAssetSummary } from './preview-model.ts'
import type {
  ReferenceLayoutOption,
  ReferenceProposal,
  ReferenceProposalContent,
  ReferenceState,
  ReferenceVideoAsset,
} from './reference-proposal-types.ts'

export {
  parseReferenceAnalysisEnvelope,
  parseReferenceOverviewEnvelope,
  parseReferenceProposalEnvelope,
} from './reference-proposal-parsers.ts'

export function videoAssetOptions(assets: readonly PreviewAssetSummary[]): ReferenceVideoAsset[] {
  const result: ReferenceVideoAsset[] = []
  for (const asset of assets) {
    const version = asset.currentVersion
    if (!version || !version.contentType.toLowerCase().startsWith('video/')) continue
    result.push({
      assetId: asset.id,
      versionId: version.versionId,
      name: asset.name,
      fileName: version.fileName,
      contentType: version.contentType,
    })
  }
  return result
}

export function referenceAssetKey(asset: Pick<ReferenceVideoAsset, 'assetId' | 'versionId'>): string {
  return `${asset.assetId}:${asset.versionId}`
}

type ReferenceStudyDraft = {
  selectedAssetKey: string
  startSeconds: string
  endSeconds: string
}

export function boundReferenceStudy(
  state: Pick<ReferenceState, 'kind' | 'detail'>,
  assets: readonly ReferenceVideoAsset[],
  fallback: ReferenceStudyDraft,
): ReferenceStudyDraft {
  const binding = parseReferenceStudy(state)
  if (!binding) return fallback
  const { startSeconds, endSeconds } = binding
  const selectedAssetKey = referenceAssetKey(binding)
  const known = assets.some((asset) => referenceAssetKey(asset) === selectedAssetKey)
  return {
    selectedAssetKey: known ? selectedAssetKey : '',
    startSeconds: String(startSeconds),
    endSeconds: String(endSeconds),
  }
}

export function reopenedReferenceAnalysis<T extends { analysisId: string }>(
  loaded: T | null,
  previous: T | null,
  currentAnalysisId: string | undefined,
): T | null {
  if (!currentAnalysisId) return null
  if (loaded?.analysisId === currentAnalysisId) return loaded
  if (previous !== null && previous.analysisId === currentAnalysisId) return previous
  return null
}

export function layoutNameOf(layouts: readonly ReferenceLayoutOption[], key: string): string {
  return layouts.find((layout) => layout.key === key)?.name ?? key
}

export function shortReferenceDigest(value: string | null | undefined): string {
  if (!value) return '—'
  return value.length > 12 ? `${value.slice(0, 12)}…` : value
}

export function referenceSecondsLabel(raw: string): string {
  const fraction = raw.match(/^(-?\d+)\/(\d+)$/u)
  if (!fraction) return `${raw} 秒`
  const numerator = Number(fraction[1])
  const denominator = Number(fraction[2])
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return `${raw} 秒`
  return `${(numerator / denominator).toFixed(2)} 秒`
}

export function proposalKindLabel(kind: ReferenceProposal['kind']): string {
  return kind === 'reference' ? '参考片提案' : '排版提案'
}

export function proposalSourceSummary(proposal: ReferenceProposal): string {
  if (proposal.source.kind === 'no-reference') return '无参考片 · 排版演示'
  const { source, interval } = proposal.source
  return `${source.fileName} · ${interval.startSeconds}–${interval.endSeconds} 秒 · ${source.durationSeconds} 秒时长`
}

export function citationFrameLabel(source: ReferenceProposal['source'], frameIndex: number): string {
  if (source.kind !== 'reference') return `帧 ${frameIndex + 1}`
  const frame = source.frames.find((entry) => entry.index === frameIndex)
  if (!frame) return `帧 ${frameIndex + 1}`
  return `帧 ${frameIndex + 1} · ${referenceSecondsLabel(frame.actualSeconds)}`
}

export function contentPaletteText(content: ReferenceProposalContent): string {
  return content.palette.join(', ')
}

export function contentMotionNotesText(content: ReferenceProposalContent): string {
  return content.motionNotes.join('\n')
}

export function editableCitationsText(content: ReferenceProposalContent): string {
  return content.citations.map((citation) => `${citation.frameIndex}: ${citation.note}`).join('\n')
}
