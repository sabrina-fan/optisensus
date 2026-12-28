import { originalRequest, costAction, type QuotedRequest, type CostReader } from './model-cost.ts'
import type { CostSnapshot } from './budget-types.ts'
import type { PlatformCaller } from '../platform-assets.client.ts'
import type { ModelInvocationView } from '../mp-005-views.ts'
import { measuredQuantityOf, modelUsageIdentity, type UnifiedUsageDetail } from '../unified-usage.ts'
import { AccessError } from '../access-policy.ts'
import { JmError } from './errors.ts'
import type { JmBudgetIntent, JmGenerationRecord, JmBudgetReleaseKind } from './generation-types.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import { JM_MODEL_PURPOSE, type JmTaskRecord } from './types.ts'

function errorInfo(error: unknown): { code: string } {
  if (error instanceof JmError) return { code: error.code }
  if (error instanceof AccessError) return { code: error.code }
  return { code: 'MODEL_GATEWAY_ERROR' }
}

export type BudgetAction =
  | {
      kind: 'settle'
      cost?: CostSnapshot
      executionId: string
      usageId: string
      measuredFeeMicros: number | null
      providerRequestId?: string
    }
  | {
      kind: 'release'
      releaseKind: JmBudgetReleaseKind
      reason: string
      providerRequestId?: string | null
      usageId?: string | null
    }
  | {
      kind: 'review'
      cost?: CostSnapshot
      reason: string
      providerRequestId?: string
      executionId?: string
      usageId?: string
    }

export function releaseBudgetIntent(kind: JmBudgetReleaseKind, reason: string): JmBudgetIntent {
  return { kind: 'release', releaseKind: kind, reason: reason.slice(0, 256) }
}

export function reviewBudgetIntent(input: {
  reason: string
  providerRequestId?: string | null | undefined
  executionId?: string | null | undefined
  usageId?: string | null | undefined
}): JmBudgetIntent {
  return {
    kind: 'review',
    reason: input.reason.slice(0, 256),
    providerRequestId: input.providerRequestId ?? null,
    executionId: input.executionId ?? null,
    usageId: input.usageId ?? null,
  }
}

function platformBudgetIntent(input: {
  record: JmGenerationRecord
  invocation: ModelInvocationView
  releaseKind: JmBudgetReleaseKind
  reason: string
}): Extract<JmBudgetIntent, { kind: 'platform' }> {
  const { record, invocation } = input
  const invocationId =
    invocation.invocationId.length > 0 ? invocation.invocationId : (record.invocationId ?? '')
  return {
    kind: 'platform',
    invocationId,
    providerRequestId: invocation.providerRequestId ?? record.providerRequestId,
    usageId: invocation.usageId,
    releaseKind: input.releaseKind,
    reason: input.reason.slice(0, 256),
  }
}

export function terminalPlatformIntent(input: {
  record: JmGenerationRecord
  invocation: ModelInvocationView
  releaseKind: JmBudgetReleaseKind
  reason: string
}): JmBudgetIntent {
  const invocationId =
    input.invocation.invocationId.length > 0
      ? input.invocation.invocationId
      : (input.record.invocationId ?? '')
  if (invocationId.length === 0) {
    return reviewBudgetIntent({
      reason: 'usage_reference_missing',
      providerRequestId: input.invocation.providerRequestId ?? input.record.providerRequestId,
      usageId: input.invocation.usageId,
    })
  }
  return platformBudgetIntent({
    record: input.record,
    invocation: { ...input.invocation, invocationId },
    releaseKind: input.releaseKind,
    reason: input.reason,
  })
}

type ReceiptRecord = Pick<JmGenerationRecord, 'origin' | 'invocationId' | 'providerRequestId'> & {
  budgetRequestKey?: string
}
type ReceiptTask = Pick<JmTaskRecord, 'id' | 'ownerNamespace' | 'projectId' | 'feeCurrency'> & {
  budgetRequests?: QuotedRequest[]
}
type ReceiptDeps = { traceId: string; models: Pick<JmOperationDeps['models'], 'getUsageDetail'> & CostReader }

