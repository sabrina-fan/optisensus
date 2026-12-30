import type { BusinessTransaction } from '@optisensus/database'
import {
  casAccount,
  recordVideoDeltas,
  listReservations,
  videoAccount,
  writeVideoOrder,
  consumeReserved,
} from './budget-access.js'
import { FEE_UNIT } from './budget-cny.js'
import { releaseBudget, settleStep, settleVideoHold } from './budget-lifecycle.js'
import { bindModelReceipt } from './budget-reservation-refs.js'
import { planSettlement } from './budget-scope.js'
import { LedgerAbort, type BudgetAccountRecord, type BudgetReservationRecord } from './budget-records.js'
import type { VideoOrder } from './video-order-types.js'
import type { ModelInvocationView } from './mp-005-views.js'
import type { BudgetedReconcileOutcome } from './budgeted-call-types.js'
import { TaskError } from './task-policy.js'

export type VideoBill = {
  invocation: ModelInvocationView
  calculatedCny?: import('./cny.js').Cny | null
  review?: string
  charge?: { gross: number; refunded: number }
  measured?: Record<string, number>
  released?: boolean
}
function mismatch(): never {
  throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '原单回执不匹配')
}

function accept(order: VideoOrder, i: ModelInvocationView) {
  if (
    order.model !== i.modelId ||
    order.configVersion !== i.configVersion ||
    order.provider !== i.provider ||
    order.profileKey !== i.profileKey ||
    order.operation !== i.purpose ||
    order.inputDigest !== i.inputDigest
  )
    mismatch()
  compareReferences(order, i)
  recordUsage(order, i)
  advanceStatus(order, i)
  order.invocationId = i.invocationId
  order.credentialAlias = i.credentialAlias
  if (i.usageId) order.usageId = i.usageId
  if (i.providerRequestId) order.providerRequestId = i.providerRequestId
  if (order.state === 'submitting') order.state = 'accepted'
}
function compareReferences(order: VideoOrder, i: ModelInvocationView) {
  for (const field of ['invocationId', 'credentialAlias', 'usageId', 'providerRequestId'] as const) {
    if (order[field] && i[field] && order[field] !== i[field]) mismatch()
  }
}

async function settleOther(
  tx: BusinessTransaction,
  order: VideoOrder,
  bill: VideoBill,
  rows: BudgetReservationRecord[],
  now: Date,
) {
  const others = rows.filter((r) => r.unit !== FEE_UNIT && r.status === 'reserved')
  if (!others.length) return
  if (bill.released) {
    await releaseBudget(tx, others, 'platform_released', now)
    return
  }
  if (!bill.measured || !order.usageId) return 'usage_pending'
  const plan = planSettlement(others, bill.measured)
  if (!Array.isArray(plan)) return plan.review
  const input = {
    now,
    executionId: order.providerRequestId ?? '',
    usageId: order.usageId,
    measured: bill.measured,
  }
  for (const step of plan) {
    await settleStep(tx, order.taskId, step, input)
    await consumeReserved(tx, step.reservation, now, step.charge)
  }
  return undefined
}

function checkHold(order: VideoOrder, row?: BudgetReservationRecord) {
  if (order.estimate === null) {
    if (row || order.reservationId) mismatch()
    return
  }
  if (
    !row ||
    row.id !== order.reservationId ||
    row.accountId !== order.accountId ||
    row.estimatedAmount !== (order.meterOnly ? 0 : order.estimate) ||
    row.feeCurrency !== 'CNY'
  )
    mismatch()
  checkHoldState(order, row)
}
function checkHoldState(order: VideoOrder, row: BudgetReservationRecord) {
  if (
    order.gross === null
      ? row.status !== 'reserved'
      : row.status !== 'settled' || row.settledAmount !== order.gross
  )
    mismatch()
}

function exceedsLimit(order: VideoOrder, account: BudgetAccountRecord, net: number) {
  // 自动创建的计量账户用零表示未设限，已有额度仍按净支出告警。
  if (order.meterOnly && account.id.startsWith('meter_') && account.limitAmount === 0) return false
  return net > account.limitAmount
}

