import { receiptMetadata, type ModelReceipt } from './task-budget-call-policy.js'
import { randomUUID } from 'node:crypto'
import type { BusinessModels, BusinessTransaction } from '@optisensus/database'
import { openOrRefreshReviewCase, unboundAttempts, updateCallAttempts } from './budget-access.js'
import { TaskError } from './task-policy.js'
import { ledgerScope, toReservation, type BudgetReservationRecord } from './budget-records.js'
import { budgetOps, requireScopedReservations, type ReservationScope } from './budget-lifecycle.js'
import {
  firstAttempt,
  lostModelReceipt,
  referenceMismatch,
  speechTenant,
  type ModelBinding,
  type SpeechOrder,
  type SpeechScope,
} from './budget-reservation-policy.js'
import { projectWhere } from './usage-store-policy.js'
import { budgetReviewListResult, groupReviewCases, reviewPosition } from './usage-review-queue.js'
import type {
  BudgetReviewDetailInput,
  BudgetReviewListInput,
  BudgetReviewListResult,
  LedgerScope,
} from './usage-store-types.js'

export type { ModelBinding, SpeechOrder }

export async function rowsForReview(
  client: BusinessModels,
  scope: LedgerScope,
  projectId: string,
  reviewId: string,
): Promise<BudgetReservationRecord[]> {
  return (
    await client.budgetReservation.findMany({
      where: {
        reviewId,
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
        projectId,
      },
      orderBy: [{ unit: 'asc' }, { accountId: 'asc' }],
    })
  ).map(toReservation)
}

export async function listBudgetReviews(
  client: BusinessModels,
  input: BudgetReviewListInput,
): Promise<BudgetReviewListResult> {
  const position = reviewPosition(input)
  const rows = (
    await client.budgetReservation.findMany({
      where: {
        reviewId: { not: null },
        workspaceId: input.workspaceId,
        ownerNamespace: input.ownerNamespace,
        workbench: input.workbench,
        ...projectWhere(input),
        ...(input.taskId === undefined ? {} : { taskId: input.taskId }),
        ...(input.userId === undefined ? {} : { userId: input.userId }),
        ...(input.model === undefined ? {} : { model: input.model }),
      },
      orderBy: [{ unit: 'asc' }, { accountId: 'asc' }],
    })
  ).map(toReservation)
  return budgetReviewListResult(input, groupReviewCases(rows), position)
}

export async function findReviewRows(
  client: BusinessModels,
  input: BudgetReviewDetailInput,
): Promise<BudgetReservationRecord[]> {
  if (input.projectId !== undefined) return rowsForReview(client, input, input.projectId, input.reviewId)
  return (
    await client.budgetReservation.findMany({
      where: {
        reviewId: input.reviewId,
        workspaceId: input.workspaceId,
        ownerNamespace: input.ownerNamespace,
        workbench: input.workbench,
      },
      orderBy: [{ unit: 'asc' }, { accountId: 'asc' }],
    })
  ).map(toReservation)
}

type ReceiptReferences = {
  readonly executionId: string | null
  readonly usageId: string | null
  readonly now: Date
}

async function refreshEvidence(client: BusinessModels, rows: BudgetReservationRecord[], now: Date) {
  const reason = rows[0]?.reviewReason
  if (reason) await openOrRefreshReviewCase(client, rows, reason, now, true)
}

export async function bindReservationReferences(
  client: BusinessModels,
  taskId: string,
  scope: ReservationScope,
  input: ReceiptReferences,
) {
  const { rows, changed } = await bindReferences(client, taskId, scope, input)
  if (!changed || !rows[0]?.reviewId) return rows
  await refreshEvidence(client, rows, input.now)
  return requireScopedReservations(client, taskId, scope)
}