function callerOfRecord(record: ReceiptRecord, context: JmProjectContext): PlatformCaller {
  if (record.origin === null) {
    return { ownerNamespace: context.scope.ownerNamespace, actorId: context.userId }
  }
  return { ownerNamespace: record.origin.ownerNamespace, actorId: record.origin.actorId }
}

function originMatchesTask(task: ReceiptTask, record: ReceiptRecord): boolean {
  if (record.origin === null) return true
  return record.origin.ownerNamespace === task.ownerNamespace && record.origin.projectId === task.projectId
}

function reviewOf(
  reason: string,
  refs: {
    executionId?: string | null | undefined
    usageId?: string | null | undefined
    providerRequestId?: string | null | undefined
  },
): Extract<BudgetAction, { kind: 'review' }> {
  const action: Extract<BudgetAction, { kind: 'review' }> = {
    kind: 'review',
    reason: reason.slice(0, 256),
  }
  if (refs.providerRequestId !== undefined && refs.providerRequestId !== null) {
    action.providerRequestId = refs.providerRequestId
  }
  if (refs.executionId !== undefined && refs.executionId !== null) {
    action.executionId = refs.executionId
  }
  if (refs.usageId !== undefined && refs.usageId !== null) {
    action.usageId = refs.usageId
  }
  return action
}

async function loadUsageDetail(
  deps: ReceiptDeps,
  record: ReceiptRecord,
  context: JmProjectContext,
  usageId: string,
): Promise<UnifiedUsageDetail | { readonly errorCode: string }> {
  try {
    return await deps.models.getUsageDetail(callerOfRecord(record, context), usageId, deps.traceId)
  } catch (error) {
    return { errorCode: errorInfo(error).code }
  }
}

function detailMismatch(
  detail: UnifiedUsageDetail,
  invocationId: string,
  usageId: string | null,
  providerRequestId: string | null,
): boolean {
  if (detail.usageId !== usageId) return true
  const identity = modelUsageIdentity(detail, invocationId)
  if (!identity) return true
  return (
    identity.receiptRequestId !== null && identity.receiptRequestId !== (providerRequestId ?? invocationId)
  )
}

const FEE = 'provider_fee_micros'

function releaseConflicts(detail: UnifiedUsageDetail, kind: JmBudgetReleaseKind): boolean {
  const total = detail.totals.find((entry) => entry.unit === FEE)
  if (total && (total.estimated !== null || (total.measured !== null && total.measured !== 0))) return true
  // 只有已释放的同单取消回执才允许平台费用未知。平台耗用与用户预留分别核算。
  const cancelled = kind === 'cancelled' && detail.receipts.every((r) => r.outcome === 'cancelled')
  const fees = detail.receipts.flatMap((r) => r.meters.filter((m) => m.unit === FEE))
  const unknown = fees.filter((m) => m.source === 'unknown' && m.quantity === null).length
  if (unknown !== (total?.unknownCount ?? 0)) return true
  return fees.some((m) => {
    if (m.source === 'measured') return m.quantity !== 0
    return !cancelled || m.source !== 'unknown' || m.quantity !== null
  })
}

function confirmedFee(detail: UnifiedUsageDetail): number | null {
  const measured = measuredQuantityOf(detail, FEE)
  if (measured === null) return null
  const fees = detail.receipts.flatMap((receipt) => receipt.meters.filter((meter) => meter.unit === FEE))
  if (fees.length !== 1 || fees[0]?.source !== 'measured' || fees[0].quantity !== measured) return null
  return measured
}

function reviewReason(detail: UnifiedUsageDetail): string | null {
  if (detail.state === 'settled') return detail.receipts.length === 0 ? 'usage_reference_missing' : null
  // 平台已报部分用量时，保留具体缺失单位，便于对账。
  if (
    detail.state === 'unknown' &&
    detail.totals.some((total) => total.unit !== FEE && total.measured !== null) &&
    measuredQuantityOf(detail, FEE) === null
  ) {
    return 'measured_usage_missing:provider_fee_micros'
  }
  return `platform_usage_${detail.state}`
}

