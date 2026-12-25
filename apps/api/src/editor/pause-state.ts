import { EditorError } from './errors.ts'
import { offPauseTrim } from './pause-timeline.ts'
import type {
  EditorPauseTrimAnalysisRecord,
  EditorPauseTrimAppliedCut,
  EditorPauseTrimCutPoint,
  EditorPauseTrimRequest,
  EditorPauseTrimSnapshot,
} from './pause-types.ts'
import type { EditorSnapshot } from './types.ts'

type PauseTrimStateInput = {
  snapshot: EditorSnapshot
  request?: EditorPauseTrimRequest | undefined
  analysis?: EditorPauseTrimAnalysisRecord | null | undefined
}

function invalid(message: string): never {
  throw new EditorError('EDITOR_PAUSE_TRIM_INVALID', message)
}

function sourceDurationMsOf(snapshot: EditorSnapshot): number {
  return Math.round((snapshot.source.frameCount / snapshot.source.fps) * 1000)
}

function assertAnalysisMatches(snapshot: EditorSnapshot, analysis: EditorPauseTrimAnalysisRecord): void {
  if (
    analysis.sourceAssetId !== snapshot.source.asset.assetId ||
    analysis.sourceVersionId !== snapshot.source.asset.versionId ||
    Math.abs(analysis.sourceDurationMs - sourceDurationMsOf(snapshot)) > 1
  ) {
    invalid('停顿分析来源与当前工程源素材不一致，请重新分析。')
  }
}

function knownCutOf(analysis: EditorPauseTrimAnalysisRecord, cutPointId: string): EditorPauseTrimCutPoint {
  const cutPoint = analysis.cutPoints.find((entry) => entry.id === cutPointId)
  if (!cutPoint) invalid('所选停顿剪辑点不在分析结果中，请重新分析。')
  if (cutPoint.status !== 'pending' || cutPoint.reasons.length > 0) {
    throw new EditorError('EDITOR_PAUSE_TRIM_UNCERTAIN', '该停顿区间存在不确定因素，未确认前不能应用。')
  }
  return cutPoint
}

function overlapsFrames(
  left: { fromFrame: number; toFrame: number },
  right: { fromFrame: number; toFrame: number },
): boolean {
  return left.fromFrame < right.toFrame && right.fromFrame < left.toFrame
}

function assertNoContentOverlap(snapshot: EditorSnapshot, cuts: readonly EditorPauseTrimAppliedCut[]): void {
  for (const cut of cuts) {
    if (snapshot.subtitles.some((subtitle) => overlapsFrames(cut, subtitle))) {
      throw new EditorError('EDITOR_PAUSE_TRIM_OVERLAP', '停顿剪辑点与字幕时段重叠，会吞掉字幕。')
    }
    if (snapshot.replacements.some((replacement) => overlapsFrames(cut, replacement))) {
      throw new EditorError('EDITOR_PAUSE_TRIM_OVERLAP', '停顿剪辑点与素材替换时段重叠，请调整后重试。')
    }
  }
}

function appliedCutOf(cutPoint: EditorPauseTrimCutPoint): EditorPauseTrimAppliedCut {
  return {
    id: cutPoint.id,
    silenceStartMs: cutPoint.silenceStartMs,
    silenceEndMs: cutPoint.silenceEndMs,
    cutStartMs: cutPoint.cutStartMs,
    cutEndMs: cutPoint.cutEndMs,
    fromFrame: cutPoint.fromFrame,
    toFrame: cutPoint.toFrame,
  }
}

function assertUniqueCutIds(ids: readonly string[]): void {
  if (new Set(ids).size !== ids.length) invalid('确认的停顿剪辑点不能重复。')
}

function assertNoCutOverlap(cuts: readonly EditorPauseTrimAppliedCut[]): void {
  for (let index = 1; index < cuts.length; index += 1) {
    if (cuts[index]!.fromFrame < cuts[index - 1]!.toFrame) {
      invalid('确认的停顿剪辑点不能互相重叠。')
    }
  }
}

function assertCutsWithinSource(cuts: readonly EditorPauseTrimAppliedCut[], frameCount: number): void {
  for (const cut of cuts) {
    if (cut.fromFrame < 0 || cut.toFrame > frameCount || cut.toFrame <= cut.fromFrame) {
      invalid('停顿剪辑点超出时间线范围。')
    }
  }
}

function confirmedCutsOf(
  request: EditorPauseTrimRequest,
  analysis: EditorPauseTrimAnalysisRecord | null | undefined,
  snapshot: EditorSnapshot,
): EditorPauseTrimAppliedCut[] {
  const ids = request.confirmedCutPointIds ?? []
  if (ids.length === 0) return []
  if (!analysis) invalid('确认停顿剪辑点前需要先完成停顿分析。')
  assertAnalysisMatches(snapshot, analysis)
  assertUniqueCutIds(ids)
  const cuts = ids.map((id) => appliedCutOf(knownCutOf(analysis, id)))
  cuts.sort((left, right) => left.fromFrame - right.fromFrame)
  assertNoCutOverlap(cuts)
  assertCutsWithinSource(cuts, snapshot.source.frameCount)
  assertNoContentOverlap(snapshot, cuts)
  return cuts
}

export function pauseTrimStateOf(input: PauseTrimStateInput): EditorPauseTrimSnapshot | undefined {
  const { snapshot, request, analysis } = input
  if (!request) return undefined
  if (!request.enabled) {
    if (request.analysisId !== undefined || request.confirmedCutPointIds !== undefined) {
      invalid('关闭停顿剪辑时不能附带分析编号或确认剪辑点。')
    }
    return offPauseTrim()
  }
  if (request.analysisId !== undefined) {
    if (!analysis) {
      throw new EditorError('EDITOR_PAUSE_TRIM_NOT_FOUND', '停顿分析结果不存在或已失效，请重新分析。')
    }
    assertAnalysisMatches(snapshot, analysis)
  }
  const cuts = confirmedCutsOf(request, analysis, snapshot)
  return {
    enabled: true,
    ...(analysis === undefined || analysis === null ? {} : { analysisId: analysis.id }),
    appliedCutIds: cuts.map((cut) => cut.id),
    cuts,
  }
}