async function post(
  tx: BusinessTransaction,
  order: VideoOrder,
  bill: NonNullable<VideoBill['charge']>,
  row: BudgetReservationRecord | undefined,
  now: Date,
) {
  checkHold(order, row)
  const delta = computeDelta(order, bill, row)
  if (typeof delta === 'string') return delta
  const { first, refund, debit, held } = delta
  const account = await videoAccount(tx, order)
  if (account.id !== order.accountId || account.reservedAmount < held) mismatch()
  if (!Number.isSafeInteger(account.settledAmount + debit)) return 'charge_overflow'
  order.state = 'confirmed'
  order.gross = bill.gross
  order.refunded = bill.refunded
  if (!first && !refund) return
  order.overBudget = exceedsLimit(
    order,
    account,
    account.settledAmount + debit - account.reversedAmount - refund,
  )
  order.balanceBefore = account.settledAmount
  if (row) await settleVideoHold(tx, row, order, now)
  await writeVideoOrder(tx, order)
  await recordVideoDeltas(tx, order, first, refund, now)
  await casAccount(tx, account.id, now, () => ({
    result: null,
    data: {
      reservedAmount: { decrement: BigInt(held) },
      settledAmount: { increment: BigInt(debit) },
      reversedAmount: { increment: BigInt(refund) },
    },
  }))
  return undefined
}

export async function applyVideoBill(
  tx: BusinessTransaction,
  order: VideoOrder,
  bill: VideoBill,
): Promise<BudgetedReconcileOutcome> {
  accept(order, bill.invocation)
  if (bill.calculatedCny) order.calculatedCny = bill.calculatedCny
  const now = new Date()
  const rows = await listReservations(tx, order.taskId)
  if (rows.length)
    await bindModelReceipt(tx, order.taskId, order.scope, {
      modelInvocationId: bill.invocation.invocationId,
      usageId: order.usageId ?? null,
      executionId: order.providerRequestId ?? null,
      now,
    })
  const pending = await settleUnits(tx, order, bill, rows, now)
  const issue = bill.charge
    ? await post(
        tx,
        order,
        bill.charge,
        rows.find((r) => r.unit === FEE_UNIT),
        now,
      )
    : bill.review
  order.review = issue ?? pending ?? (order.gross === null ? 'cost_pending' : null)
  await writeVideoOrder(tx, order)
  return order.review ? { kind: 'review', reason: order.review } : { kind: 'settled' }
}

function computeDelta(
  order: VideoOrder,
  bill: NonNullable<VideoBill['charge']>,
  row?: BudgetReservationRecord,
) {
  const first = order.gross === null
  if (!first && bill.gross !== order.gross) return 'charge_conflict'
  if (bill.refunded > bill.gross || bill.refunded < order.refunded) return 'refund_conflict'
  // 人工冲正占用同一可退余额，后到的累计退款只补尚未冲正部分。
  const reversed = row?.reversedAmount ?? order.refunded
  const refund = Math.max(0, bill.refunded - reversed)
  const debit = first ? bill.gross : 0
  const held = first ? videoHold(order) : 0
  return { first, refund, debit, held }
}

// 其他单位超额时保留原预留待核，不丢弃同一回执已经确认的人民币实扣。
async function settleUnits(
  tx: BusinessTransaction,
  order: VideoOrder,
  bill: VideoBill,
  rows: BudgetReservationRecord[],
  now: Date,
) {
  if (!rows.some((row) => row.unit !== FEE_UNIT && row.status === 'reserved')) return
  await tx.$queryRaw`SAVEPOINT video_units`
  try {
    const result = await settleOther(tx, order, bill, rows, now)
    await tx.$queryRaw`RELEASE SAVEPOINT video_units`
    return result
  } catch (error) {
    if (!(error instanceof LedgerAbort)) throw error
    await tx.$queryRaw`ROLLBACK TO SAVEPOINT video_units`
    await tx.$queryRaw`RELEASE SAVEPOINT video_units`
    return error.reason
  }
}
function advanceStatus(order: VideoOrder, i: ModelInvocationView) {
  if (order.invocationStatus && !['running', 'pending'].includes(order.invocationStatus)) return
  order.invocationStatus = i.status
  if (
    i.provider === 'jimeng' &&
    ['pending', 'running'].includes(i.status) &&
    i.error?.code === 'JIMENG_NEED_LOGIN'
  )
    order.statusReason = 'JIMENG_NEED_LOGIN'
  else delete order.statusReason
}

function recordUsage(order: VideoOrder, i: ModelInvocationView) {
  if (order.meterOnly && i.usage) order.usage = i.usage
}
function videoHold(order: VideoOrder) {
  return order.meterOnly ? 0 : (order.estimate ?? 0)
}
