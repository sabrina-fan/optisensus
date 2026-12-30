import { metered } from './model-meter-account.js'
import { randomUUID } from 'node:crypto'
import type { BusinessTransaction, ConnectedBusinessClient } from '@optisensus/database'
import { accessFail } from './access-policy.js'
import {
  meterAccount,
  canReserve,
  listReservations,
  videoAccount,
  videoOpening,
  videoByKey,
  videoByInvocation,
  writeVideoOrder,
} from './budget-access.js'
import { FEE_UNIT } from './budget-cny.js'
import { lockedBudget, reservationAccounts, reserveRule, releaseBudgetInScope } from './budget-lifecycle.js'
import { bindModelRequest, otherModelOwner } from './budget-reservation-refs.js'
import type { PricingRuleRecord } from './budget-records.js'
import { confirmedRule } from './task-budget-call-policy.js'
import { TaskError } from './task-policy.js'
import type { VideoOwner, VideoIntent, VideoOrder, VideoPrice, VideoProof } from './video-order-types.js'
import { applyVideoBill, type VideoBill } from './video-order-ledger.js'
import type { BudgetedCallHandle } from './budgeted-call-types.js'
type VideoHandle = BudgetedCallHandle & { video: VideoOrder }

export function videoConflict(): never {
  accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '视频原单不一致', 409, 'video_conflict')
}

function dynamicRule(rule: PricingRuleRecord, amount: number | null): PricingRuleRecord {
  const fee = rule.terms.find((t) => t.unit === FEE_UNIT)
  if (fee && (fee.feeCurrency !== 'CNY' || fee.multiplierNumerator !== fee.multiplierDenominator))
    throw new TaskError('BUDGET_CONFLICT', '视频人民币结算规则不匹配')
  const terms = rule.terms.filter((t) => t.unit !== FEE_UNIT)
  if (amount !== null)
    terms.push({
      id: fee?.id ?? rule.id,
      ruleId: rule.id,
      unit: FEE_UNIT,
      feeCurrency: 'CNY',
      estimateAmount: amount,
      multiplierNumerator: 1,
      multiplierDenominator: 1,
    })
  return { ...rule, terms: terms.sort((a, b) => a.unit.localeCompare(b.unit)) }
}

async function verifyOwner(tx: BusinessTransaction, order: VideoOrder, owner: VideoOwner) {
  const { workspaceId, ownerNamespace, workbench, projectId } = owner.scope
  const s = order.scope
  if (
    s.workspaceId !== workspaceId ||
    s.ownerNamespace !== ownerNamespace ||
    s.workbench !== workbench ||
    s.projectId !== projectId ||
    order.userId !== owner.userId
  )
    videoConflict()
  if ((await videoOpening(tx, order)) !== order.entitlementId) videoConflict()
}

async function original(tx: BusinessTransaction, input: VideoIntent, includeRejected = false) {
  const prior = await videoByKey(tx, input.scope.ownerNamespace, input.keyDigest)
  if (!prior) return
  if (
    prior.taskId !== input.taskId ||
    prior.requestDigest !== input.requestDigest ||
    prior.configVersion !== input.configVersion ||
    prior.model !== input.model ||
    (!includeRejected && prior.state === 'rejected')
  )
    videoConflict()
  await verifyOwner(tx, prior, input)
  return prior
}

async function handle(tx: BusinessTransaction, video: VideoOrder, fresh = false): Promise<VideoHandle> {
  const { scope, userId, taskId } = video
  return {
    scope,
    userId,
    taskId,
    active: true,
    video,
    ...(fresh && { attemptId: video.attemptId }),
    reservations: await listReservations(tx, taskId),
  }
}

async function budget(tx: BusinessTransaction, price: VideoPrice) {
  const { scope, userId, model, operation, taskId } = price
  const { workspaceId, ownerNamespace, workbench } = scope
  const request = { taskKind: 'model_invocation', operation }
  const key = 'pricing:' + JSON.stringify({ workspaceId, ownerNamespace, workbench, ...request })
  await tx.$queryRaw`VALUES (pg_advisory_xact_lock_shared(hashtext(${key})::bigint)::text)`
  const input = { scope, userId, model, request, taskId, now: new Date() }
  if (metered(input)) {
    const entitlementId = await videoOpening(tx, price)
    const account = await meterAccount(tx, input, model, false)
    const rule = dynamicRule(await confirmedRule(tx, input), price.estimate)
    const proof: VideoProof = {
      ...price,
      meterOnly: true,
      entitlementId,
      accountId: account.id,
      pricingRuleId: rule.id,
    }
    return { input, rule, proof, available: account.available }
  }
  const account = await videoAccount(tx, price)
  const entitlementId = await videoOpening(tx, price)
  if (!canReserve(account, Math.max(1, price.estimate ?? 1)))
    throw new TaskError('BUDGET_EXCEEDED', '用户预算不足，暂停提交')
  const rule = dynamicRule(await confirmedRule(tx, input), price.estimate)
  await reservationAccounts(tx, input, rule)
  const proof: VideoProof = { ...price, entitlementId, accountId: account.id, pricingRuleId: rule.id }
  return {
    input,
    rule,
    proof,
    available:
      account.limitAmount - account.reservedAmount - (account.settledAmount - account.reversedAmount),
  }
}

