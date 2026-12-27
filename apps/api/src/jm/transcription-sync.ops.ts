import { randomBytes } from 'node:crypto'
import { accessFail } from '../access-policy.ts'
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
import { failTranscription } from './transcription-failure.ops.ts'
import { buildTranscriptionOutcome, type TimelineInput } from './transcription-outcome.ts'
import {
  JM_SPEECH_PURPOSE,
  type JmJsonObject,
  type JmTaskBenchmarkRecord,
  type JmTranscriptionRecord,
} from './types.ts'

type SyncRequest = {
  row: JmTranscriptionRecord
  benchmark: JmTaskBenchmarkRecord | null
  taskSpeed: number
  now: Date
}

export function assertSpeechReceipt(
  row: JmTranscriptionRecord,
  benchmark: JmTaskBenchmarkRecord | null,
  view: SpeechTranscriptionView,
): void {
  if (
    !benchmark ||
    (row.platformTranscriptionId !== null && row.platformTranscriptionId !== view.transcriptionId) ||
    view.purpose !== JM_SPEECH_PURPOSE ||
    view.profileKey !== row.profileKey ||
    view.source.objectVersion !== benchmark.platformVersionId ||
    view.source.sha256 !== benchmark.sha256 ||
    view.source.byteSize !== benchmark.byteSize
  ) {
    accessFail('PLATFORM_RESPONSE_INVALID', '转写回执与当前任务不符', 502, 'speech_receipt_mismatch')
  }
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

function sparseSpeech(sentence: TimelineInput['sentences'][number], text: string): boolean {
  if (sentence.beginMs === null || sentence.endMs === null) return false
  // 原版按句首、句尾各自保留两位秒数后判断语音密度。
  const span = Number((sentence.endMs / 1000).toFixed(2)) - Number((sentence.beginMs / 1000).toFixed(2))
  if (span < 12) return false
  const spoken = text.match(/[\u4e00-\u9fffA-Za-z0-9]/gu)?.length ?? 0
  return spoken < span
}

function transcriptionQualityIssues(timeline: TimelineInput): string[] {
  const issues = new Set<string>()
  for (const sentence of timeline.sentences) {
    const text = sentence.simplifiedText || sentence.text
    if (text.includes('\uFFFD')) issues.add('识别出现乱码')
    if ((text.match(/[﹔﹕]/gu)?.length ?? 0) >= 3) issues.add('识别出现成串异常标点')
    if (sparseSpeech(sentence, text)) issues.add('长音频只识别出少量文字，可能漏词')
  }
  return [...issues]
}

async function completeFromTimeline(
  deps: JmOperationDeps,
  context: JmProjectContext,
  request: SyncRequest & { view: SpeechTranscriptionView },
): Promise<JmTranscriptionRecord> {
  const { row, taskSpeed, view, now } = request
  if (!view.timeline) return markEmptyFailure(deps, context, row, now)
  const issues = transcriptionQualityIssues(view.timeline)
  if (issues.length > 0) {
    return failTranscription(deps, context, row, {
      code: 'JM_TRANSCRIPTION_QUALITY',
      message: issues.join('、') + '，请重试识别或回听校对',
      now,
    })
  }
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
  // 已有单号时，查单失败不能作为远端转写失败的凭据。
  const view = await deps.speech.getTranscription(
    callerOf(context),
    row.platformTranscriptionId,
    deps.traceId,
  )
  assertSpeechReceipt(row, request.benchmark, view)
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
