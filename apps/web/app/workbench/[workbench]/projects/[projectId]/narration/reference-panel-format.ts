import { formatSegmentNumbers } from '../../../../../../lib/jm-reference-form.ts'
import type {
  ReferenceProcessed,
  ReferenceRole,
  WardrobeExtraction,
  WardrobeExtractionResult,
  WardrobeSource,
} from '../../../../../../lib/jm-reference-types.ts'

export const REFERENCE_ROLES: readonly ReferenceRole[] = ['person', 'product', 'wardrobe', 'scene_image']

export type TrimRole = Exclude<ReferenceRole, 'wardrobe' | 'scene_image'>

export function processedSummary(processed: ReferenceProcessed): string {
  const media = processed.kind === 'video' ? '视频' : '图片'
  const dimensions = `${processed.width ?? '-'}×${processed.height ?? '-'}`
  const crop = processed.crop
    ? `${processed.crop.x},${processed.crop.y},${processed.crop.width}×${processed.crop.height}`
    : '全图'
  const trim = processed.trim ? `裁短 ${processed.trim.start}s + ${processed.trim.duration}s` : '未裁短'
  return `${processed.fileName} · ${processed.contentType} · ${processed.byteSize} 字节 · ${media} ${dimensions} · 处理版本 ${processed.version} · 资产版本 ${processed.platformVersionId} · 摘要 ${processed.sha256.slice(0, 12)} · 裁切 ${crop} · ${trim}`
}

export function extractionSummary(extraction: WardrobeExtraction): string {
  const crop = extraction.cropRegion
  return `资产版本 ${extraction.platformVersionId} · ${extraction.width}×${extraction.height} · ${extraction.byteSize} 字节 · 裁切 ${crop.x},${crop.y},${crop.width}×${crop.height} · 画幅 ${extraction.quality.frameWidth}×${extraction.quality.frameHeight} → 输出 ${extraction.quality.outputWidth}×${extraction.quality.outputHeight} · 缩放 ${extraction.quality.scale} · 缓存键 ${extraction.cacheKey} · 裁切版本 ${extraction.cropVersion} · 来源版本 ${extraction.sourceVersionId} · 来源摘要 ${extraction.sourceSha256.slice(0, 12)} · 图片摘要 ${extraction.imageSha256.slice(0, 12)} · 执行 ${extraction.executionId} · 提取于 ${extraction.extractedAt}`
}

export function wardrobeResultText(result: WardrobeExtractionResult): string {
  const prefix = result.cacheHit ? '已命中首段上衣参考缓存' : '已提取首段上衣参考'
  const frozen =
    result.frozenAffectedIndexes.length > 0
      ? `；冻结受影响分段：${formatSegmentNumbers(result.frozenAffectedIndexes)}`
      : ''
  return `${prefix}；已复用分段：${formatSegmentNumbers(result.usedSegmentIndexes)}；需重算分段：${formatSegmentNumbers(result.staleSegmentIndexes)}；未受影响分段：${formatSegmentNumbers(result.unchangedSegmentIndexes)}${frozen}`
}

export function sourceSummary(source: WardrobeSource | null): string {
  if (!source) return '尚未绑定首段视频'
  return `首段视频：${source.fileName} · ${source.width}×${source.height} · 摘要 ${source.sha256.slice(0, 12)} · 绑定于 ${source.boundAt}`
}