function actionFromDetail(
  record: ReceiptRecord,
  intent: Extract<JmBudgetIntent, { kind: 'platform' }>,
  detail: UnifiedUsageDetail,
): BudgetAction {
  const invocationId = record.invocationId ?? intent.invocationId
  const providerRequestId = record.providerRequestId ?? intent.providerRequestId
  const refs = {
    executionId: providerRequestId,
    usageId: intent.usageId,
    providerRequestId,
  }
  if (detailMismatch(detail, invocationId, intent.usageId, providerRequestId)) {
    return reviewOf('usage_reference_mismatch', { executionId: refs.executionId, providerRequestId })
  }
  if (detail.state === 'released') {
    if (releaseConflicts(detail, intent.releaseKind)) return reviewOf('platform_usage_conflict', refs)
    return {
      kind: 'release',
      releaseKind: intent.releaseKind,
      reason: intent.reason.slice(0, 256),
    }
  }
  const reason = reviewReason(detail)
  if (reason) return reviewOf(reason, refs)
  if (!providerRequestId) return reviewOf('usage_reference_missing', refs)
  const measured = confirmedFee(detail)
  if (measured === null) {
    return reviewOf('measured_usage_missing:provider_fee_micros', refs)
  }
  return {
    kind: 'settle',
    executionId: providerRequestId,
    usageId: detail.usageId,
    measuredFeeMicros: measured,
    providerRequestId,
  }
}

function intentMatches(
  record: ReceiptRecord,
  intent: Extract<JmBudgetIntent, { kind: 'platform' }>,
): boolean {
  return (
    (record.invocationId === null || record.invocationId === intent.invocationId) &&
    (record.providerRequestId === null || record.providerRequestId === intent.providerRequestId)
  )
}

export async function resolvePlatformIntent(input: {
  deps: ReceiptDeps
  context: JmProjectContext
  task: ReceiptTask
  record: ReceiptRecord
  intent: Extract<JmBudgetIntent, { kind: 'platform' }>
}): Promise<BudgetAction> {
  const { deps, context, task, record, intent } = input
  const providerRequestId = record.providerRequestId ?? intent.providerRequestId
  const refs = { executionId: providerRequestId, providerRequestId }
  if (!originMatchesTask(task, record) || !intentMatches(record, intent)) {
    return reviewOf('usage_reference_mismatch', refs)
  }
  if (!intent.usageId) {
    return reviewOf('usage_reference_missing', refs)
  }
  const detail = await loadUsageDetail(deps, record, context, intent.usageId)
  if ('errorCode' in detail) {
    return reviewOf(`usage_detail_unavailable:${detail.errorCode}`, {
      ...refs,
      usageId: intent.usageId,
    })
  }
  if (task.feeCurrency === 'CNY' && detail.state !== 'released') {
    if (detailMismatch(detail, intent.invocationId, intent.usageId, providerRequestId))
      return reviewOf('usage_reference_mismatch', refs)
    if (!providerRequestId) return reviewOf('usage_reference_missing', refs)
    return costAction(deps, callerOfRecord(record, context), {
      invocationId: intent.invocationId,
      usageId: intent.usageId,
      providerRequestId,
      request: originalRequest(task, record),
    })
  }
  return actionFromDetail(record, intent, detail)
}

function invocationValid(record: JmGenerationRecord, invocation: ModelInvocationView): boolean {
  if (invocation.purpose !== JM_MODEL_PURPOSE) return false
  if (invocation.profileKey !== record.profileKey) return false
  if (invocation.configVersion !== record.configVersion) return false
  if (invocation.modelId !== record.modelId) return false
  if (record.invocationId !== null && invocation.invocationId !== record.invocationId) return false
  if (
    record.providerRequestId !== null &&
    invocation.providerRequestId !== null &&
    invocation.providerRequestId !== record.providerRequestId
  ) {
    return false
  }
  return true
}

