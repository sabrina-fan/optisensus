import type { HandoffView } from '../../../../../../lib/editor-delivery-types.ts'
import type { EditorRevisionDetail, EditorPreviewSegment } from '../../../../../../lib/editor-types.ts'

type Shot = Pick<EditorPreviewSegment, 'asset' | 'fromFrame' | 'toFrame' | 'nodeId' | 'instance'>

export function navigationShots(
  detail: EditorRevisionDetail,
  handoffs: readonly HandoffView[],
): readonly Shot[] {
  const { asset, frameCount } = detail.snapshot.source
  const ends = handoffs.find(
    (entry) =>
      entry.relation !== 'source' &&
      entry.sourceKind === 'book-draft' &&
      entry.sourceAsset.assetId === asset.assetId &&
      entry.sourceAsset.versionId === asset.versionId,
  )?.metadata.bookShotEnds
  if (!ends || ends.at(-1) !== frameCount) return detail.preview.segments
  return ends.map((toFrame, i) => ({ asset, fromFrame: ends[i - 1] ?? 0, toFrame }))
}
