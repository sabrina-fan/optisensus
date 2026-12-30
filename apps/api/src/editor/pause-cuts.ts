import {
  EDITOR_PAUSE_EDGE_GUARD_MS,
  EDITOR_PAUSE_MAX_CUT_POINTS,
  EDITOR_PAUSE_MIN_CLIP_MS,
  EDITOR_PAUSE_MIN_GAP_MS,
  EDITOR_PAUSE_PADDING_MS,
  type EditorPauseTrimCutPoint,
  type EditorPauseTrimCutReason,
  type EditorPauseTrimEvidence,
  type EditorPauseTrimInterval,
} from './pause-types.ts'

type CutSource = { fps: number; frameCount: number }

type VoiceLane = { intervals: EditorPauseTrimInterval[]; totalMs?: number }

type Candidate = {
  index: number
  silenceStartMs: number
  silenceEndMs: number
  fromFrame: number
  toFrame: number
  cutStartMs: number
  cutEndMs: number
  reasons: EditorPauseTrimCutReason[]
}

type CandidateContext = {
  evidence: EditorPauseTrimEvidence
  source: CutSource
  sourceDurationMs: number
  baseReasons: readonly EditorPauseTrimCutReason[]
}

const DURATION_TOLERANCE_MS = 250

function roundMs(value: number): number {
  return Math.round(value)
}

function frameMs(frame: number, fps: number): number {
  return roundMs((frame * 1000) / fps)
}

function sourceDurationMsOf(source: CutSource): number {
  return frameMs(source.frameCount, source.fps)
}

function overlaps(beginMs: number, endMs: number, interval: EditorPauseTrimInterval): boolean {
  return interval.beginMs < endMs && beginMs < interval.endMs
}

function hasVoiceEvidence(lane: VoiceLane | undefined): boolean {
  if (!lane || !Array.isArray(lane.intervals) || lane.intervals.length === 0) return false
  return (lane.totalMs ?? 0) > 0
}

function silenceOnly(
  evidence: EditorPauseTrimEvidence,
): evidence is Extract<EditorPauseTrimEvidence, { engine: 'ffmpeg' }> {
  return evidence.engine === 'ffmpeg' && evidence.schemaVersion === 'ffmpeg.silence.v1'
}

function needsVoiceMismatchReview(evidence: EditorPauseTrimEvidence): boolean {
  return (
    (!silenceOnly(evidence) && evidence.voiceComparison?.consistent === false) ||
    evidence.review?.reasons?.includes('voice_evidence_mismatch') === true
  )
}

function reviewReasons(evidence: EditorPauseTrimEvidence): EditorPauseTrimCutReason[] {
  const reasons: EditorPauseTrimCutReason[] = []
  if (evidence.review?.required) reasons.push('analysis_review_required')
  if (needsVoiceMismatchReview(evidence)) reasons.push('voice_evidence_mismatch')
  return reasons
}

function durationMismatch(evidence: EditorPauseTrimEvidence, sourceDurationMs: number): boolean {
  const duration = evidence.audio?.original?.durationMs
  if (typeof duration !== 'number' || !Number.isFinite(duration)) return false
  return Math.abs(duration - sourceDurationMs) > DURATION_TOLERANCE_MS
}

function evidenceReasons(
  evidence: EditorPauseTrimEvidence,
  sourceDurationMs: number,
): EditorPauseTrimCutReason[] {
  const reasons = reviewReasons(evidence)
  if (
    !silenceOnly(evidence) &&
    (!hasVoiceEvidence(evidence.voice) || !hasVoiceEvidence(evidence.localVoice))
  ) {
    reasons.push('no_voice_evidence')
  }
  if (durationMismatch(evidence, sourceDurationMs)) reasons.push('duration_mismatch')
  return reasons
}

function validInterval(value: EditorPauseTrimInterval, sourceDurationMs: number): boolean {
  return (
    Number.isFinite(value.beginMs) &&
    Number.isFinite(value.endMs) &&
    value.beginMs >= 0 &&
    value.endMs <= sourceDurationMs &&
    value.endMs > value.beginMs
  )
}

function laneReasons(
  lane: VoiceLane,
  reason: EditorPauseTrimCutReason,
  candidate: Candidate,
): EditorPauseTrimCutReason[] {
  const hit = lane.intervals.some((interval) => overlaps(candidate.cutStartMs, candidate.cutEndMs, interval))
  return hit ? [reason] : []
}

