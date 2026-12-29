import assert from 'node:assert/strict'
import { createApiClient } from './identity-http-client.mts'
import { openingIdFor } from './permissions-http-flow.mts'
import { jpegBody, taskOf, type TaskHarness, type TaskScenario } from './tasks-http-harness.mts'
import { bodyOf, type LedgerView, type ReservationView, type UsageClient } from './usage-http-harness.mts'

export const FEE = 'provider_fee_micros'
export const DURATION = 'compute_ms'

export type ReviewQueueItem = {
  reviewId: string
  taskId: string
  projectId: string
  userId: string
  model: string
  status: string
  reason: string
  version: number
  reservationCount: number
  units: string[]
}

type ReviewActionView = {
  id: string
  reviewId: string
  taskId: string
  actorUserId: string
  action: string
  reason: string
  basis: string
  amounts: { reservationId: string; amount: number }[]
  idempotencyKey: string
  traceId: string
  beforeStatus: string
  afterStatus: string
}

export type ReviewDetail = {
  review: {
    reviewId: string
    status: string
    reason: string
    version: number
    reservations: (ReservationView & {
      reviewId?: string
      reviewStatus?: string
      reviewVersion?: number
    })[]
  }
  actions: ReviewActionView[]
  accounts: { unit: string; reservedAmount: number; settledAmount: number; reversedAmount: number }[]
  ledgerEntries: LedgerView[]
  reconciliation: { consistent: boolean }
}

export type ReviewActionResult = ReviewDetail & {
  replayed: boolean
  action: ReviewActionView
}

export type PendingReview = {
  taskId: string
  executionId: string
  reviewId: string
}

export async function createPendingReview(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  input: {
    readonly model: string
    readonly taskKind: string
    readonly intentKey: string
    readonly limits?: { readonly fee: number; readonly duration: number }
  },
): Promise<PendingReview> {
  await u.configure(sc, {
    model: input.model,
    taskKind: input.taskKind,
    limits: input.limits ?? { fee: 5000, duration: 5000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const created = taskOf(await h.createTask(sc, jpegBody(input.intentKey, { taskKind: input.taskKind })), 201)
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.ok(accepted.executionId)
  h.simulator.setUsageTotals(accepted.executionId, [
    { unit: FEE, measured: null, estimated: 360, unknownCount: 1 },
    { unit: DURATION, measured: null, estimated: 1200, unknownCount: 1 },
  ])
  h.simulator.complete(accepted.executionId)
  assert.equal(taskOf(await h.postAction(sc, created.id, 'reconcile'), 200).status, 'succeeded')
  const queue = bodyOf(
    await h.usage(sc, 'GET', `/reviews?projectId=${sc.project.id}&taskId=${created.id}`),
    200,
  )
  const reviews = queue.reviews as ReviewQueueItem[]
  assert.equal(reviews.length, 1)
  assert.ok(reviews[0]?.reviewId)
  return {
    taskId: created.id,
    executionId: accepted.executionId,
    reviewId: reviews[0].reviewId,
  }
}

export async function reviewDetail(
  h: TaskHarness,
  sc: TaskScenario,
  reviewId: string,
  projectId = sc.project.id,
): Promise<ReviewDetail> {
  return bodyOf(
    await h.usage(sc, 'GET', `/reviews/${reviewId}?projectId=${projectId}`),
    200,
  ) as unknown as ReviewDetail
}

export function reviewActionBody(
  sc: TaskScenario,
  projectId: string,
  action: 'review' | 'release' | 'settle' | 'reverse',
  idempotencyKey: string,
  amounts?: readonly Record<string, unknown>[],
  expectedVersion = 1,
) {
  return {
    entitlementId: openingIdFor(sc.group.namespace),
    projectId,
    expectedVersion,
    action,
    reason: `synthetic_${action}_reason`,
    basis: `synthetic_${action}_basis`,
    idempotencyKey,
    ...(amounts === undefined ? {} : { amounts }),
  }
}

export async function applyReviewAction(
  h: TaskHarness,
  sc: TaskScenario,
  reviewId: string,
  body: Record<string, unknown>,
  traceId?: string,
) {
  if (traceId === undefined) {
    return h.usage(sc, 'POST', `/reviews/${reviewId}/actions`, body)
  }
  const usagePath = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/usage`
  return createApiClient(h.base).request(`${usagePath}/reviews/${reviewId}/actions`, {
    method: 'POST',
    cookie: sc.group.account.cookie,
    headers: { 'X-Trace-Id': traceId },
    body,
  })
}
