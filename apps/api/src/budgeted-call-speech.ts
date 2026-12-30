import { AccessError, accessFail } from './access-policy.js'
import type { TaskStore } from './task-store.js'
import { isDeepStrictEqual } from 'node:util'
import type { BudgetReservationRecord } from './budget-records.js'
import { matchesSynthesisReceipt, type SpeechSynthesisView } from './mp-006-synthesis-views.js'
import type { SpeechSynthesisRequest } from './mp-006-contract.js'
import { callTaskIdOf, groupHandle } from './budgeted-call-reconcile.js'
import type { BudgetedCallHandle, BudgetedCallScope, UsageDetailReader } from './budgeted-call-types.ts'
import { errorCode } from './budgeted-call-errors.js'
import type { TaskCallBudgetStore } from './task-budget-call-ops.ts'
import { modelUsageIdentity, type UnifiedUsageDetail } from './unified-usage.ts'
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

// 锁版合成有两种同码失败。已取得模型号、计量或产物的那种仍须按真实账单核对。
function rejectedBeforeAdmission(view: SpeechSynthesisView) {
  return (
    view.status === 'failed' &&
    view.completedAt !== null &&
    view.error?.code === 'MODEL_CONFIG_CHANGED' &&
    view.error.retryable === false &&
    view.metering.characters === Array.from(view.text).length &&
    [view.modelInvocationId, view.usageId, view.audio, view.metering.providerCharacters].every(
      (value) => value === null,
    )
  )
}

function synthesisRejection({ submitted, replay, view }: SpeechObservation) {
  const userId = submitted?.userId ?? replay?.userId
  if (!userId || !('synthesisId' in view) || !view.expectedModel || !rejectedBeforeAdmission(view)) return {}
  return { rejection: { model: view.expectedModel.modelId, userId } }
}