async function admit(tx: BusinessTransaction, expected: VideoProof) {
  const { taskId, keyDigest, scope } = expected
  await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtext(${'model:' + keyDigest})::bigint)::text)`
  const prior = await original(tx, expected)
  if (prior) return handle(tx, prior)
  if (
    (await listReservations(tx, taskId)).length ||
    (await otherModelOwner(tx, scope.ownerNamespace, keyDigest, taskId))
  )
    videoConflict()
  const { input, rule, proof } = await budget(tx, expected)
  verifyProof(expected, proof)
  const attemptId = randomUUID()
  const rows = await reserveRule(tx, { ...input, attemptId, modelKeyDigest: keyDigest }, rule)
  if (
    rows.length &&
    !(await bindModelRequest(tx, taskId, scope, {
      attemptId,
      userId: proof.userId,
      proof: {
        modelInputDigest: proof.inputDigest,
        modelRequestDigest: proof.requestDigest,
        modelPriceVersion: proof.priceVersion,
        modelProfileKey: proof.profileKey,
      },
    }))
  )
    videoConflict()
  const video: VideoOrder = {
    ...proof,
    attemptId,
    reservationId: rows.find((r) => r.unit === FEE_UNIT)?.id ?? null,
    state: 'submitting',
    review: 'awaiting_receipt',
    gross: null,
    refunded: 0,
  }
  await writeVideoOrder(tx, video, true)
  return handle(tx, video, true)
}

function videoQueries(db: ConnectedBusinessClient) {
  return {
    opening: (owner: VideoOwner) => db.$transaction((tx) => videoOpening(tx, owner)),
    due: () =>
      db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          { video_order: VideoOrder }[]
        >`SELECT business.claim_video_checks() AS video_order`
        return rows.map((r) => r.video_order)
      }),
    history: (owner: VideoOwner) =>
      db.$transaction(async (tx) => {
        const entitlement = await videoOpening(tx, owner)
        const { userId, scope } = owner
        const [row] = await tx.$queryRaw<
          { column1: VideoOrder[] | null }[]
        >`VALUES (business.project_video_history(${scope.ownerNamespace},${scope.projectId},${userId}))`
        return (row?.column1 ?? []).filter((order) => order.entitlementId === entitlement)
      }),
  }
}
export function videoOrderStore(db: ConnectedBusinessClient) {
  return {
    ...videoQueries(db),
    preview: (price: VideoPrice) =>
      db.$transaction(async (tx) => {
        const { proof, available } = await budget(tx, price)
        return { proof, available }
      }),
    reserve: (price: VideoProof) => lockedBudget(db, price.taskId, (tx) => admit(tx, price)),
    async find(intent: VideoIntent) {
      return db.$transaction(async (tx) => {
        const order = await original(tx, intent, true)
        return order ? handle(tx, order) : null
      })
    },
    async byKey(owner: VideoOwner, key: string, taskId: string) {
      return db.$transaction(async (tx) => {
        const order = await videoByKey(tx, owner.scope.ownerNamespace, key)
        if (!order) return null
        if (order.taskId !== taskId || order.state === 'rejected') videoConflict()
        await verifyOwner(tx, order, owner)
        return handle(tx, order)
      })
    },
    async byInvocation(owner: VideoOwner, id: string) {
      return db.$transaction(async (tx) => {
        const order = await videoByInvocation(tx, owner.scope.ownerNamespace, id)
        if (!order) return null
        await verifyOwner(tx, order, owner)
        return handle(tx, order)
      })
    },
    async observe(order: VideoOrder, bill: VideoBill) {
      return lockedBudget(db, order.taskId, async (tx) => {
        const current = await original(tx, order)
        if (!current) videoConflict()
        return applyVideoBill(tx, current, bill)
      })
    },
    async failure(video: VideoOrder, attemptId: string | undefined, reason: string, reject: boolean) {
      return lockedBudget(db, video.taskId, async (tx) => {
        const order = await original(tx, video)
        if (!order || order.attemptId !== attemptId || order.state !== 'submitting') return false
        if (reject && order.review === 'awaiting_receipt') {
          const rows = await listReservations(tx, video.taskId)
          if (rows.length) {
            const released = await releaseBudgetInScope(tx, video.taskId, video.scope, reason, {
              attemptId,
              now: new Date(),
            })
            if (released.length !== rows.length) videoConflict()
          }
          order.state = 'rejected'
        }
        await writeVideoOrder(tx, { ...order, review: reason })
        return order.state === 'rejected'
      })
    },
  }
}

function verifyProof(expected: VideoProof, proof: VideoProof) {
  if (expected.pricingRuleId !== proof.pricingRuleId)
    throw new TaskError('PRICING_RULE_CHANGED', '确认的定价规则已变化')
  if (expected.entitlementId !== proof.entitlementId || expected.accountId !== proof.accountId)
    videoConflict()
}