async function bindReferences(
  client: BusinessModels,
  taskId: string,
  scope: ReservationScope,
  input: ReceiptReferences,
) {
  // 结算待核对时，缺失的执行号可能以空串传回。
  const fields = (['executionId', 'usageId'] as const).filter((field) => input[field])
  async function readCompatible() {
    const rows = await requireScopedReservations(client, taskId, scope)
    for (const row of rows) {
      if (fields.some((field) => row[field] !== null && row[field] !== input[field])) {
        throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '平台用量引用与已有预留不一致')
      }
    }
    return rows
  }
  const reservations = await readCompatible()
  let changed = false
  for (const field of fields) {
    const missing = reservations.filter((row) => row.status === 'reserved' && row[field] === null)
    if (!missing.length) continue
    await client.budgetReservation.updateMany({
      where: { id: { in: missing.map((row) => row.id) }, status: 'reserved', [field]: null },
      data: { [field]: input[field], updatedAt: input.now },
    })
    changed = true
  }
  return { rows: changed ? await readCompatible() : reservations, changed }
}

async function bindReviewReferences(
  client: BusinessTransaction,
  taskId: string,
  scope: ReservationScope,
  input: ReceiptReferences,
): Promise<boolean> {
  if (!input.executionId && !input.usageId) return false
  try {
    return (await bindReferences(client, taskId, scope, input)).changed
  } catch (error) {
    // 引用冲突本身就是待核原因，不能阻止待核项和后续人工处置落库。
    if (!(error instanceof TaskError) || error.code !== 'LEDGER_IDEMPOTENCY_CONFLICT') throw error
    return false
  }
}

export async function markBudgetReview(
  client: BusinessTransaction,
  taskId: string,
  scope: ReservationScope,
  reason: string,
  input: {
    readonly executionId: string | null
    readonly usageId: string | null
    readonly now: Date
  },
): Promise<void> {
  // 人工处置与自动待核共用任务级锁，避免状态字段和动作审计交叉覆盖。
  await client.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${`budget:${taskId}`})::bigint)::text)`
  const reservations = await requireScopedReservations(client, taskId, scope)
  if (reservations.length === 0) throw new TaskError('RESERVATION_NOT_FOUND', '预算预留记录不存在')
  const changed = await bindReviewReferences(client, taskId, scope, input)
  for (const reservation of reservations) {
    if (reservation.status !== 'reserved') continue
    const key = `review:${reservation.id}:${reason}`
    const found = await client.ledgerEntry.findFirst({
      where: { accountId: reservation.accountId, idempotencyKey: key },
    })
    if (found !== null) continue
    if (reservation.metadata?.modelRequestDigest && lostModelReceipt(reason)) {
      await client.budgetReservation.update({
        where: { id: reservation.id },
        data: { metadata: { ...reservation.metadata, modelReceiptLost: true } },
      })
    }
    await client.ledgerEntry.create({
      data: {
        id: `bldg_${randomUUID()}`,
        ...ledgerScope(reservation),
        taskId: reservation.taskId,
        reservationId: reservation.id,
        kind: 'review',
        reservedDelta: 0n,
        settledDelta: 0n,
        reversedDelta: 0n,
        idempotencyKey: key,
        reason,
        createdAt: input.now,
      },
    })
  }
  await openOrRefreshReviewCase(client, reservations, reason, input.now, changed)
}

export async function listReservationsByReference(
  client: BusinessModels,
  reference: { readonly usageId?: string; readonly executionId?: string },
  scope: ReservationScope,
): Promise<BudgetReservationRecord[]> {
  if (reference.usageId === undefined && reference.executionId === undefined) return []
  // 已有引用必须相等，双号同时到达时只允许补齐另一空位。
  const { usageId, executionId } = reference
  const match =
    usageId && executionId
      ? {
          OR: [
            { usageId, executionId },
            { usageId, executionId: null },
            { executionId, usageId: null },
          ],
        }
      : reference
  const rows = await client.budgetReservation.findMany({
    where: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      ...(scope.projectId === undefined ? {} : { projectId: scope.projectId }),
      ...match,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return rows.map(toReservation)
}

// 单号和用量在同一命名空间只允许一组预留认领。事务和锁均不跨平台请求。
async function lockSpeech(tx: BusinessTransaction, scope: SpeechScope) {
  await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${'speech:' + scope.ownerNamespace})::bigint)::text)`
}

