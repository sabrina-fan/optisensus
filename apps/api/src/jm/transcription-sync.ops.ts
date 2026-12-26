import { randomBytes } from 'node:crypto'
import type { SpeechTranscriptionView } from '../mp-006-views.ts'
import { JmError } from './errors.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import {
  advanceProgress,
  completeProgress,
  progressForRemote,
  remoteFailureMessage,
  totalSecondsOf,
} from './transcription-policy.ts'
import { errorCodeOf, failTranscription } from './transcription-failure.ops.ts'
import { buildTranscriptionOutcome, type TimelineInput } from './transcription-outcome.ts'
import type { JmJsonObject, JmTranscriptionRecord } from './types.ts'

type SyncRequest = {
  row: JmTranscriptionRecord
  taskSpeed: number
  now: Date
}

function emptyError(error: unknown): error is { code: string } {
  return error instanceof JmError && error.code === 'JM_TRANSCRIPTION_EMPTY'
}

async function markEmptyFailure(
  deps: JmOperationDeps,
  context: JmProjectContext,
  row: JmTranscriptionRecord,
  now: Date,
): Promise<JmTranscriptionRecord> {
  return failTranscription(deps, context, row, {
    code: 'JM_TRANSCRIPTION_EMPTY',
    message: '没有识别到语音，请确认视频含有清晰人声',
    now,
  })
}

async function completeFromTimeline(
  deps: JmOperationDeps,
  context: JmProjectContext,
  request: SyncRequest & { view: SpeechTranscriptionView },
): Promise<JmTranscriptionRecord> {
  const { row, taskSpeed, view, now } = request
  if (!view.timeline) return markEmptyFailure(deps, context, row, now)
  const backupHex = randomBytes(3).toString('hex')
  let outcome: ReturnType<typeof buildTranscriptionOutcome>
  try {
    outcome = buildTranscriptionOutcome({
      timeline: view.timeline as unknown as TimelineInput,
      speed: taskSpeed,
      now,
      backupHex,
    })
  } catch (error) {
    if (emptyError(error)) return markEmptyFailure(deps, context, row, now)
    throw error
  }
  const result = await deps.store.completeTranscription({
    taskId: row.taskId,
    scope: context.scope,
    platformTranscriptionId: view.transcriptionId,
    originalText: outcome.originalText,
    rawText: outcome.rawText,
    beforePunctuation: outcome.beforePunctuation,
    segments: outcome.segments,
    punctuationChanges: outcome.punctuationChanges,
    timelineSummary: outcome.timelineSummary,
    timeline: view.timeline as unknown as JmJsonObject,
    reviewCount: outcome.reviewCount,
    note: outcome.note,
    backupHex,
    progress: completeProgress(row.progress, now, totalSecondsOf(view)),
    now,
  })
  return result.transcription
}

function cancelledTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  row: JmTranscriptionRecord,
  view: SpeechTranscriptionView,
  now: Date,
): Promise<JmTranscriptionRecord> {
  const progress = progressForRemote(view, now, row.progress)
  return deps.store.updateTranscription({
    taskId: row.taskId,
    scope: context.scope,
    now,
    expectedStatus: row.status,
    expectedPlatformTranscriptionId: row.platformTranscriptionId,
    expectedUpdatedAt: row.updatedAt,
    status: 'cancelled',
    progress,
    completedAt: now.toISOString(),
  })
}

function savingTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  row: JmTranscriptionRecord,
  view: SpeechTranscriptionView,
  now: Date,
): Promise<JmTranscriptionRecord> {
  const progress = advanceProgress(row.progress, {
    stage: 'saving',
    now,
    totalSeconds: totalSecondsOf(view),
  })
  return deps.store.updateTranscription({
    taskId: row.taskId,
    scope: context.scope,
    now,
    expectedStatus: row.status,
    expectedPlatformTranscriptionId: row.platformTranscriptionId,
    expectedUpdatedAt: row.updatedAt,
    status: 'saving',
    platformTranscriptionId: view.transcriptionId,
    progress,
  })
}

function remoteStatusTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  row: JmTranscriptionRecord,
  view: SpeechTranscriptionView,
  now: Date,
): Promise<JmTranscriptionRecord> {
  const progress = progressForRemote(view, now, row.progress)
  return deps.store.updateTranscription({
    taskId: row.taskId,
    scope: context.scope,
    now,
    expectedStatus: row.status,
    expectedPlatformTranscriptionId: row.platformTranscriptionId,
    expectedUpdatedAt: row.updatedAt,
    status: view.status,
    platformTranscriptionId: view.transcriptionId,
    progress,
  })
}

function succeededTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  request: SyncRequest,
  view: SpeechTranscriptionView,
): Promise<JmTranscriptionRecord> {
  if (request.row.status !== 'saving') {
    return savingTranscription(deps, context, request.row, view, request.now)
  }
  return completeFromTimeline(deps, context, { ...request, view })
}

export async function syncActiveTranscription(
  deps: JmOperationDeps,
  context: JmProjectContext,
  request: SyncRequest,
): Promise<JmTranscriptionRecord> {
  const { row, now } = request
  if (row.platformTranscriptionId === null) return row
  let view: SpeechTranscriptionView
  try {
    view = await deps.speech.getTranscription(callerOf(context), row.platformTranscriptionId, deps.traceId)
  } catch (error) {
    if (errorCodeOf(error) === 'SPEECH_NOT_FOUND') {
      return failTranscription(deps, context, row, {
        code: 'SPEECH_NOT_FOUND',
        message: '转写任务不存在',
        now,
      })
    }
    throw error
  }
  if (view.status === 'failed') {
    return failTranscription(deps, context, row, {
      code: view.error?.code ?? 'SPEECH_FAILED',
      message: remoteFailureMessage(view.error?.code),
      now,
    })
  }
  if (view.status === 'cancelled') return cancelledTranscription(deps, context, row, view, now)
  if (view.status === 'succeeded') return succeededTranscription(deps, context, request, view)
  return remoteStatusTranscription(deps, context, row, view, now)
}
