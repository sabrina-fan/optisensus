import { detectSilence } from '../render/detect-silence.ts'
import type { ReviewModelPair, PendingStage, ReviewOrders } from './segment-review-models.ts'
import { AccessError, accessFail } from '../access-policy.ts'
import type { SpeechAnalysisView } from '../mp-006-analysis-views.ts'
import { reservationDenied, reservedAnalysis } from './pace-review-orders.ts'
import { JmError } from './errors.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { downloadVersionBytes, decodePcm } from './review-media.ts'
import { segmentTextOf, versionPromptOf } from './segment-state.ts'
import {
  JM_REVIEW_POLICY,
  assessSpeech,
  jmSilenceSettingsOf,
  openingActivitySecondsOf,
  validateJmSilenceEcho,
  type SpeechAssessment,
} from './speech-review.ts'
import { pitchNotice, voicedPitch } from './speech-pitch.ts'
import { remoteFailureMessage } from './transcription-policy.ts'
import { JM_SPEECH_ANALYZE_PURPOSE } from './segment-types.ts'
import type { JmSegmentReviewRecord, JmSegmentVersionRecord } from './segment-types.ts'
import { JM_SPEECH_PURPOSE, type JmJsonObject, type JmTaskRecord } from './types.ts'

const POLL_ATTEMPTS = 60
const POLL_INTERVAL_MS = 25
const MAX_VOICE_SECONDS = 36

export type ReviewOutcome = {
  status: 'passed' | 'review'
  check: JmJsonObject
}

type ReviewProgress = {
  pending: PendingStage | null
  transcriptionId: string | null
  analysisId: string | null
}

export type ReviewExecution = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  segmentIndex: number
  activeVersion: JmSegmentVersionRecord
  versions: readonly JmSegmentVersionRecord[]
  reviews: readonly JmSegmentReviewRecord[]
  models: ReviewModelPair
  lookupOnly: boolean
  orders: ReviewOrders
  resume: PendingStage | null
  sourceGrant: { url: string; expiresAt: string } | null
  progress: ReviewProgress
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function transferGrant(
  deps: JmOperationDeps,
  context: JmProjectContext,
  versionId: string,
): Promise<{ url: string; expiresAt: string; versionId: string }> {
  const grant = await deps.platform.issueReadGrant(callerOf(context), versionId, 'transfer')
  const valid =
    grant.versionId === versionId &&
    grant.purpose === 'transfer' &&
    grant.method === 'GET' &&
    grant.url.length > 0 &&
    Number.isFinite(Date.parse(grant.expiresAt))
  if (!valid) {
    accessFail('PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试', 502, 'platform_grant_mismatch')
  }
  return { url: grant.url, expiresAt: grant.expiresAt, versionId: grant.versionId }
}

function sourceOf({ activeVersion }: ReviewExecution) {
  return {
    readGrant: {
      sha256: activeVersion.sha256,
      byteSize: activeVersion.byteSize,
      objectVersion: activeVersion.platformVersionId,
    },
  }
}

async function submitSource(input: ReviewExecution) {
  const { url, expiresAt } =
    input.sourceGrant ??
    (await transferGrant(input.deps, input.context, input.activeVersion.platformVersionId))
  return { readGrant: { ...sourceOf(input).readGrant, url, expiresAt } }
}

async function waitTranscription(
  input: ReviewExecution,
  submitted: Awaited<ReturnType<JmOperationDeps['speech']['submitTranscription']>>,
) {
  let view = submitted
  for (let attempt = 0; attempt <= POLL_ATTEMPTS; attempt += 1) {
    if (view.status === 'succeeded') return view
    if (view.status === 'failed' || view.status === 'cancelled') input.progress.pending = null
    if (view.status === 'failed') throw new Error(remoteFailureMessage(view.error?.code))
    if (view.status === 'cancelled') throw new Error('语音转写已取消')
    if (attempt === POLL_ATTEMPTS) throw new Error('语音转写超时，请稍后重试')
    await sleep(POLL_INTERVAL_MS)
    view = await input.deps.speech.getTranscription(
      callerOf(input.context),
      view.transcriptionId,
      input.deps.traceId,
    )
  }
  return view
}

async function waitAnalysis(
  input: ReviewExecution,
  submitted: SpeechAnalysisView,
): Promise<SpeechAnalysisView> {
  let view = submitted
  for (let attempt = 0; attempt <= POLL_ATTEMPTS; attempt += 1) {
    if (view.status === 'succeeded') return view
    if (view.status === 'failed' || view.status === 'cancelled') input.progress.pending = 'awaitingAnalysis'
    if (view.status === 'failed') throw new Error(remoteFailureMessage(view.error?.code))
    if (view.status === 'cancelled') throw new Error('语音分析已取消')
    if (attempt === POLL_ATTEMPTS) throw new Error('语音分析超时，请稍后重试')
    await sleep(POLL_INTERVAL_MS)
    view = await input.deps.speech.getAnalysis(callerOf(input.context), view.analysisId, input.deps.traceId)
  }
  return view
}

