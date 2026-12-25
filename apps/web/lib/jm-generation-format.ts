import type {
  JmGenerationArtifact,
  JmGenerationReference,
  JmGenerationAttempt,
  JmGenerationAttemptStatus,
  JmGenerationContinuity,
  JmGenerationMode,
} from './jm-generation-types.ts'

export function generationStatusLabel(status: JmGenerationAttemptStatus | 'none'): string {
  switch (status) {
    case 'submitting':
      return '提交中'
    case 'pending':
      return '排队中'
    case 'running':
      return '生成中'
    case 'succeeded':
      return '已完成'
    case 'failed':
      return '失败'
    case 'uncertain':
      return '待核对'
    case 'cancelled':
      return '已取消'
    case 'stopped':
      return '已停止'
    case 'superseded':
      return '旧结果被替代'
    default:
      return '尚未提交'
  }
}

export function generationModeLabel(mode: JmGenerationMode): string {
  return mode === 'replace' ? '单段替换' : '首次生成'
}

export function generationResolutionForPlan(kind: string, position: number): '480p' | '720p' {
  if (kind === 'narration' && position === 0) return '720p'
  return '480p'
}

export function generationPlanLabel(kind: string, position: number): string {
  if (kind === 'tour') return '480p 样片生成（按带看路线）'
  return position === 0 ? '720p 标准生成（口播首段）' : '480p 样片生成（引用第一段尾帧）'
}

export function referenceLabelOf(reference: JmGenerationReference): string {
  switch (reference.label) {
    case 'person':
      return '人物'
    case 'voice':
      return '音色'
    case 'tail_frame':
      return '第一段尾帧'
    case 'previous_segment':
      return reference.segmentIndex === undefined ? '前段参考' : `前段 #${reference.segmentIndex}`
    case 'product':
      return '产品'
    case 'wardrobe':
      return '服装参考'
    case 'first_segment_wardrobe':
      return '首段上衣参考'
  }
}

export function referenceTraceOf(reference: JmGenerationReference): string {
  const meta: string[] = []
  if (reference.referenceRevision !== undefined) meta.push(`r${reference.referenceRevision}`)
  if (reference.referenceId !== undefined) meta.push(reference.referenceId)
  if (reference.extractionId !== undefined) meta.push(`extract ${reference.extractionId}`)
  if (reference.holderId !== undefined) meta.push(`holder ${reference.holderId}`)
  if (reference.sourceVersionId !== undefined) meta.push(`source ${reference.sourceVersionId}`)
  if (reference.cropVersion !== undefined) meta.push(reference.cropVersion)
  const detail = meta.length > 0 ? `（${meta.join('，')}）` : ''
  return `${referenceLabelOf(reference)} ${reference.platformVersionId}${detail}`
}

export function referencesTraceOf(references: readonly JmGenerationReference[]): string {
  if (references.length === 0) return '参考版本：无'
  return `参考版本：${references.map(referenceTraceOf).join('；')}`
}

export function referencesSummaryOf(references: readonly JmGenerationReference[]): string {
  if (references.length === 0) return '引用：无'
  return `引用：${references.map(referenceLabelOf).join('、')}`
}

export function continuitySummaryOf(continuity: JmGenerationContinuity): string {
  const wardrobe = continuity.sameOutfit
    ? `同服装${continuity.outfitCustom.length > 0 ? `（${continuity.outfitCustom}）` : `（${continuity.outfitMode}）`}`
    : `换装：${continuity.outfitCustom.length > 0 ? continuity.outfitCustom : continuity.outfitMode}`
  const previous =
    continuity.previousSegmentIndex === null ? '' : `，前段 #${continuity.previousSegmentIndex}`
  const reference = continuity.referenceIncluded ? '，已带前段参考' : '，未带前段参考'
  return `服装连续性：${wardrobe}${previous}${reference}`
}

export function artifactSummaryOf(artifact: JmGenerationArtifact): string {
  const duration = artifact.durationMs === null ? '' : ` · ${artifact.durationMs} ms`
  return `${artifact.width}×${artifact.height} · ${artifact.mediaType}${duration} · ${artifact.byteSize} 字节 · 平台版本 ${artifact.platformVersionId} · 摘要 ${artifact.digest}`
}

export function providerSummaryOf(attempt: JmGenerationAttempt): string {
  if (attempt.providerRequestId === null && attempt.invocationId === null) return '供应商任务号：尚未返回'
  const provider = attempt.providerRequestId ?? '待返回'
  const invocation = attempt.invocationId ?? '待返回'
  return `供应商任务号：${provider} · 调用：${invocation}`
}

export function attemptMetaOf(attempt: JmGenerationAttempt): string {
  return `${generationModeLabel(attempt.mode)} · ${attempt.resolution} · ${attempt.aspectRatio} · ${attempt.durationSec} 秒 · ${attempt.profileKey} v${attempt.configVersion}（${attempt.modelId}）`
}
