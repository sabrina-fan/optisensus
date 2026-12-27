import { randomUUID } from 'node:crypto'
import { requestDigestOf } from '../observability-digest.ts'
import { AccessError, accessFail } from '../access-policy.ts'
import type { ModelCapabilityView } from '../mp-005-views.ts'
import type { SpeechTranscriptionView } from '../mp-006-views.ts'
import { JmError } from './errors.ts'
import { callerOf, requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { restorePunctuation } from './punctuation.ts'
import { isTaskLocked } from './segments.ts'
import {
  advanceProgress,
  initialProgress,
  isActiveTranscription,
  mergeSpeechModelParameters,
  modelAvailabilityError,
  parsePunctuationPreviewBody,
  progressForRemote,
  remoteFailureMessage,
  totalSecondsOf,
  validatePreviewScript,
  type PunctuationPreviewRequest,
  type TranscribeInput,
} from './transcription-policy.ts'
import { errorCodeOf, errorMessageOfSafe, failTranscription } from './transcription-failure.ops.ts'
import { assertSpeechReceipt, syncActiveTranscription } from './transcription-sync.ops.ts'
import {
  benchmarkView,
  transcriptionView,
  type JmBenchmarkView,
  type JmTranscriptionView,
} from './transcription-views.ts'
import {
  JM_SPEECH_PURPOSE,
  type JmJsonObject,
  type JmTranscriptionProgressRecord,
  type JmTranscriptionRecord,
  type JmTranscriptionStatus,
} from './types.ts'

const TRANSCRIPTION_LOCKED_MESSAGE = '已有生成结果，请先点击“在当前任务重新制作”，再提取文案'

export type TranscriptionState = {
  transcription: JmTranscriptionView | null
  benchmark: JmBenchmarkView | null
}

function profileDigest({ provider, modelId, configVersion, parameters }: ModelCapabilityView) {
  return requestDigestOf({ provider, modelId, configVersion, parameters })
}

async function speechProfile(deps: JmOperationDeps, context: JmProjectContext, key: string | null) {
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_SPEECH_PURPOSE },
    deps.traceId,
  )
  const matches = profiles.filter((entry) => entry.profileKey === key && entry.purpose === JM_SPEECH_PURPOSE)
  return matches.length === 1 ? matches[0] : undefined
}

async function resolveSpeechModel(
  deps: JmOperationDeps,
  context: JmProjectContext,
  input: TranscribeInput,
): Promise<{ profileKey: string; parameters: JmJsonObject; digest: string }> {
  const profile = await speechProfile(deps, context, input.modelProfileKey)
  if (!profile) throw new JmError('JM_MODEL_NOT_FOUND', '所选语音模型不存在或尚未发布')
  const unavailable = modelAvailabilityError(profile)
  if (unavailable) throw unavailable
  const merged = mergeSpeechModelParameters(profile.parameters, input.modelParameters, {
    transcribeModel: input.transcribeModel,
    keywords: input.keywords,
    provider: profile.provider,
  })
  if (!merged.ok) throw new JmError('JM_MODEL_PARAMETERS_INVALID', merged.message, 'invalid_jm_input')
  return { profileKey: profile.profileKey, parameters: merged.value, digest: profileDigest(profile) }
}

async function transferGrantFor(
  deps: JmOperationDeps,
  context: JmProjectContext,
  versionId: string,
): Promise<{ url: string; expiresAt: string }> {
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
  return { url: grant.url, expiresAt: grant.expiresAt }
}

function statusAfterSubmit(view: SpeechTranscriptionView): JmTranscriptionStatus {
  if (view.status === 'succeeded') return 'saving'
  if (view.status === 'normalizing') return 'normalizing'
  if (view.status === 'transcribing') return 'transcribing'
  if (view.status === 'failed') return 'failed'
  return 'cancelled'
}

function progressAfterSubmit(
  view: SpeechTranscriptionView,
  previous: JmTranscriptionProgressRecord,
  now: Date,
): JmTranscriptionProgressRecord {
  if (view.status === 'succeeded') {
    return advanceProgress(previous, { stage: 'saving', now, totalSeconds: totalSecondsOf(view) })
  }
  return progressForRemote(view, now, previous)
}

// 旧记录使用未落库的随机键，不能为它们猜测新键。
const ATTEMPT_PREFIX = 'jmtx2_'

