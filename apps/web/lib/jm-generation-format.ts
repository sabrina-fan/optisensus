import { microsYuan } from './jm-cny.ts'
import type {
  JmGenerationArtifact,
  JmGenerationReference,
  JmGenerationAttempt,
  JmGenerationAttemptStatus,
  JmGenerationContinuity,
  JmGenerationMode,
  JmRemakeCompositionRelation,
  JmRemakeCost,
  JmRemakeHistoricalReason,
  JmRemakeModel,
  JmRemakePlan,
  JmRemakeStaleSegment,
} from './jm-generation-types.ts'
import { formatAmount, unitLabel } from './narration-format.ts'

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
    case 'location':
      return '场地'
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

export function generationDurationOf(attempt: JmGenerationAttempt): string {
  const request = `请求时长 ${attempt.durationSec} 秒`
  const receipt = attempt.artifact?.durationMs
  if (receipt == null) return `${request} · 平台回执时长未提供`
  return `${request} · 平台回执时长 ${receipt} ms。平台可能沿用请求值，实际片长和费用需另行核实。`
}

export function remakeCostText(cost: JmRemakeCost, cny = false): string {
  if (cny && cost.currency === 'CNY' && cost.price_source === 'unknown')
    return '费用未知，可能超出预算，按原单核对实扣'
  if (cost.additionalEstimatedAmount === null || (cny && cost.currency !== 'CNY'))
    return '新增预计消耗：待核价'
  if (cny) return '新增预计消耗：' + microsYuan(cost.additionalEstimatedAmount)
  return `新增预计消耗：${formatAmount(cost.additionalEstimatedAmount)} ${unitLabel(cost.unit)}`
}

export function remakeBudgetText(cost: JmRemakeCost, cny = false): string {
  if (cny && cost.currency !== 'CNY') return '预算币种待核对'
  const display = cny ? microsYuan : formatAmount
  const after = cost.remainingAfter === null ? '待核价' : display(cost.remainingAfter)
  const account =
    cost.accountAvailableBefore === null
      ? ''
      : ` · 平台账户可用 ${display(cost.accountAvailableBefore)} → ${
          cost.accountAvailableAfter === null ? '待核价' : display(cost.accountAvailableAfter)
        }`
  const budgetShortfall = cost.shortfall > 0 ? ` · 预算差额 ${display(cost.shortfall)}` : ''
  const accountShortfall = cost.accountShortfall > 0 ? ` · 账户差额 ${display(cost.accountShortfall)}` : ''
  return `任务预算 ${display(cost.taskBudget)} · 已占用 ${display(cost.committedAmount)} · 重做前剩余 ${display(cost.remainingBefore)} · 重做后剩余 ${after}${account}${budgetShortfall}${accountShortfall}`
}

export function remakeStaleSegmentLine(stale: JmRemakeStaleSegment): string {
  const active = stale.activeVersionNumber === null ? '无' : `v${stale.activeVersionNumber}`
  return `第${stale.segmentIndex}段：成片使用 v${stale.composedVersionNumber}（当前 ${active}）`
}

export function remakeStaleSegmentsAttr(staleSegments: readonly JmRemakeStaleSegment[]): string {
  return staleSegments
    .map(
      (stale) =>
        `${stale.segmentIndex}:${stale.composedVersionNumber}->${stale.activeVersionNumber ?? 'none'}`,
    )
    .join(',')
}

function remakeHistoricalReasonLabel(reason: JmRemakeHistoricalReason | null): string {
  if (reason === 'segment_changed') return '片段已更换'
  if (reason === 'superseded') return '已被新成片取代'
  return ''
}

export function remakeCompositionRelationText(relation: JmRemakeCompositionRelation | null): string {
  if (relation === null || relation.latestStatus === null || relation.latestVersionNumber === null) {
    return '尚无成片，重做不会影响历史成片。'
  }
  const version = `v${relation.latestVersionNumber}`
  if (relation.latestStatus === 'historical') {
    const reason = remakeHistoricalReasonLabel(relation.latestHistoricalReason)
    const detail = reason.length > 0 ? `（${reason}）` : ''
    return `旧成片 ${version} 已是历史版本${detail}；重做当前段后仍为历史版本，不会标为当前版本，需重新合成。`
  }
  if (relation.becomesHistorical) {
    return `旧成片 ${version} 当前为当前版本；重做成功后将成为历史版本（片段已更换），需重新合成。`
  }
  return `旧成片 ${version} 当前为当前版本；重做后仍为当前版本。`
}

export function remakePlanText(plan: JmRemakePlan | null, model: JmRemakeModel | null): string {
  if (plan === null) return '生成计划：待补齐素材或模型后刷新预览'
  const meta = `${plan.resolution} · ${plan.aspectRatio} · ${plan.durationSec} 秒 · ${plan.mode}`
  return model === null
    ? `生成计划：${meta}`
    : `生成计划：${meta} · ${model.profileKey} v${model.configVersion}（${model.modelId}）`
}
