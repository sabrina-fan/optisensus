import { isDeepStrictEqual } from 'node:util'
import { JmError } from './errors.ts'
import { normalizeModelParameters } from './model-params.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import type { ReviewInput } from './speech-review.ts'
import { modelAvailabilityError } from './transcription-policy.ts'
import { JM_SPEECH_ANALYZE_PURPOSE, type JmSegmentReviewRecord } from './segment-types.ts'
import { JM_SPEECH_PURPOSE, type JmJsonObject } from './types.ts'

export type PendingStage = 'interrupted' | 'transcription' | 'analysis' | 'awaitingAnalysis'
type ModelBinding = { profileKey: string; parameters: JmJsonObject; unavailable: JmError | null }
// 数据库要求非空字符串。斜线不属于中台档案键字符集，避免与任何已发布档案碰撞。
export const LOCAL_SILENCE = 'local/ffmpeg'
export type ReviewModelPair = { transcription: ModelBinding; analysis: ModelBinding | null }

async function resolveTranscriptionModel(
  deps: JmOperationDeps,
  context: JmProjectContext,
  input: ReviewInput,
  fileProfile: string | undefined,
): Promise<ModelBinding> {
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_SPEECH_PURPOSE },
    deps.traceId,
  )
  const profile = profiles.find((entry) => entry.profileKey === input.modelProfileKey)
  if (!profile || profile.purpose !== JM_SPEECH_PURPOSE)
    throw new JmError('JM_MODEL_NOT_FOUND', '所选语音模型不存在或尚未发布')
  if (
    fileProfile !== undefined &&
    (profile.profileKey !== fileProfile ||
      profile.provider !== 'bailian' ||
      !profile.capabilities.includes('audio.transcribe'))
  )
    throw new JmError('JM_MODEL_NOT_FOUND', '请选择已授权的百炼文件转写档案')
  const unavailable = modelAvailabilityError(profile)
  const normalized = normalizeModelParameters(profile.parameters, input.modelParameters)
  if (!normalized.ok) {
    throw new JmError('JM_MODEL_PARAMETERS_INVALID', normalized.message, 'invalid_jm_input')
  }
  return { profileKey: profile.profileKey, parameters: normalized.value, unavailable }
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
  const normalized = normalizeModelParameters(profile.parameters, {})
  if (!normalized.ok) {
    throw new JmError('JM_MODEL_PARAMETERS_INVALID', normalized.message, 'invalid_jm_input')
  }
  return { profileKey: profile.profileKey, parameters: normalized.value, unavailable }
}

export type ReviewOrders = { transcription: string; analysis: string }
type Recovery = { latest: JmSegmentReviewRecord; orders: ReviewOrders; resume: PendingStage }

function previousAttempt(review?: JmSegmentReviewRecord): Recovery | null {
  if (!review?.check) return null
  const {
    pending_speech: resume,
    speech_review_id: transcription,
    analysis_review_id: previousAnalysis,
  } = review.check
  const analysis = review.analysisProfileKey === LOCAL_SILENCE ? transcription : previousAnalysis
  if (typeof transcription !== 'string' || typeof analysis !== 'string') return null
  if (
    resume === 'transcription' ||
    resume === 'analysis' ||
    resume === 'awaitingAnalysis' ||
    resume === 'interrupted'
  )
    return { orders: { transcription, analysis }, resume, latest: review }
  return null
}

function unverifiedLegacy(row: JmSegmentReviewRecord) {
  return !row.id.startsWith('jmrv_v2_') && !row.check?.assessment_version
}

function requiresAnalysis(stage?: PendingStage) {
  return stage === 'awaitingAnalysis' && process.env.OPTISENSUS_FILE_ASR_PROFILE === undefined
}

export function recoveryStatus(row: JmSegmentReviewRecord | undefined, userId: string) {
  if (!row || row.status === 'passed') return null
  const stage = previousAttempt(row)?.resume
  if (!stage && unverifiedLegacy(row)) return 'unverified'
  if (!stage && row.status === 'review') return null
  if (row.createdByUserId !== userId) return 'foreign'
  if (requiresAnalysis(stage)) return 'analysisRequired'
  return 'pending'
}

function selection(row: JmSegmentReviewRecord) {
  return {
    transcription: { profileKey: row.profileKey, parameters: row.modelParameters },
    analysis: { profileKey: row.analysisProfileKey, parameters: row.analysisParameters },
  }
}

// 已明确失败的分析允许人工重开，成功转写始终沿用原键。
export function reviewOrders(
  reviewId: string,
  orders: ReviewOrders | undefined,
  resume: PendingStage | null,
): ReviewOrders {
  if (!orders) return { transcription: reviewId, analysis: reviewId }
  return resume === 'awaitingAnalysis' ? { ...orders, analysis: reviewId } : orders
}

