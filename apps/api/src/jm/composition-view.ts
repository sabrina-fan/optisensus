import type { JmFinalCompositionRecord, JmFinalCompositionSource } from './composition-types.ts'

export type CompositionActiveSegment = {
  index: number
  versionId: string | null
  versionNumber: number | null
}

type CompositionStaleSegment = {
  index: number
  composedVersionId: string
  composedVersionNumber: number
  activeVersionId: string | null
  activeVersionNumber: number | null
}

type CompositionHistoricalReason = 'segment_changed' | 'superseded'

export type CompositionClassificationItem = {
  compositionId: string
  isCurrent: boolean
  status: 'current' | 'historical'
  statusLabel: string
  historicalReason: CompositionHistoricalReason | null
  historicalReasonLabel: string | null
  staleSegments: CompositionStaleSegment[]
}

export type CompositionClassification = {
  currentCompositionId: string | null
  items: CompositionClassificationItem[]
}

export type CompositionView = {
  compositionId: string
  versionNumber: number
  status: 'current' | 'historical'
  statusLabel: string
  isCurrent: boolean
  historicalReason: CompositionHistoricalReason | null
  historicalReasonLabel: string | null
  staleSegments: CompositionStaleSegment[]
  sourceSegments: JmFinalCompositionSource[]
  output: {
    fileName: string
    contentType: string
    byteSize: number
    sha256: string
    versionId: string
    durationSeconds: number
    width: number
    height: number
    fps: number
    frameCount: number
    videoCodec: string
    pixelFormat: string
    audioCodec: string
    audioChannels: number
    audioSampleRate: number
  }
  asset: { assetId: string; linkId: string; name: string; category: string; purpose: string }
  archive: {
    archiveId: string
    itemId: string
    archiveKey: string
    archiveDate: string
    status: string
    manifestSha256: string
  }
  license: {
    provider: string
    materialAuthorized?: true
    watermarkMode?: 'preserve'
    officialWatermarkFree: boolean
    watermarkErase: boolean
    confirmedAt: string
  }
  createdAt: string
}

type ActiveEntry = { versionId: string | null; versionNumber: number | null }

function activeMapOf(active: readonly CompositionActiveSegment[]): Map<number, ActiveEntry> {
  return new Map(active.map((entry) => [entry.index, entry]))
}

function staleSegmentsOf(
  source: readonly JmFinalCompositionSource[],
  active: ReadonlyMap<number, ActiveEntry>,
): CompositionStaleSegment[] {
  const stale: CompositionStaleSegment[] = []
  for (const segment of [...source].sort((left, right) => left.index - right.index)) {
    const current = active.get(segment.index)
    if (current?.versionId === segment.versionId) continue
    stale.push({
      index: segment.index,
      composedVersionId: segment.versionId,
      composedVersionNumber: segment.versionNumber,
      activeVersionId: current?.versionId ?? null,
      activeVersionNumber: current?.versionNumber ?? null,
    })
  }
  return stale
}

function matchesActive(
  record: JmFinalCompositionRecord,
  active: ReadonlyMap<number, ActiveEntry>,
  activeCount: number,
): boolean {
  if (record.sourceSegments.length !== activeCount) return false
  return record.sourceSegments.every((segment) => active.get(segment.index)?.versionId === segment.versionId)
}

function historicalItem(
  record: JmFinalCompositionRecord,
  active: ReadonlyMap<number, ActiveEntry>,
  activeCount: number,
  isCurrent: boolean,
): CompositionClassificationItem {
  if (isCurrent) {
    return {
      compositionId: record.id,
      isCurrent: true,
      status: 'current',
      statusLabel: '当前成片',
      historicalReason: null,
      historicalReasonLabel: null,
      staleSegments: [],
    }
  }
  const staleSegments = staleSegmentsOf(record.sourceSegments, active)
  const changed = staleSegments.length > 0 || record.sourceSegments.length !== activeCount
  return {
    compositionId: record.id,
    isCurrent: false,
    status: 'historical',
    statusLabel: '历史版本',
    historicalReason: changed ? 'segment_changed' : 'superseded',
    historicalReasonLabel: changed ? '片段已更换' : '已被新成片取代',
    staleSegments,
  }
}

export function classifyCompositions(
  records: readonly JmFinalCompositionRecord[],
  activeSegments: readonly CompositionActiveSegment[],
): CompositionClassification {
  const active = activeMapOf(activeSegments)
  const ordered = [...records].sort(
    (left, right) => right.versionNumber - left.versionNumber || left.id.localeCompare(right.id),
  )
  const current = ordered.find((record) => matchesActive(record, active, activeSegments.length))
  const items = ordered.map((record) =>
    historicalItem(record, active, activeSegments.length, record.id === current?.id),
  )
  return { currentCompositionId: current?.id ?? null, items }
}

export function compositionView(
  record: JmFinalCompositionRecord,
  item: CompositionClassificationItem,
): CompositionView {
  return {
    compositionId: record.id,
    versionNumber: record.versionNumber,
    status: item.status,
    statusLabel: item.statusLabel,
    isCurrent: item.isCurrent,
    historicalReason: item.historicalReason,
    historicalReasonLabel: item.historicalReasonLabel,
    staleSegments: item.staleSegments,
    sourceSegments: [...record.sourceSegments]
      .sort((left, right) => left.index - right.index)
      .map((segment) => ({ ...segment })),
    output: {
      fileName: record.fileName,
      contentType: record.contentType,
      byteSize: record.byteSize,
      sha256: record.sha256,
      versionId: record.platformVersionId,
      durationSeconds: record.durationSeconds,
      width: record.width,
      height: record.height,
      fps: record.fps,
      frameCount: record.frameCount,
      videoCodec: record.videoCodec,
      pixelFormat: record.pixelFormat,
      audioCodec: record.audioCodec,
      audioChannels: record.audioChannels,
      audioSampleRate: record.audioSampleRate,
    },
    asset: {
      assetId: record.assetId,
      linkId: record.assetLinkId,
      name: record.assetName,
      category: 'video',
      purpose: 'output',
    },
    archive: {
      archiveId: record.archiveId,
      itemId: record.archiveItemId,
      archiveKey: record.archiveKey,
      archiveDate: record.archiveDate,
      status: 'complete',
      manifestSha256: record.archiveManifestSha256,
    },
    license: {
      provider: record.licenseProvider,
      ...(record.licenseProvider === 'source_material'
        ? { materialAuthorized: true as const, watermarkMode: 'preserve' as const }
        : {}),
      officialWatermarkFree: record.licenseAuthorized,
      watermarkErase: record.watermarkErase,
      confirmedAt: record.createdAt,
    },
    createdAt: record.createdAt,
  }
}
