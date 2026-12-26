import { randomUUID } from 'node:crypto'
import { AccessError, accessFail } from '../access-policy.ts'
import type { SpeechAnalysisView } from '../mp-006-analysis-views.ts'
import { JmError } from './errors.ts'
import { normalizeModelParameters } from './model-params.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { downloadVersionBytes, decodePcm } from './review-media.ts'
import { segmentTextOf, versionPromptOf } from './segment-state.ts'
import {
  JM_REVIEW_POLICY,
  assessSpeech,
  jmSilenceSettingsOf,
  openingActivitySecondsOf,
  validateJmSilenceEcho,
  type ReviewInput,
  type SpeechAssessment,
} from './speech-review.ts'
import { pitchNotice, voicedPitch } from './speech-pitch.ts'
import { modelAvailabilityError, remoteFailureMessage } from './transcription-policy.ts'
import { JM_SPEECH_ANALYZE_PURPOSE } from './segment-types.ts'
import type { JmSegmentReviewRecord, JmSegmentVersionRecord } from './segment-types.ts'
import { JM_SPEECH_PURPOSE, type JmJsonObject, type JmTaskRecord } from './types.ts'

const POLL_ATTEMPTS = 60
const POLL_INTERVAL_MS = 25
const MAX_VOICE_SECONDS = 36

type ModelBinding = { profileKey: string; parameters: JmJsonObject }
export type ReviewModelPair = { transcription: ModelBinding; analysis: ModelBinding }

export type ReviewOutcome = {
  status: 'passed' | 'review'
  check: JmJsonObject
}

type ReviewProgress = {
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
  sourceGrant: { url: string; expiresAt: string }
  progress: ReviewProgress
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function resolveTranscriptionModel(
  deps: JmOperationDeps,
  context: JmProjectContext,
  input: ReviewInput,
): Promise<ModelBinding> {
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_SPEECH_PURPOSE },
    deps.traceId,
  )
  const profile = profiles.find((entry) => entry.profileKey === input.modelProfileKey)
  if (!profile) throw new JmError('JM_MODEL_NOT_FOUND', '所选语音模型不存在或尚未发布')
  const unavailable = modelAvailabilityError(profile)
  if (unavailable) throw unavailable
  const normalized = normalizeModelParameters(profile.parameters, input.modelParameters)
  if (!normalized.ok) {
    throw new JmError('JM_MODEL_PARAMETERS_INVALID', normalized.message, 'invalid_jm_input')
  }
  return { profileKey: profile.profileKey, parameters: normalized.value }
}

async function resolveAnalysisModel(
  deps: JmOperationDeps,
  context: JmProjectContext,
  analysisProfileKey: string | null,
): Promise<ModelBinding> {
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_SPEECH_ANALYZE_PURPOSE },
    deps.traceId,
  )
  const profile =
    analysisProfileKey === null
      ? profiles.find((entry) => modelAvailabilityError(entry) === null)
      : profiles.find((entry) => entry.profileKey === analysisProfileKey)
  if (!profile) {
    throw new JmError(
      'JM_MODEL_NOT_FOUND',
      analysisProfileKey === null ? '没有可用的语音分析模型' : '所选语音分析模型不存在或尚未发布',
    )
  }
  const unavailable = modelAvailabilityError(profile)
  if (unavailable) throw unavailable
  const normalized = normalizeModelParameters(profile.parameters, {})
  if (!normalized.ok) {
    throw new JmError('JM_MODEL_PARAMETERS_INVALID', normalized.message, 'invalid_jm_input')
  }
  return { profileKey: profile.profileKey, parameters: normalized.value }
}

export async function resolveReviewModels(
  deps: JmOperationDeps,
  context: JmProjectContext,
  input: ReviewInput,
): Promise<ReviewModelPair> {
  const transcription = await resolveTranscriptionModel(deps, context, input)
  const analysis = await resolveAnalysisModel(deps, context, input.analysisProfileKey)
  return { transcription, analysis }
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

function sourceOf(input: ReviewExecution): {
  readGrant: {
    url: string
    expiresAt: string
    sha256: string
    byteSize: number
    objectVersion: string
  }
} {
  return {
    readGrant: {
      url: input.sourceGrant.url,
      expiresAt: input.sourceGrant.expiresAt,
      sha256: input.activeVersion.sha256,
      byteSize: input.activeVersion.byteSize,
      objectVersion: input.activeVersion.platformVersionId,
    },
  }
}

async function waitTranscription(
  input: ReviewExecution,
  submitted: Awaited<ReturnType<JmOperationDeps['speech']['submitTranscription']>>,
) {
  let view = submitted
  for (let attempt = 0; attempt <= POLL_ATTEMPTS; attempt += 1) {
    if (view.status === 'succeeded') return view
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
    if (view.status === 'failed') throw new Error(remoteFailureMessage(view.error?.code))
    if (view.status === 'cancelled') throw new Error('语音分析已取消')
    if (attempt === POLL_ATTEMPTS) throw new Error('语音分析超时，请稍后重试')
    await sleep(POLL_INTERVAL_MS)
    view = await input.deps.speech.getAnalysis(callerOf(input.context), view.analysisId, input.deps.traceId)
  }
  return view
}

async function runTranscription(
  input: ReviewExecution,
): Promise<Awaited<ReturnType<typeof waitTranscription>>> {
  const submitted = await input.deps.speech.submitTranscription(
    callerOf(input.context),
    {
      idempotencyKey: `jm-review-tx-${randomUUID()}`,
      source: sourceOf(input),
      model: {
        purpose: JM_SPEECH_PURPOSE,
        profileKey: input.models.transcription.profileKey,
        parameters: input.models.transcription.parameters,
      },
    },
    input.deps.traceId,
  )
  input.progress.transcriptionId = submitted.transcriptionId
  const transcription = await waitTranscription(input, submitted)
  input.progress.transcriptionId = transcription.transcriptionId
  return transcription
}

async function runAnalysis(input: ReviewExecution): Promise<SpeechAnalysisView> {
  const submitted = await input.deps.speech.submitAnalysis(
    callerOf(input.context),
    {
      idempotencyKey: `jm-review-an-${randomUUID()}`,
      source: sourceOf(input),
      model: {
        purpose: JM_SPEECH_ANALYZE_PURPOSE,
        profileKey: input.models.analysis.profileKey,
        parameters: input.models.analysis.parameters,
      },
      analysis: {
        silence: {
          noiseDb: JM_REVIEW_POLICY.silence.noiseDb,
          minDurationMs: JM_REVIEW_POLICY.silence.minDurationMs,
        },
      },
    },
    input.deps.traceId,
  )
  input.progress.analysisId = submitted.analysisId
  const analysis = await waitAnalysis(input, submitted)
  input.progress.analysisId = analysis.analysisId
  return analysis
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
  analysis: SpeechAnalysisView
}

async function evaluateClip(input: ClipEvaluation): Promise<ReviewOutcome> {
  const silence = validatedSilence(input.analysis)
  const clipBytes = await downloadVersionBytes(
    input.deps.platform,
    callerOf(input.context),
    input.activeVersion.platformVersionId,
    {
      sha256: input.activeVersion.sha256,
      byteSize: input.activeVersion.byteSize,
    },
  )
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

export function failureOutcome(error: unknown): ReviewOutcome {
  return {
    status: 'review',
    check: {
      status: 'review',
      reasons: [`本地口播检查未完成，请试听确认：${failureMessageOf(error)}`],
    },
  }
}