async function legacySpeechTask(client: BusinessModels, input: SpeechOrder) {
  if (!input.usageId) return
  const rows = await listReservationsByReference(client, { usageId: input.usageId }, input.scope)
  const taskId = rows[0]?.taskId
  if (rows.some((r) => r.taskId !== taskId || r.metadata?.speechOrder != null)) return
  return taskId
}

async function flagConflict(tx: BusinessTransaction, scope: SpeechScope, taskId: string) {
  await markBudgetReview(tx, taskId, scope, 'usage_reference_mismatch', {
    usageId: null,
    executionId: null,
    now: new Date(),
  })
}

async function persistSpeechOrder(
  client: BusinessModels,
  rows: BudgetReservationRecord[],
  key: string,
  rejected: boolean,
) {
  for (const row of rows) {
    if (row.metadata?.speechOrder === key || row.status !== 'reserved') continue
    await client.budgetReservation.updateMany({
      where: { id: row.id, status: 'reserved' },
      data: { metadata: { ...row.metadata, speechOrder: key, ...(rejected && { pendingSubmissions: [] }) } },
    })
  }
}

async function speechReservations(client: BusinessModels, scope: SpeechScope, taskId: string) {
  const rows = await requireScopedReservations(client, taskId, scope)
  const first = rows[0]
  if (!first || !rows.some((row) => row.status === 'reserved')) return
  const rule = await client.pricingRule.findFirst({
    where: { ...speechTenant(scope), id: first.pricingRuleId, taskKind: 'speech' },
    select: { operation: true },
  })
  return rule ? { rows, operation: rule.operation } : undefined
}

async function resolveSpeechTask(
  client: BusinessModels,
  input: SpeechOrder,
  order: Record<string, unknown> | null,
) {
  if (!input.submittedTaskId && order && order.projectId !== input.scope.projectId) return
  const taskId = input.submittedTaskId ?? order?.taskId ?? (await legacySpeechTask(client, input))
  return typeof taskId === 'string' && taskId.startsWith('bcall_') ? taskId : undefined
}

// 在任务锁和语音单号锁内绑定拒绝单并释放。已有消费引用、旧单、并发或待查账本不能据此退款。
async function bindSubmittedSpeech(
  tx: BusinessTransaction,
  input: SpeechOrder,
  rows: BudgetReservationRecord[],
) {
  const { rejection, submittedTaskId, orderKey } = input
  if (!submittedTaskId) return rows
  const rejected = Boolean(
    rejection &&
    orderKey.startsWith('speech_synthesis:') &&
    input.usageId === null &&
    rows.every((row) => row.model === rejection.model && row.userId === rejection.userId) &&
    (await unboundAttempts(tx, rows))?.length === 1,
  )
  await persistSpeechOrder(tx, rows, orderKey, rejected)
  if (!rejected && rows.some((row) => row.metadata?.speechOrder !== orderKey))
    await refreshEvidence(tx, rows, new Date())
  if (!rejected) return rows
  const released = await budgetOps(tx).releaseBudget(
    submittedTaskId,
    'platform_rejected:MODEL_CONFIG_CHANGED',
    new Date(),
  )
  if (released.length !== rows.length)
    throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '语音拒绝单预留冲突')
  return []
}

// 只有受理回执可以建立原单关联。旧单只能按同一业务的真实用量查回。
export async function bindSpeechOrder(
  tx: BusinessTransaction,
  input: SpeechOrder,
): Promise<BudgetReservationRecord[]> {
  const { scope, orderKey, submittedTaskId } = input
  await lockSpeech(tx, scope)
  const order = await tx.budgetReservation.findFirst({
    where: { ...speechTenant(scope), metadata: { path: ['speechOrder'], equals: orderKey } },
    select: { taskId: true, projectId: true },
  })
  const taskId = await resolveSpeechTask(tx, input, order)
  if (!taskId) return []
  const group = await speechReservations(tx, scope, taskId)
  if (!group) return []
  if (
    input.replayUserId !== undefined &&
    group.rows.some(
      (row) =>
        row.taskId !== submittedTaskId ||
        row.userId !== input.replayUserId ||
        row.projectId !== scope.projectId,
    )
  )
    return []
  if (
    group.operation !== input.purpose ||
    (order && order.taskId !== taskId) ||
    group.rows.some((row) => referenceMismatch(row, input))
  ) {
    await flagConflict(tx, scope, taskId)
    return []
  }
  return bindSubmittedSpeech(tx, input, group.rows)
}

