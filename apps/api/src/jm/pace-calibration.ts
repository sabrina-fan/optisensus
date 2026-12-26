import type { SpeechAnalysisView } from '../mp-006-analysis-views.ts'
import { roundHalfEven } from './balanced-segments.ts'
import { JmError } from './errors.ts'
import type { JmPaceAnalysis, JmPaceProfile } from './types.ts'

export const JM_SPEECH_ANALYSIS_PROFILE = 'analysis-default'
export const JM_PACE_MODEL_PARAMETERS = { language_hints: ['zh'] }
export const JM_PACE_NORMALIZATION: { sampleRate: number; channels: 1 } = {
  sampleRate: 16000,
  channels: 1,
}
export const JM_PACE_ANALYSIS = {
  silence: {
    noiseDb: -40,
    minDurationMs: 1500,
  },
}
const JM_PACE_MIN_RATE = 2.5
const JM_PACE_MAX_RATE = 7
const JM_PACE_MIN_CHARACTERS = 15

export type PaceKeyMeasurement = {
  readonly id: string
  readonly analysisId: string | null
}

export function paceIdempotencyKey(
  taskId: string,
  taskVersion: number,
  voiceSha256: string,
  measurements: readonly PaceKeyMeasurement[],
  policyFingerprint?: string,
): string {
  const knownAnalysis = measurements.find((measurement) => measurement.analysisId !== null)
  const anchor = knownAnalysis?.id ?? 'initial'
  const key = `jm_pace_${taskId}_v${taskVersion}_${voiceSha256.slice(0, 12)}_${anchor}`
  return policyFingerprint === undefined ? key : `${key}_${policyFingerprint.slice(0, 16)}`
}

const noVoiceMessage = '未检测到有效人声，请上传包含清晰口播的音色样本后再测量语速'
const shortMessage = '清晰口播太短，请提供至少一句完整口播后再测量语速'
const unreliableMessage = '无法可靠估算参考语速，请试听后调整语速或更换更清晰的音色样本'
const incompleteMessage = '语音分析尚未完成，请稍后重试参考语速测量'
const failedMessage = '语音分析未完成，请稍后重试参考语速测量'

function paceFailure(
  code: 'JM_NO_VALID_VOICE' | 'JM_PACE_UNRELIABLE' | 'JM_PACE_MEASURE_FAILED',
  message: string,
): never {
  throw new JmError(code, message)
}

function reviewFailure(view: SpeechAnalysisView): void {
  const evidence = view.analysis
  if (!evidence) return
  const reasons = evidence.review.reasons
  if (
    reasons.includes('no_valid_voice') ||
    evidence.voice.totalMs === 0 ||
    evidence.localVoice.totalMs === 0
  ) {
    paceFailure('JM_NO_VALID_VOICE', noVoiceMessage)
  }
  if (
    reasons.includes('insufficient_spoken_characters') ||
    evidence.speechRate.spokenCharacters < JM_PACE_MIN_CHARACTERS
  ) {
    paceFailure('JM_NO_VALID_VOICE', shortMessage)
  }
  if (evidence.review.required) paceFailure('JM_PACE_UNRELIABLE', unreliableMessage)
}

function succeededEvidence(view: SpeechAnalysisView): NonNullable<SpeechAnalysisView['analysis']> {
  if (view.status === 'failed' || view.status === 'cancelled') {
    paceFailure('JM_PACE_MEASURE_FAILED', failedMessage)
  }
  if (view.status !== 'succeeded' || view.analysis === null) {
    paceFailure('JM_PACE_MEASURE_FAILED', incompleteMessage)
  }
  return view.analysis
}

function validRate(
  rate: number | null,
  effectiveMs: number | null,
): { rate: number; effectiveMs: number } | null {
  if (rate === null || effectiveMs === null) return null
  if (!Number.isFinite(rate) || !Number.isFinite(effectiveMs)) return null
  if (rate < JM_PACE_MIN_RATE || rate > JM_PACE_MAX_RATE) return null
  return { rate, effectiveMs }
}

function requireEvidence(view: SpeechAnalysisView) {
  const evidence = succeededEvidence(view)
  reviewFailure(view)
  // MP-006 的展示值可能已舍入。原版先用有效时长检查范围，再保留两位。
  const { value, effectiveMs, spokenCharacters } = evidence.speechRate
  const numbers = validRate(value, effectiveMs)
  if (numbers === null) paceFailure('JM_PACE_UNRELIABLE', unreliableMessage)
  const rawRate = (spokenCharacters * 1000) / numbers.effectiveMs
  if (!validRate(rawRate, numbers.effectiveMs)) paceFailure('JM_PACE_UNRELIABLE', unreliableMessage)
  return { evidence, rate: rawRate, effectiveMs: numbers.effectiveMs }
}

export function buildPaceProfile(view: SpeechAnalysisView): JmPaceProfile {
  const { evidence, rate, effectiveMs } = requireEvidence(view)
  return {
    speed: roundHalfEven(rate, 2),
    sample_seconds: roundHalfEven(effectiveMs / 1000, 2),
    spoken_characters: evidence.speechRate.spokenCharacters,
    source: '参考音频自然语速',
    note: '已排除明显长停顿；参考音频内容不作为台词',
    analysis_id: view.analysisId,
    profile_key: view.profileKey,
  }
}

export function buildPaceSnapshot(view: SpeechAnalysisView): JmPaceAnalysis {
  const { evidence } = requireEvidence(view)
  return {
    analysis_id: view.analysisId,
    profile_key: view.profileKey,
    evidence: JSON.parse(JSON.stringify(evidence)) as JmPaceAnalysis['evidence'],
  }
}