async function runTranscription(input: ReviewExecution) {
  const { deps, context, models, progress, orders, resume } = input
  const request = {
    idempotencyKey: `jm-review-tx-${orders.transcription}`,
    source: sourceOf(input),
    model: {
      purpose: JM_SPEECH_PURPOSE,
      profileKey: models.transcription.profileKey,
      parameters: models.transcription.parameters,
    },
  }
  const caller = callerOf(context)
  progress.pending = resume ?? 'transcription'
  const submitted = resume
    ? await deps.speech.lookupTranscription(caller, request, deps.traceId)
    : await deps.speech.submitTranscription(
        caller,
        { ...request, source: await submitSource(input) },
        deps.traceId,
      )
  progress.transcriptionId = submitted.transcriptionId
  return waitTranscription(input, submitted)
}

function missingInterruptedAnalysis({ resume, lookupOnly }: ReviewExecution, error: unknown) {
  return (
    !lookupOnly &&
    resume === 'interrupted' &&
    error instanceof AccessError &&
    error.code === 'SPEECH_ANALYSIS_NOT_FOUND'
  )
}

async function runAnalysis(input: ReviewExecution) {
  const { deps, context, models, progress, orders, resume } = input
  if (!models.analysis) return null
  const request = {
    idempotencyKey: `jm-review-an-${orders.analysis}`,
    source: sourceOf(input),
    model: {
      purpose: JM_SPEECH_ANALYZE_PURPOSE,
      profileKey: models.analysis.profileKey,
      parameters: models.analysis.parameters,
    },
    analysis: {
      silence: {
        noiseDb: JM_REVIEW_POLICY.silence.noiseDb,
        minDurationMs: JM_REVIEW_POLICY.silence.minDurationMs,
      },
    },
  }
  let submitted: SpeechAnalysisView | undefined
  const caller = callerOf(context)
  if (resume === 'analysis' || resume === 'interrupted') {
    try {
      submitted = await deps.speech.lookupAnalysis(caller, request, deps.traceId)
    } catch (error) {
      // 只有中断时无法确定第二步是否已经签发，明确查无分析单才继续原流程。
      if (!missingInterruptedAnalysis(input, error)) throw error
      if (await reservedAnalysis(deps, context, request.idempotencyKey)) throw error
    }
  }
  if (!submitted) {
    progress.pending = 'awaitingAnalysis'
    progress.analysisId = null
    if (input.lookupOnly) throw new Error('转写已找回，尚需手动提交分析。')
    if (models.analysis.unavailable) throw models.analysis.unavailable
    const source = await submitSource(input)
    progress.pending = 'analysis'
    submitted = await deps.speech.submitAnalysis(caller, { ...request, source }, deps.traceId)
  }
  progress.analysisId = submitted.analysisId
  const result = await waitAnalysis(input, submitted)
  progress.pending = null
  return result
}

function heardTextOf(timeline: { sentences: readonly { text: string }[]; text: string } | null): string {
  if (!timeline) return ''
  if (timeline.sentences.length > 0) return timeline.sentences.map((sentence) => sentence.text).join('')
  return timeline.text
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function latestCompletedCheck(
  versions: readonly JmSegmentVersionRecord[],
  reviews: readonly JmSegmentReviewRecord[],
  segmentIndex: number,
): JmJsonObject | null {
  const active = versions.find((version) => version.segmentIndex === segmentIndex && version.isActive)
  if (!active) return null
  const completed = reviews
    .filter(
      (review) =>
        review.versionId === active.id && (review.status === 'passed' || review.status === 'review'),
    )
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
  const latest = completed[completed.length - 1]
  return latest?.check ?? null
}

async function measureReferencePitch(
  deps: JmOperationDeps,
  context: JmProjectContext,
  voice: { platformVersionId: string; sha256: string; byteSize: number },
): Promise<number | null> {
  const bytes = await downloadVersionBytes(deps.platform, callerOf(context), voice.platformVersionId, {
    sha256: voice.sha256,
    byteSize: voice.byteSize,
  })
  const pcm = await decodePcm(bytes, { kind: 'voice', maxSeconds: MAX_VOICE_SECONDS })
  return voicedPitch(pcm, 16000)
}

type PitchNoticeInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  segmentIndex: number
  median: number | null
  check: JmJsonObject
  versions: readonly JmSegmentVersionRecord[]
  reviews: readonly JmSegmentReviewRecord[]
}