export async function claimSpeechUsage(
  tx: BusinessTransaction,
  scope: SpeechScope,
  taskId: string,
  usageId: string,
): Promise<boolean> {
  await lockSpeech(tx, scope)
  const matches = await listReservationsByReference(tx, { usageId }, speechTenant(scope))
  const rows = await requireScopedReservations(tx, taskId, scope)
  if (matches.some((row) => row.taskId !== taskId) || rows.some((r) => r.usageId && r.usageId !== usageId)) {
    await flagConflict(tx, scope, taskId)
    return false
  }
  await bindReservationReferences(tx, taskId, scope, { usageId, executionId: null, now: new Date() })
  return true
}

export async function bindModelReceipt(
  tx: BusinessTransaction,
  taskId: string,
  scope: ReservationScope,
  input: ModelReceipt,
) {
  const rows = await requireScopedReservations(tx, taskId, scope)
  let changed = false
  for (const row of rows) {
    const metadata = receiptMetadata(row, input)
    if (row.status !== 'reserved') continue
    const executionId = row.executionId ?? input.executionId
    const usageId = row.usageId ?? input.usageId
    if (
      executionId === row.executionId &&
      usageId === row.usageId &&
      metadata.modelInvocationId === row.metadata?.modelInvocationId &&
      metadata.modelRequestDigest === row.metadata?.modelRequestDigest
    )
      continue
    await tx.budgetReservation.updateMany({
      where: { id: row.id, status: 'reserved' },
      data: { metadata, executionId, usageId, updatedAt: input.now },
    })
    changed = true
  }
  if (changed) await refreshEvidence(tx, rows, input.now)
  return requireScopedReservations(tx, taskId, scope)
}

// 中台按命名空间和原键去重，业务 taskId 还包含用户、项目和用途。
export async function otherModelOwner(
  client: BusinessModels,
  ownerNamespace: string,
  key: string,
  taskId: string,
) {
  const owner = await client.budgetReservation.findFirst({
    where: { ownerNamespace, metadata: { path: ['modelKeyDigest'], equals: key }, taskId: { not: taskId } },
    select: { id: true },
  })
  return owner !== null
}

export async function bindModelRequest(
  tx: BusinessTransaction,
  taskId: string,
  scope: ReservationScope,
  input: ModelBinding,
) {
  const rows = await requireScopedReservations(tx, taskId, scope)
  if (!rows.length || rows.some((row) => row.userId !== input.userId || row.status === 'released')) {
    throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '模型请求预留已失效')
  }
  if (rows.every((row) => row.metadata?.modelRequestDigest === input.proof.modelRequestDigest)) {
    if (rows.some((row) => row.metadata?.modelPriceVersion !== input.proof.modelPriceVersion))
      throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '同一订单不能更换价目版本')
    await updateCallAttempts(tx, rows, input.attemptId, 'submit')
    return true
  }
  if (rows.some((row) => row.metadata?.modelRequestDigest != null)) {
    throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '原单与重放请求不一致')
  }
  // 首次提交的尝试号与预留一起创建。旧单或并发请求无权补写摘要。
  if (!rows.every((row) => firstAttempt(row, input.attemptId))) {
    await markBudgetReview(tx, taskId, scope, 'model_request_unverified', {
      executionId: null,
      usageId: null,
      now: new Date(),
    })
    return false
  }
  for (const row of rows) {
    await tx.budgetReservation.update({
      where: { id: row.id },
      data: { metadata: { ...row.metadata, ...input.proof } },
    })
  }
  return true
}
