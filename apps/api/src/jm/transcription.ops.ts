import { randomUUID } from 'node:crypto'
import { accessFail } from '../access-policy.ts'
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
import { syncActiveTranscription } from './transcription-sync.ops.ts'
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

async function resolveSpeechModel(
  deps: JmOperationDeps,
  context: JmProjectContext,
  input: TranscribeInput,
): Promise<{ profileKey: string; parameters: JmJsonObject }> {
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_SPEECH_PURPOSE },
    deps.traceId,
  )
  const profile = profiles.find((entry) => entry.profileKey === input.modelProfileKey)
  if (!profile) throw new JmError('JM_MODEL_NOT_FOUND', '所选语音模型不存在或尚未发布')
  const unavailable = modelAvailabilityError(profile)
  if (unavailable) throw unavailable
  const merged = mergeSpeechModelParameters(profile.parameters, input.modelParameters, {
    transcribeModel: input.transcribeModel,
    keywords: input.keywords,
  })
  if (!merged.ok) throw new JmError('JM_MODEL_PARAMETERS_INVALID', merged.message, 'invalid_jm_input')
  return { profileKey: profile.profileKey, parameters: merged.value }
}

async function transferGrantFor(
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

type SubmitRequest = {
  row: JmTranscriptionRecord
  input: TranscribeInput
  parameters: JmJsonObject
  now: Date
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
  submit: SubmitRequest,
  transfer: { benchmark: { byteSize: number }; versionId: string; sha256: string },
): Promise<SpeechTranscriptionView> {
  const grant = await transferGrantFor(deps, context, transfer.versionId)
  return deps.speech.submitTranscription(
    callerOf(context),
    {
      idempotencyKey: `jm-${randomUUID()}`,
      source: {
        readGrant: {
          url: grant.url,
          expiresAt: grant.expiresAt,
          sha256: transfer.sha256,
          byteSize: transfer.benchmark.byteSize,
          objectVersion: grant.versionId,
        },
      },
      model: {
        purpose: JM_SPEECH_PURPOSE,
        profileKey: submit.input.modelProfileKey,
        parameters: submit.parameters,
      },
    },
    deps.traceId,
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
  submit: SubmitRequest,
): Promise<JmTranscriptionRecord> {
  const { row, now } = submit
  const transfer = await requireTransferBenchmark(deps, context, row.taskId)
  let view: SpeechTranscriptionView
  try {
    view = await submitSpeechRequest(deps, context, submit, transfer)
  } catch (error) {
    await failTranscription(deps, context, row, {
      code: errorCodeOf(error),
      message: errorMessageOfSafe(error),
      now: deps.now(),
    }).catch(() => undefined)
    throw error
  }
  return deps.store.updateTranscription({
    taskId: row.taskId,
    scope: context.scope,
    now: deps.now(),
    expectedStatus: row.status,
    expectedPlatformTranscriptionId: row.platformTranscriptionId,
    expectedUpdatedAt: row.updatedAt,
    ...updateAfterSubmit(view, row, now),
  })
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
    throw new JmError('JM_TRANSCRIPTION_ACTIVE', '已有转写任务进行中，请等待完成')
  }
  const selection = await resolveSpeechModel(deps, context, input)
  const now = deps.now()
  const row = await deps.store.beginTranscription({
    id: `jmtx_${randomUUID()}`,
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
  const updated = await submitToSpeech(deps, context, {
    row,
    input,
    parameters: selection.parameters,
    now,
  })
  return transcriptionView(updated)
}

export async function readTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<TranscriptionState> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const benchmark = await deps.store.latestBenchmark(taskId, context.scope)
  const row = await deps.store.transcriptionForTask(taskId, context.scope)
  if (!row) {
    return { transcription: null, benchmark: benchmark ? benchmarkView(benchmark) : null }
  }
  const current =
    isActiveTranscription(row.status) && row.platformTranscriptionId !== null
      ? await syncActiveTranscription(deps, context, {
          row,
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