async function originalOrder(store: SpeechStore, input: SpeechObservation) {
  const { scope, submitted, requestedId, view } = input
  const { id, kind } = subject(view)
  if (submitted?.active === false || (requestedId !== undefined && requestedId !== id)) return
  const rows = await store.bindSpeechOrder({
    ...synthesisRejection(input),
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

// 推进尚未购买调用的语音任务时，只认同一发起人、项目与原单已绑定的预留。
export async function speechProgressFunded(
  store: Pick<TaskCallBudgetStore, 'bindSpeechOrder' | 'quoteBudgetMode'>,
  scope: BudgetedCallScope,
  userId: string,
  view: SpeechResult,
) {
  const { id, kind } = subject(view)
  const orderKey = `${kind}:${id}`
  const rows = await store.bindSpeechOrder({ scope, orderKey, purpose: view.purpose, usageId: view.usageId })
  if (!rows.length) return (await store.quoteBudgetMode(scope, userId, null)) === 'unmetered'
  return rows.every(
    (row) =>
      row.status === 'reserved' &&
      row.userId === userId &&
      row.projectId === scope.projectId &&
      row.metadata?.speechOrder === orderKey,
  )
}

function speechIdentity(detail: UnifiedUsageDetail, view: SpeechResult) {
  if (detail.subjectKind === 'model_invocation') {
    const model = modelUsageIdentity(detail, view.modelInvocationId)
    if (!model || (detail.state === 'settled' && !model.receiptRequestId)) return
    return { executionId: model.providerRequestId }
  }
  const { id, kind } = subject(view)
  if (detail.subjectKind !== kind || detail.subjectId !== id) return
  return { executionId: detail.executionId }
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
  const identity = speechIdentity(detail, input.view)
  if (detail.usageId !== usageId || !identity) {
    await review('usage_reference_mismatch')
    return
  }
  return { detail, identity }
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
  const receipt = await verifiedDetail(store, input, handle, usageId)
  if (!receipt) return
  if (!stored && !(await store.claimSpeechUsage(handle.scope, handle.taskId, usageId))) return
  return {
    handle,
    reference: speechReference(handle, usageId, receipt),
    terminal,
    readDetail: Object.assign(
      async () => receipt.detail,
      input.readDetail.readCost ? { readCost: input.readDetail.readCost } : {},
    ),
  }
}

export type SpeechReplayInput = Parameters<SpeechGatewayApi['lookupAnalysis']>[1] | SpeechSynthesisRequest

function matchesAudio(input: Parameters<SpeechGatewayApi['lookupAnalysis']>[1], view: SpeechResult) {
  const { objectVersion, sha256, byteSize } = input.source.readGrant
  if (!('source' in view) || !isDeepStrictEqual(view.source, { objectVersion, sha256, byteSize }))
    return false
  // 按号 GET 不再经过平台的同键参数校验，按 MP-006 的默认值比较实际生效的选项。
  const normalization = { format: 'wav', sampleRate: 16000, channels: 1, ...input.normalization }
  if (!isDeepStrictEqual(view.normalization, normalization)) return false
  if (!('analysisId' in view)) return true
  const silence = { noiseDb: -40, minDurationMs: 1500, ...input.analysis?.silence }
  const voice = {
    frameMs: 20,
    energyDb: -40,
    minVoiceMs: 160,
    minSilenceMs: 250,
    padMs: 60,
    ...input.analysis?.voice,
  }
  return isDeepStrictEqual(view.analysisOptions, { silence, voice })
}

function matchesSpeechReceipt(input: SpeechReplayInput, view: SpeechResult) {
  if ('synthesis' in input) return 'synthesisId' in view && matchesSynthesisReceipt(input, view)
  return (
    view.purpose === input.model.purpose &&
    view.profileKey === input.model.profileKey &&
    isDeepStrictEqual(view.parameters, input.model.parameters) &&
    matchesAudio(input, view)
  )
}

type SpeechLookupStore = Pick<TaskStore, 'listScopedReservations' | 'markBudgetReview'>

export async function speechReplay(
  store: SpeechLookupStore,
  request: {
    kind: string
    input: SpeechReplayInput
    scope: BudgetedCallScope
    userId: string
    operation: 'lookup' | 'submit'
  },
) {
  const { scope, userId, input } = request
  const taskId = callTaskIdOf({
    scope,
    userId,
    taskKind: 'speech',
    operation: input.model.purpose,
    idempotencyKey: input.idempotencyKey,
  })
  const rows = await store.listScopedReservations(taskId, scope)
  if (
    rows.some(
      (row) =>
        row.taskId !== taskId ||
        row.userId !== userId ||
        row.projectId !== scope.projectId ||
        row.ownerNamespace !== scope.ownerNamespace ||
        row.workspaceId !== scope.workspaceId ||
        row.workbench !== scope.workbench,
    )
  ) {
    accessFail('SPEECH_ACCESS_DENIED', '无权访问语音任务', 403, 'speech_access_denied')
  }
  return {
    rows,
    read: <T extends SpeechResult>(
      reservations: readonly BudgetReservationRecord[],
      load: (id?: string) => Promise<T>,
    ) => recoverSpeechOrder(store, reservations, request, load),
  }
}

function originalSpeechId(rows: readonly BudgetReservationRecord[], kind: string) {
  const key = rows.find((row) => row.metadata?.speechOrder != null)?.metadata?.speechOrder
  if (key == null) return
  const prefix = kind + ':'
  if (
    typeof key !== 'string' ||
    !key.startsWith(prefix) ||
    key.length === prefix.length ||
    rows.some((r) => r.metadata?.speechOrder != null && r.metadata.speechOrder !== key)
  )
    accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '语音原单关联冲突，待核对', 409, 'speech_order_conflict')
  return key.slice(prefix.length)
}

export function verifySpeechOrder(
  rows: readonly BudgetReservationRecord[],
  view: SpeechResult,
  id?: string,
  expected?: SpeechReplayInput,
) {
  if (expected && !matchesSpeechReceipt(expected, view))
    accessFail('PLATFORM_RESPONSE_INVALID', '语音回执与原请求不符，待核对', 502, 'speech_receipt_mismatch')
  if (
    (id && subject(view).id !== id) ||
    rows.some((r) => r.usageId && view.usageId && r.usageId !== view.usageId)
  )
    accessFail('PLATFORM_RESPONSE_INVALID', '语音原单或用量不符，待核对', 502, 'speech_order_mismatch')
}

export function newSpeechAttempt(handle: BudgetedCallHandle) {
  // 新预留只含本次提交号。并发旧预留返回加锁时读到的原在途记录。
  return handle.reservations.every((row) =>
    isDeepStrictEqual(row.metadata?.pendingSubmissions, [handle.attemptId]),
  )
}

async function recoverSpeechOrder<T extends SpeechResult>(
  store: SpeechLookupStore,
  rows: readonly BudgetReservationRecord[],
  request: {
    kind: string
    input: SpeechReplayInput
    scope: BudgetedCallScope
    operation: 'lookup' | 'submit'
  },
  read: (id?: string) => Promise<T>,
) {
  const id = originalSpeechId(rows, request.kind)
  try {
    const view = await read(id)
    verifySpeechOrder(rows, view, id)
    if (matchesSpeechReceipt(request.input, view)) return view
    if (id)
      accessFail('SPEECH_IDEMPOTENCY_CONFLICT', '幂等键对应不同请求', 409, 'speech_idempotency_conflict')
    accessFail('PLATFORM_RESPONSE_INVALID', '语音回执与原请求不符，待核对', 502, 'speech_receipt_mismatch')
  } catch (error) {
    // 主动只读查单失败没有新的消费事实。只有提交重放遇到不明结果才登记待核。
    if (request.operation === 'lookup') throw error
    const pending = rows.find((row) => row.status === 'reserved')
    if (!pending || !(error instanceof AccessError) || error.status === 409) throw error
    await store.markBudgetReview(
      pending.taskId,
      request.scope,
      'speech_lookup_failed:' + error.code.toLowerCase(),
      { usageId: null, executionId: null, now: new Date() },
    )
    accessFail(error.code, '原语音任务待核对，请勿重新提交', error.status, error.reason)
  }
}

function speechReference(
  handle: BudgetedCallHandle,
  usageId: string,
  receipt: NonNullable<Awaited<ReturnType<typeof verifiedDetail>>>,
) {
  return {
    usageId,
    ...receipt.identity,
    ...(receipt.detail.subjectKind === 'model_invocation' &&
      handle.reservations.some((r) => r.metadata?.meterOnly) && {
        modelInvocationId: receipt.detail.subjectId,
      }),
  }
}
export function speechDetail(
  client: import('./speech-gateway.client.js').SpeechGatewayClient,
  effective: import('./speech-gateway.client.js').SpeechGatewayCaller,
  trace: string,
  model: () => import('./model-gateway.client.js').ModelGatewayClient,
) {
  return Object.assign((usageId: string) => client.getUsageDetail(effective, usageId, trace), {
    readCost: (usageId: string) => model().getUsageCost(effective, usageId, trace),
  })
}