async function requiresLookup(deps: JmOperationDeps, context: JmProjectContext, row: JmTranscriptionRecord) {
  // 旧记录可还原原键和提交内容，但无法证明档案仍是原版本。
  if (!row.requestDigest || !row.profileDigest) return true
  try {
    const profile = await speechProfile(deps, context, row.profileKey)
    return (
      !profile || modelAvailabilityError(profile) !== null || profileDigest(profile) !== row.profileDigest
    )
  } catch (error) {
    if (error instanceof AccessError && [502, 503].includes(error.status)) return true
    throw error
  }
}

function canRecover(row: JmTranscriptionRecord, context: JmProjectContext) {
  return (
    row.status === 'queued' &&
    row.platformTranscriptionId === null &&
    row.createdByUserId === context.userId &&
    row.id.startsWith(ATTEMPT_PREFIX)
  )
}

async function requireTransferBenchmark(deps: JmOperationDeps, context: JmProjectContext, taskId: string) {
  const benchmark = await deps.store.latestBenchmark(taskId, context.scope)
  if (!benchmark || benchmark.platformVersionId === null || benchmark.sha256 === null) {
    throw new JmError('JM_BENCHMARK_REQUIRED', '请先上传对标视频')
  }
  return { benchmark, versionId: benchmark.platformVersionId, sha256: benchmark.sha256 }
}

async function submitSpeechRequest(
  deps: JmOperationDeps,
  context: JmProjectContext,
  row: JmTranscriptionRecord,
  initial: boolean,
  transfer: { benchmark: { byteSize: number }; versionId: string; sha256: string },
): Promise<SpeechTranscriptionView> {
  if (!row.profileKey) throw new JmError('JM_MODEL_NOT_FOUND', '转写模型不存在')
  const caller = callerOf(context)
  const readGrant = {
    objectVersion: transfer.versionId,
    sha256: transfer.sha256,
    byteSize: transfer.benchmark.byteSize,
  }
  const request = {
    idempotencyKey: `jm-${row.id.split(':')[0]}`,
    model: {
      purpose: JM_SPEECH_PURPOSE,
      profileKey: row.profileKey,
      parameters: row.parameters,
    },
  }
  if (!initial && (await requiresLookup(deps, context, row))) {
    return deps.speech.lookupTranscription(caller, { ...request, source: { readGrant } }, deps.traceId)
  }
  const grant = await transferGrantFor(deps, context, transfer.versionId)
  return deps.speech.submitTranscription(
    caller,
    { ...request, source: { readGrant: { ...readGrant, ...grant } } },
    deps.traceId,
    initial ? undefined : 'retry-original',
  )
}

function updateAfterSubmit(view: SpeechTranscriptionView, row: JmTranscriptionRecord, now: Date) {
  const progress = progressAfterSubmit(view, row.progress ?? initialProgress(now), now)
  const status = statusAfterSubmit(view)
  const error =
    view.status === 'failed'
      ? { code: view.error?.code ?? 'SPEECH_FAILED', message: remoteFailureMessage(view.error?.code) }
      : null
  return {
    status,
    platformTranscriptionId: view.transcriptionId,
    progress,
    ...(error === null ? {} : { error }),
    ...(status === 'failed' || status === 'cancelled' ? { completedAt: now.toISOString() } : {}),
  }
}

async function submitToSpeech(
  deps: JmOperationDeps,
  context: JmProjectContext,
  row: JmTranscriptionRecord,
  initial: boolean,
): Promise<JmTranscriptionRecord> {
  const transfer = await requireTransferBenchmark(deps, context, row.taskId)
  if (!row.id.endsWith(':' + transfer.benchmark.id)) {
    throw new JmError('JM_BENCHMARK_REQUIRED', '对标视频已变更，请重新确认')
  }
  let view: SpeechTranscriptionView
  try {
    view = await submitSpeechRequest(deps, context, row, initial, transfer)
  } catch (error) {
    // 只有首发明确被拒才能结束本次尝试，换签重放被拒不能否定原单。
    if (initial && error instanceof AccessError && [400, 403, 404].includes(error.status)) {
      await failTranscription(deps, context, row, {
        code: errorCodeOf(error),
        message: errorMessageOfSafe(error),
        now: deps.now(),
      })
    }
    throw error
  }
  assertSpeechReceipt(row, transfer.benchmark, view)
  const now = deps.now()
  return deps.store.updateTranscription({
    taskId: row.taskId,
    scope: context.scope,
    now,
    expectedStatus: row.status,
    expectedPlatformTranscriptionId: row.platformTranscriptionId,
    expectedUpdatedAt: row.updatedAt,
    ...updateAfterSubmit(view, row, now),
  })
}