function candidateReasons(
  evidence: EditorPauseTrimEvidence,
  baseReasons: readonly EditorPauseTrimCutReason[],
  candidate: Candidate,
  sourceDurationMs: number,
): EditorPauseTrimCutReason[] {
  const reasons = [...baseReasons]
  if (
    candidate.silenceStartMs <= EDITOR_PAUSE_EDGE_GUARD_MS ||
    candidate.silenceEndMs >= sourceDurationMs - EDITOR_PAUSE_EDGE_GUARD_MS
  ) {
    reasons.push('edge_pause')
  }
  if (silenceOnly(evidence)) return reasons
  reasons.push(...laneReasons(evidence.voice, 'voice_overlap', candidate))
  reasons.push(...laneReasons(evidence.localVoice, 'local_voice_overlap', candidate))
  return reasons
}

type FrameRange = { fromFrame: number; toFrame: number; cutStartMs: number; cutEndMs: number }

// 原口播流程在秒值上留白后乘帧率。只有恰好半帧才取最近偶数。
function nearestFrame(seconds: number, fps: number): number {
  const frame = seconds * fps
  const lower = Math.floor(frame)
  return frame - lower === 0.5 && lower % 2 === 0 ? lower : Math.round(frame)
}

function frameRangeOf(
  interval: EditorPauseTrimInterval,
  source: CutSource,
  sourceDurationMs: number,
): FrameRange | undefined {
  const padding = EDITOR_PAUSE_PADDING_MS / 1000
  const start = interval.beginMs / 1000 + padding
  const end = Math.min(sourceDurationMs, interval.endMs) / 1000 - padding
  if (interval.endMs - interval.beginMs <= 2 * EDITOR_PAUSE_PADDING_MS + EDITOR_PAUSE_MIN_CLIP_MS)
    return undefined
  const fromFrame = nearestFrame(start, source.fps)
  const toFrame = nearestFrame(end, source.fps)
  if (fromFrame < 0 || toFrame > source.frameCount || toFrame <= fromFrame) return undefined
  return {
    fromFrame,
    toFrame,
    cutStartMs: frameMs(fromFrame, source.fps),
    cutEndMs: frameMs(toFrame, source.fps),
  }
}

function candidateOf(
  context: CandidateContext,
  index: number,
  interval: EditorPauseTrimInterval,
): Candidate | undefined {
  const range = frameRangeOf(interval, context.source, context.sourceDurationMs)
  if (!range) return undefined
  const candidate: Candidate = {
    index,
    silenceStartMs: interval.beginMs,
    silenceEndMs: interval.endMs,
    ...range,
    reasons: [],
  }
  candidate.reasons = candidateReasons(
    context.evidence,
    context.baseReasons,
    candidate,
    context.sourceDurationMs,
  )
  return candidate
}

function cutPointOf(candidate: Candidate): EditorPauseTrimCutPoint {
  return {
    id: `ptc_${candidate.index}_${candidate.cutStartMs}_${candidate.cutEndMs}`,
    silenceStartMs: candidate.silenceStartMs,
    silenceEndMs: candidate.silenceEndMs,
    cutStartMs: candidate.cutStartMs,
    cutEndMs: candidate.cutEndMs,
    fromFrame: candidate.fromFrame,
    toFrame: candidate.toFrame,
    status: candidate.reasons.length === 0 ? 'pending' : 'uncertain',
    reasons: candidate.reasons,
  }
}

function sortedSilenceIntervals(
  evidence: EditorPauseTrimEvidence,
  sourceDurationMs: number,
): EditorPauseTrimInterval[] {
  if (!Array.isArray(evidence.silence?.intervals)) return []
  return evidence.silence.intervals
    .filter((interval) => validInterval(interval, sourceDurationMs))
    .slice()
    .sort((left, right) => left.beginMs - right.beginMs || left.endMs - right.endMs)
    .slice(0, EDITOR_PAUSE_MAX_CUT_POINTS)
}

export function cutPointsFromEvidence(
  evidence: EditorPauseTrimEvidence,
  source: CutSource,
): EditorPauseTrimCutPoint[] {
  const sourceDurationMs = sourceDurationMsOf(source)
  const context: CandidateContext = {
    evidence,
    source,
    sourceDurationMs,
    baseReasons: evidenceReasons(evidence, sourceDurationMs),
  }
  const points: EditorPauseTrimCutPoint[] = []
  let previousAcceptedEndMs = 0
  for (const [position, interval] of sortedSilenceIntervals(evidence, sourceDurationMs).entries()) {
    const candidate = candidateOf(context, position + 1, interval)
    if (!candidate) continue
    if (candidate.cutStartMs - previousAcceptedEndMs < EDITOR_PAUSE_MIN_GAP_MS) {
      candidate.reasons.push('too_close_to_previous')
    }
    const point = cutPointOf(candidate)
    points.push(point)
    if (point.status === 'pending') previousAcceptedEndMs = point.cutEndMs
  }
  return points
}