function sameOrderSelection(latest: JmSegmentReviewRecord, original: JmSegmentReviewRecord) {
  // 旧转写找回后切到本地静音，进程若再次中断，仍沿用最初的转写键。
  if (latest.analysisProfileKey === LOCAL_SILENCE)
    return isDeepStrictEqual(selection(latest).transcription, selection(original).transcription)
  return isDeepStrictEqual(selection(latest), selection(original))
}

function recoveryOf(history: JmSegmentReviewRecord[]) {
  const latest = history.at(-1)
  if (latest?.status !== 'reviewing') return previousAttempt(latest)
  // 原进程没能写回阶段。只按同一片段版本、用户和参数下的持久化复核号找回。
  const prior = previousAttempt(history.at(-2))
  const matching = prior && sameOrderSelection(latest, prior.latest) ? prior : null
  const orders = reviewOrders(latest.id, matching?.orders, matching?.resume ?? null)
  return { latest, orders, resume: 'interrupted' as const }
}

function modelRequest({ profileKey, parameters }: ModelBinding) {
  return { profileKey, parameters }
}

function requestedRecovery(history: JmSegmentReviewRecord[], input: ReviewInput) {
  const recovery = recoveryOf(history)
  if (input.resumeReviewId && recovery?.latest.id !== input.resumeReviewId)
    throw new JmError('JM_TASK_CONFLICT', '原复核单与当前片段不符，请刷新核对。')
  if (input.resumeReviewId && Boolean(input.retryAnalysis) !== requiresAnalysis(recovery?.resume))
    throw new JmError('JM_TASK_CONFLICT', '分析状态已变化，请刷新核对后再确认提交。')
  return recovery
}

// 只查原单时使用签发时的档案与参数，避免新发布的默认值或撤权改变查单身份。
function savedReviewModels(recovery: Recovery, input: ReviewInput) {
  const { latest, resume } = recovery
  if (
    input.modelProfileKey !== latest.profileKey ||
    (input.analysisProfileKey && input.analysisProfileKey !== latest.analysisProfileKey) ||
    Object.entries(input.modelParameters).some(([k, v]) => !isDeepStrictEqual(v, latest.modelParameters[k]))
  )
    throw new JmError('JM_TASK_CONFLICT', '原模型参数已变化，请核对原单。')
  const saved = selection(latest)
  const lookupAnalysis =
    latest.analysisProfileKey !== LOCAL_SILENCE && (resume === 'analysis' || resume === 'interrupted')
  const models: ReviewModelPair = {
    transcription: { ...saved.transcription, unavailable: null },
    analysis: lookupAnalysis ? { ...saved.analysis, unavailable: null } : null,
  }
  return { models, ...recovery, lookupOnly: true }
}

export async function resolveReviewModels(
  deps: JmOperationDeps,
  context: JmProjectContext,
  input: ReviewInput,
  history: JmSegmentReviewRecord[],
) {
  const recovery = requestedRecovery(history, input)
  const fileProfile = process.env.OPTISENSUS_FILE_ASR_PROFILE
  if (recovery && (fileProfile !== undefined || recovery.latest.analysisProfileKey === LOCAL_SILENCE))
    return savedReviewModels(recovery, input)
  const transcription = await resolveTranscriptionModel(deps, context, input, fileProfile)
  if (fileProfile !== undefined) {
    if (transcription.unavailable) throw transcription.unavailable
    return {
      models: { transcription, analysis: null },
      latest: undefined,
      orders: undefined,
      resume: null,
      lookupOnly: false,
    }
  }
  return legacyReviewModels(deps, context, input, transcription, recovery)
}

async function legacyReviewModels(
  deps: JmOperationDeps,
  context: JmProjectContext,
  input: ReviewInput,
  transcription: ModelBinding,
  recovery: Recovery | null,
) {
  const analysis = await resolveAnalysisModel(
    deps,
    context,
    input.analysisProfileKey ?? recovery?.latest.analysisProfileKey ?? null,
  )
  const models = { transcription, analysis }
  const request = { transcription: modelRequest(transcription), analysis: modelRequest(analysis) }
  if (recovery && isDeepStrictEqual(selection(recovery.latest), request))
    return {
      models,
      ...recovery,
      lookupOnly: Boolean(input.resumeReviewId) && recovery.resume !== 'awaitingAnalysis',
    }
  if (recovery) throw new JmError('JM_TASK_CONFLICT', '原模型参数已变化，未重新提交，请核对原单。')
  if (transcription.unavailable) throw transcription.unavailable
  if (analysis.unavailable) throw analysis.unavailable
  return { models, latest: undefined, orders: undefined, resume: null, lookupOnly: false }
}