async function retryTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  row: JmTranscriptionRecord,
  input: TranscribeInput,
): Promise<JmTranscriptionView> {
  const conflict = new JmError('JM_TRANSCRIPTION_ACTIVE', '已有转写任务进行中，请等待完成')
  if (
    !canRecover(row, context) ||
    row.profileKey !== input.modelProfileKey ||
    row.keywords !== input.keywords ||
    row.transcribeModel !== input.transcribeModel
  )
    throw conflict
  if (row.requestDigest !== null) {
    if (row.requestDigest !== requestDigestOf(input)) throw conflict
  } else {
    const { keywords: _keywords, transcribeModel: _model, ...parameters } = row.parameters
    if (requestDigestOf(parameters) !== requestDigestOf(input.modelParameters)) throw conflict
  }
  return transcriptionView(await submitToSpeech(deps, context, row, false))
}

export async function startTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: TranscribeInput,
): Promise<JmTranscriptionView> {
  const task = await requireTask(deps.store, taskId, context.scope)
  if (isTaskLocked(task)) throw new JmError('JM_TASK_LOCKED', TRANSCRIPTION_LOCKED_MESSAGE)
  const benchmark = await deps.store.latestBenchmark(taskId, context.scope)
  if (!benchmark || benchmark.platformVersionId === null) {
    throw new JmError('JM_BENCHMARK_REQUIRED', '请先上传对标视频')
  }
  const existing = await deps.store.transcriptionForTask(taskId, context.scope)
  if (existing && isActiveTranscription(existing.status)) {
    return retryTranscription(deps, context, existing, input)
  }
  const selection = await resolveSpeechModel(deps, context, input)
  const now = deps.now()
  const row = await deps.store.beginTranscription({
    id: `${ATTEMPT_PREFIX}${randomUUID()}:${benchmark.id}`,
    requestDigest: requestDigestOf(input),
    profileDigest: selection.digest,
    taskId,
    scope: context.scope,
    profileKey: selection.profileKey,
    modelParameters: selection.parameters,
    transcribeModel: input.transcribeModel,
    keywords: input.keywords,
    progress: initialProgress(now),
    createdByUserId: context.userId,
    now,
  })
  return transcriptionView(await submitToSpeech(deps, context, row, true))
}

export async function readTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  authorizeRecovery: () => Promise<void>,
): Promise<TranscriptionState> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const benchmark = await deps.store.latestBenchmark(taskId, context.scope)
  const row = await deps.store.transcriptionForTask(taskId, context.scope)
  if (!row) {
    return { transcription: null, benchmark: benchmark ? benchmarkView(benchmark) : null }
  }
  if (canRecover(row, context) && !isTaskLocked(task)) {
    await authorizeRecovery()
    const recovered = await submitToSpeech(deps, context, row, false)
    return {
      transcription: transcriptionView(recovered),
      benchmark: benchmark ? benchmarkView(benchmark) : null,
    }
  }
  const current =
    isActiveTranscription(row.status) && row.platformTranscriptionId !== null
      ? await syncActiveTranscription(deps, context, {
          row,
          benchmark,
          taskSpeed: task.speed,
          now: deps.now(),
        })
      : row
  return {
    transcription: transcriptionView(current),
    benchmark: benchmark ? benchmarkView(benchmark) : null,
  }
}

function punctuationRequestOrThrow(body: unknown): PunctuationPreviewRequest {
  const request = parsePunctuationPreviewBody(body)
  if (request.ok) return request.value
  throw new JmError(
    request.code ?? 'INVALID_JM_INPUT',
    request.message ?? '请求参数不合法',
    request.tampered ? 'identity_tampering' : 'invalid_jm_input',
  )
}

function previewSegments(
  row: JmTranscriptionRecord | null,
  script: string,
): { text: string; startMs: number | null; endMs: number | null }[] | undefined {
  if (!row || row.originalText !== script || row.segments.length === 0) return undefined
  return row.segments.map((segment) => ({
    text: segment.text,
    startMs: segment.beginMs,
    endMs: segment.endMs,
  }))
}

export async function previewPunctuation(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  body: unknown,
): Promise<{
  text: string
  changed: boolean
  note: string
  changes: JmTranscriptionRecord['punctuationChanges']
}> {
  const request = punctuationRequestOrThrow(body)
  const task = await requireTask(deps.store, taskId, context.scope)
  const script = validatePreviewScript(request.script ?? task.script)
  const row = await deps.store.transcriptionForTask(taskId, context.scope)
  const segments = previewSegments(row, script)
  const result = restorePunctuation(script, {
    ...(segments === undefined ? {} : { segments }),
    speed: task.speed,
  })
  return { text: result.text, changed: result.changed, note: result.note, changes: result.changes }
}