async function fetchInvocationIntent(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  record: JmGenerationRecord
}): Promise<Extract<JmBudgetIntent, { kind: 'platform' }> | BudgetAction> {
  const { deps, context, task, record } = input
  if (record.invocationId === null) return reviewOf('usage_reference_missing', {})
  try {
    const invocation = await deps.models.getInvocation(
      callerOfRecord(record, context),
      record.invocationId,
      deps.traceId,
    )
    if (!invocationValid(record, invocation)) {
      return reviewOf('usage_reference_mismatch', {
        executionId: record.providerRequestId,
        providerRequestId: record.providerRequestId,
      })
    }
    return platformBudgetIntent({
      record,
      invocation,
      releaseKind: 'released',
      reason:
        invocation.status === 'failed' || invocation.status === 'cancelled' ? invocation.status : 'succeeded',
    })
  } catch (error) {
    if (!originMatchesTask(task, record)) {
      return reviewOf('usage_reference_mismatch', {
        executionId: record.providerRequestId,
      })
    }
    return reviewOf(`usage_detail_unavailable:${errorInfo(error).code}`, {
      executionId: record.providerRequestId,
      providerRequestId: record.providerRequestId,
    })
  }
}

async function resolveLedgerAction(
  input: Parameters<typeof resolvePlatformIntent>[0],
): Promise<BudgetAction> {
  const action = await resolvePlatformIntent(input)
  if (action.kind !== 'release') return action
  // 释放也要在预算锁内核对已绑定的原单，避免查单期间引用发生变化。
  return { ...action, providerRequestId: input.intent.providerRequestId, usageId: input.intent.usageId }
}

// 待核意图可能早于供应商单号落库。只从原调用补号，费用仍须由同一用量明细证明。
export async function resolveSavedPlatformIntent(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  record: JmGenerationRecord
  intent: Extract<JmBudgetIntent, { kind: 'platform' }>
}): Promise<BudgetAction> {
  const { record, intent, task } = input
  if (
    intent.providerRequestId ||
    record.providerRequestId ||
    !intentMatches(record, intent) ||
    !originMatchesTask(task, record)
  ) {
    return resolveLedgerAction(input)
  }
  if (!record.origin || !record.invocationId || !intent.usageId) {
    return reviewOf('usage_reference_missing', {})
  }
  const fetched = await fetchInvocationIntent(input)
  if (fetched.kind !== 'platform') return fetched
  if (fetched.usageId !== intent.usageId) return reviewOf('usage_reference_mismatch', {})
  return resolveLedgerAction({
    ...input,
    intent: { ...intent, providerRequestId: fetched.providerRequestId },
  })
}

export async function resolveUserSettleAction(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  record: JmGenerationRecord
}): Promise<BudgetAction> {
  const { deps, context, task, record } = input
  if (!originMatchesTask(task, record)) {
    return reviewOf('usage_reference_mismatch', {
      executionId: record.providerRequestId,
      providerRequestId: record.providerRequestId,
    })
  }
  const existing = record.budgetIntent
  if (existing?.kind === 'platform') {
    return resolveSavedPlatformIntent({ deps, context, task, record, intent: existing })
  }
  const fetched = await fetchInvocationIntent(input)
  if (fetched.kind === 'platform') {
    return resolveLedgerAction({ deps, context, task, record, intent: fetched })
  }
  return fetched
}

export function actionFromIntent(intent: JmBudgetIntent): BudgetAction | null {
  if (intent.kind === 'platform') return null
  if (intent.kind === 'release') {
    return { kind: 'release', releaseKind: intent.releaseKind, reason: intent.reason }
  }
  return reviewOf(intent.reason, {
    executionId: intent.executionId,
    usageId: intent.usageId,
    providerRequestId: intent.providerRequestId,
  })
}
