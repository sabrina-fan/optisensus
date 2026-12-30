import { randomUUID } from 'node:crypto'
import { FEE_UNIT } from './budget-cny.js'
import type { VideoOrder } from './video-order-types.js'

export function videoReviewEntry(order: VideoOrder) {
  const id = 'video:' + order.taskId
  const { taskId, accountId, userId, model, reservationId, scope } = order
  return {
    ...scope,
    id,
    taskId,
    accountId,
    userId,
    model,
    reservationId,
    unit: 'provider_fee_micros' as const,
    feeCurrency: 'CNY' as const,
    kind: 'review' as const,
    reason: 'video_order',
    idempotencyKey: id,
  }
}

function videoLedgerBase(order: VideoOrder, now: Date) {
  const { reservationId, scope, userId, model, accountId, taskId } = order
  return {
    ...scope,
    userId,
    model,
    accountId,
    taskId,
    reservationId,
    unit: FEE_UNIT,
    feeCurrency: 'CNY' as const,
    reason: 'project_confirmed_video',
    createdAt: now,
  }
}

export function videoSettlementEntry(order: VideoOrder, now: Date) {
  if (order.gross === null) return null
  return {
    ...videoLedgerBase(order, now),
    id: 'bldg_' + randomUUID(),
    kind: 'settle' as const,
    reservedDelta: order.meterOnly ? 0n : -BigInt(order.estimate ?? 0),
    settledDelta: BigInt(order.gross),
    idempotencyKey: 'video:charge:' + order.taskId,
  }
}

export function videoRefundEntry(order: VideoOrder, refund: number, now: Date) {
  if (refund === 0) return null
  return {
    ...videoLedgerBase(order, now),
    id: 'bldg_' + randomUUID(),
    kind: 'reversal' as const,
    reversedDelta: BigInt(refund),
    idempotencyKey: 'video:refund:' + order.taskId + ':' + order.refunded,
  }
}