async function applyPitchNotice(input: PitchNoticeInput): Promise<JmJsonObject> {
  if (input.median === null) return input.check
  const media = await input.deps.store.taskMediaFor(input.task.id, input.context.scope)
  const voice = media.find((entry) => entry.role === 'voice')
  if (!voice) return input.check
  try {
    const firstCheck = latestCompletedCheck(input.versions, input.reviews, 0)
    let reference = numberOrNull(firstCheck?.reference_pitch_hz)
    if (reference === null) {
      reference = await measureReferencePitch(input.deps, input.context, voice)
    }
    const first = input.segmentIndex > 0 ? numberOrNull(firstCheck?.median_pitch_hz) : null
    return {
      ...input.check,
      reference_pitch_hz: reference,
      voice_notice: pitchNotice(input.median, reference, first),
    }
  } catch {
    return { ...input.check, voice_notice: '本次未能测量参考音区，可播放片段与音色对比。' }
  }
}

function validatedSilence(analysis: SpeechAnalysisView) {
  const evidence = analysis.analysis
  if (!evidence) throw new Error('语音分析结果缺少证据')
  if (!validateJmSilenceEcho(analysis.analysisOptions.silence)) {
    throw new Error('语音分析静音阈值与 JM 配置不一致')
  }
  const silence = jmSilenceSettingsOf({ silence: evidence.silence })
  if (silence === null) throw new Error('语音分析静音阈值与 JM 配置不一致')
  return silence
}

function baseCheckOf(assessment: SpeechAssessment, median: number | null): JmJsonObject {
  return {
    status: assessment.status,
    coverage: assessment.coverage,
    tail_coverage: assessment.tail_coverage,
    silences: assessment.silences,
    reasons: assessment.reasons,
    recognized_text: assessment.recognized_text,
    normalized_text: assessment.normalized_text,
    missed_words: assessment.missed_words,
    assessment_version: assessment.assessment_version,
    opening_activity_seconds: assessment.opening_activity_seconds,
    duration: assessment.duration,
    note: assessment.note,
    median_pitch_hz: median,
  }
}

type ClipEvaluation = ReviewExecution & {
  transcription: Awaited<ReturnType<typeof waitTranscription>>
  analysis: SpeechAnalysisView | null
}

async function evaluateClip(input: ClipEvaluation): Promise<ReviewOutcome> {
  const remote = input.analysis && validatedSilence(input.analysis)
  // 回执验证通过后，下载或解码失败只需查已有的远端回执。
  input.progress.pending = input.analysis ? 'analysis' : 'transcription'
  const clipBytes = await downloadVersionBytes(
    input.deps.platform,
    callerOf(input.context),
    input.activeVersion.platformVersionId,
    {
      sha256: input.activeVersion.sha256,
      byteSize: input.activeVersion.byteSize,
    },
  )
  const silence = remote ?? (await detectSilence(clipBytes, JM_REVIEW_POLICY.silence))
  const pcm = await decodePcm(clipBytes, { kind: 'clip' })
  const duration = pcm.length / 16000
  const median = voicedPitch(pcm, 16000)
  const segment = input.task.segments[input.segmentIndex]!
  const heard = heardTextOf(input.transcription.timeline)
  const silences = silence.intervals.map(
    (interval) => [interval.beginMs / 1000, interval.endMs / 1000] as [number, number],
  )
  const assessment = assessSpeech(
    segmentTextOf(segment),
    heard,
    duration,
    silences,
    openingActivitySecondsOf(versionPromptOf(input.task.generationState, input.activeVersion)),
  )
  const check = await applyPitchNotice({
    deps: input.deps,
    context: input.context,
    task: input.task,
    segmentIndex: input.segmentIndex,
    median,
    check: baseCheckOf(assessment, median),
    versions: input.versions,
    reviews: input.reviews,
  })
  input.progress.pending = null
  return { status: assessment.status, check }
}

export async function executeReview(input: ReviewExecution): Promise<ReviewOutcome> {
  const transcription = await runTranscription(input)
  const analysis = await runAnalysis(input)
  return evaluateClip({ ...input, transcription, analysis })
}

function failureMessageOf(error: unknown): string {
  if (error instanceof JmError) return error.message
  if (error instanceof AccessError) return error.message
  if (error instanceof Error && error.message.length > 0) return error.message
  return '未知错误'
}

export function failureOutcome(
  error: unknown,
  { progress, orders, models, lookupOnly }: ReviewExecution,
): ReviewOutcome {
  if (!lookupOnly && reservationDenied(error)) {
    progress.pending = progress.transcriptionId ? 'awaitingAnalysis' : null
  }
  return {
    status: 'review',
    check: {
      status: 'review',
      ...(progress.pending && {
        pending_speech: progress.pending,
        speech_review_id: orders.transcription,
        ...(models.analysis && { analysis_review_id: orders.analysis }),
      }),
      reasons: [`本地口播检查未完成，请试听确认：${failureMessageOf(error)}`],
    },
  }
}
