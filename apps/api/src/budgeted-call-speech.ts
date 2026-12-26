import { callTaskIdOf, groupHandle } from './budgeted-call-reconcile.js'
import type { BudgetedCallHandle, BudgetedCallScope, UsageDetailReader } from './budgeted-call-types.ts'
import { errorCode } from './budgeted-call-errors.js'
import type { TaskCallBudgetStore } from './task-budget-call-ops.ts'
import type { UnifiedUsageDetail } from './unified-usage.ts'
import { speechTerminal, type SpeechGatewayApi } from './platform-gateway-types.js'

export type SpeechResult = Awaited<
  ReturnType<SpeechGatewayApi['getTranscription' | 'getAnalysis' | 'getSynthesis']>
>

function subject(view: SpeechResult) {
  if ('transcriptionId' in view) return { kind: 'speech_transcription', id: view.transcriptionId }
  if ('analysisId' in view) return { kind: 'speech_analysis', id: view.analysisId }
  return { kind: 'speech_synthesis', id: view.synthesisId }
}

export type SpeechObservation = {
  scope: BudgetedCallScope
  view: SpeechResult
  replay?: { userId: string; idempotencyKey: string }
  submitted?: BudgetedCallHandle
  requestedId?: string
  readDetail: UsageDetailReader
}

type SpeechStore = Pick<TaskCallBudgetStore, 'bindSpeechOrder' | 'claimSpeechUsage' | 'markBudgetReview'>

async function originalOrder(store: SpeechStore, input: SpeechObservation) {
  const { scope, submitted, requestedId, view } = input
  const { id, kind } = subject(view)
  if (submitted?.active === false || (requestedId !== undefined && requestedId !== id)) return
  const rows = await store.bindSpeechOrder({
    scope,
    orderKey: `${kind}:${id}`,
    purpose: view.purpose,
    usageId: view.usageId,
    ...(input.replay && {
      submittedTaskId: callTaskIdOf({ ...input.replay, scope, taskKind: 'speech', operation: view.purpose }),
      replayUserId: input.replay.userId,
    }),
    ...(submitted && { submittedTaskId: submitted.taskId }),
  })
  const first = rows[0]
  return first ? groupHandle(first.taskId, rows) : undefined
}

function belongsToSpeech(detail: UnifiedUsageDetail, view: SpeechResult): boolean {
  if (detail.subjectKind === 'model_invocation') return detail.subjectId === view.modelInvocationId
  const { id, kind } = subject(view)
  return detail.subjectKind === kind && detail.subjectId === id
}

async function verifiedDetail(
  store: SpeechStore,
  input: SpeechObservation,
  handle: BudgetedCallHandle,
  usageId: string,
) {
  const review = (reason: string) =>
    store.markBudgetReview(handle.taskId, handle.scope, reason, {
      usageId: null,
      executionId: null,
      now: new Date(),
    })
  let detail
  try {
    detail = await input.readDetail(usageId)
  } catch (error) {
    await review(`usage_detail_unavailable:${errorCode(error)}`)
    return
  }
  if (detail.usageId !== usageId || !belongsToSpeech(detail, input.view)) {
    await review('usage_reference_mismatch')
    return
  }
  return detail
}

function speechUsage(handle: BudgetedCallHandle, view: SpeechResult) {
  const stored = handle.reservations.find((row) => row.usageId)?.usageId
  return { stored, usageId: view.usageId ?? stored ?? null }
}

// 延迟回执先校验归属再补写真正的用量号，不能被错误回执占用或在查单时创建新预留。
export async function prepareSpeechSettlement(store: SpeechStore, input: SpeechObservation) {
  const handle = await originalOrder(store, input)
  if (!handle) return
  const terminal = speechTerminal(input.view.status)
  const { stored, usageId } = speechUsage(handle, input.view)
  const reference = { usageId, executionId: null }
  if (!usageId || (stored && !terminal)) return { handle, reference, terminal, readDetail: undefined }
  const detail = await verifiedDetail(store, input, handle, usageId)
  if (!detail) return
  if (!stored && !(await store.claimSpeechUsage(handle.scope, handle.taskId, usageId))) return
  return { handle, reference, terminal, readDetail: async () => detail }
}
