import { meterVideo, awaitingCharge } from './video-meter.ts'
import { legacyMicros } from '../budget-cny.ts'
import {
  videoBudget,
  quoteDigest,
  plannedQuote,
  conflictsWithLocalPrice,
  quoteConflict,
} from './video-quote.ts'
import { quoteVersion } from './generation-invocation.ts'
import { assertBudgetUnit, quoteAmount, displayFee } from './money.ts'
import { assertReserveVideo } from './model-video.ts'
import { checkCreditLimit } from './credit-plan.ts'
import {
  JM_BUDGET_UNIT,
  jmLedgerTaskKey,
  quoteSignature,
  reservationShortfall,
  resolvePricingRuleForProfile,
  segmentGenerationProfile,
  sha256Hex,
  taskBudgetUsed,
} from './budget-estimate.ts'
import {
  loadBudgetDetail,
  loadTaskWithMedia,
  pricingRulesFromRecords,
  requireLiveModel,
} from './budget-ops-helpers.ts'
import type { ReserveBudgetBodyInput, TaskBudgetUpdateInput } from './budget-policy.ts'
import { buildRequestMetadata, finishBudgetOutcome, type BudgetOpOutcome } from './budget-settle.ops.ts'
import type { JmBudgetDetailView } from './budget-views.ts'
import { JmError } from './errors.ts'
import { requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import type { JmBudgetLedgerTx } from '../jm-budget-ledger.ts'
import type { JmSegment, JmTaskMediaRecord, JmTaskRecord } from './types.ts'

export { markSegmentBudgetReview, releaseSegmentBudget, settleSegmentBudget } from './budget-user.ops.ts'
export { reverseSegmentBudget, type BudgetOpOutcome } from './budget-settle.ops.ts'

export async function readTaskBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[]; budget: JmBudgetDetailView }> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const [media, budget] = await Promise.all([
    deps.store.taskMediaFor(task.id, context.scope),
    videoBudget(deps, context, task),
  ])
  return { task, media, budget }
}

export async function updateTaskBudgetCap(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: TaskBudgetUpdateInput,
): Promise<BudgetOpOutcome> {
  const updated = await deps.store.withTaskBudgetLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    if (task.version !== input.expectedVersion) {
      throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
    }
    assertBudgetUnit(task, input)
    const committed = taskBudgetUsed(task)
    if (input.budget < Math.max(1, committed)) {
      throw new JmError(
        'JM_BUDGET_INVALID',
        committed > 0
          ? `预算不能低于已预留或已结算金额（${displayFee(task, committed)}）`
          : '任务预算必须为大于 0 的整数',
      )
    }
    checkCreditLimit(task, input.creditBudget)
    return tx.updateTaskBudget({ ...input, now: deps.now() })
  })
  const loaded = await loadTaskWithMedia(deps, context, updated)
  return { ...loaded, budget: await loadBudgetDetail(deps, context, updated) }
}

function findSegment(task: JmTaskRecord, segmentIndex: number): JmSegment {
  const found = task.segments.find((segment, pos) => {
    const idx = typeof segment.index === 'number' && Number.isInteger(segment.index) ? segment.index : pos + 1
    return idx === segmentIndex
  })
  if (!found) throw new JmError('JM_SEGMENTS_INVALID', `第${segmentIndex}段不存在`)
  return found
}

function assertReserveAllowed(task: JmTaskRecord, input: ReserveBudgetBodyInput): void {
  if (input.expectedVersion !== undefined && task.version !== input.expectedVersion) {
    throw new JmError('JM_TASK_CONFLICT', '任务已变化，请刷新后重试')
  }
  const replacement = task.generationState?.records.some(
    (r) => r.budgetRequestKey === input.idempotencyKey && r.mode === 'replace',
  )
  const active = task.budgetRequests.find(
    (req) =>
      req.segmentIndex === input.segmentIndex &&
      (req.status === 'reserved' ||
        (req.status === 'review_required' && !(replacement && awaitingCharge(task, req)))),
  )
  if (active) {
    throw new JmError('JM_SEGMENT_BUDGET_ACTIVE', `第${input.segmentIndex}段已有未决预留，请勿重复占额`)
  }
}

function assertTaskBudget(task: JmTaskRecord, estimatedAmount: number, hasQuote: boolean, metered: boolean) {
  const used = taskBudgetUsed(task)
  if (!metered && hasQuote && used >= task.budget)
    throw new JmError('JM_TASK_BUDGET_EXCEEDED', '任务额度已耗尽')
  const shortfall = reservationShortfall(task.budget, used, estimatedAmount)
  if (!metered && shortfall > 0) {
    throw new JmError(
      'JM_TASK_BUDGET_EXCEEDED',
      `任务预算不足（差额 ${displayFee(task, shortfall)}），已暂停下一次付费提交`,
    )
  }
}

async function prepareFreshReserve(
  tx: JmBudgetLedgerTx,
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: ReserveBudgetBodyInput,
) {
  assertReserveAllowed(task, input)
  const model = await requireLiveModel(deps, context, task)
  const segment = findSegment(task, input.segmentIndex)
  const durationSec = typeof segment.duration === 'number' ? Math.trunc(segment.duration) : 0
  if (durationSec <= 0) throw new JmError('JM_SEGMENTS_INVALID', '分段时长无效')
  const profile = segmentGenerationProfile(task.kind, input.segmentIndex, task.modelParameters)
  assertReserveVideo(model, task, input.segmentIndex, profile.resolution, input.idempotencyKey)
  const rules = pricingRulesFromRecords(await tx.findActivePricingRules(), task.feeCurrency)
  const local = resolvePricingRuleForProfile(rules, model.modelId, profile.resolution)
  const quote = await quoteVersion(deps, context, task, input.idempotencyKey)
  const base = quoteSignature(task, segment, profile, local)
  // 手动预留没有生成记录，按预览规格核对本地价，仍使用原预留签名。
  const preview =
    !quote && local
      ? await plannedQuote(deps, context, task, { index: input.segmentIndex, quote_signature: base })
      : null
  const signature = quote ? quoteDigest(base, quote) : base
  assertReserveQuote(input, signature, quote ?? preview, local, durationSec)
  const { pricing, estimatedAmount, rule } = resolveCharge(local, quote, durationSec)
  const metered = !!quote && meterVideo(task)
  assertTaskBudget(task, estimatedAmount, !!quote, metered)
  return {
    metered,
    model,
    modelId: model.modelId,
    durationSec,
    profile,
    rule,
    signature,
    estimatedAmount,
    pricing,
  }
}

type ReserveLedgerInput = {
  readonly tx: JmBudgetLedgerTx
  readonly context: JmProjectContext
  readonly jmTaskId: string
  readonly ledgerTaskKey: string
  readonly prepared: Awaited<ReturnType<typeof prepareFreshReserve>>
  readonly now: Date
}

async function reserveInLedger(input: ReserveLedgerInput) {
  try {
    return await input.tx.reserveJmBudget({
      workspaceId: input.context.scope.workspaceId,
      ownerNamespace: input.context.scope.ownerNamespace,
      workbench: input.context.scope.workbench,
      projectId: input.context.scope.projectId,
      userId: input.context.userId,
      model: input.prepared.modelId,
      unit: JM_BUDGET_UNIT,
      feeCurrency: input.prepared.rule.feeCurrency ?? null,
      ledgerTaskKey: input.ledgerTaskKey,
      jmTaskId: input.jmTaskId,
      pricingRuleId: input.prepared.rule.id,
      estimatedAmount: input.prepared.estimatedAmount,
      multiplierNumerator:
        input.prepared.rule.feeCurrency === 'CNY' ? 1 : input.prepared.rule.multiplierNumerator,
      multiplierDenominator:
        input.prepared.rule.feeCurrency === 'CNY' ? 1 : input.prepared.rule.multiplierDenominator,
      now: input.now,
    })
  } catch (error) {
    mapReserveError(error)
  }
}

function mapReserveError(error: unknown): never {
  if (error instanceof JmError) throw error
  const mapped = mapTaskBudgetError(error)
  throw mapped
}

import { mapTaskBudgetError } from './budget-ops-helpers.ts'

export async function reserveSegmentBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: ReserveBudgetBodyInput,
): Promise<BudgetOpOutcome> {
  const digest = sha256Hex({ taskId, segmentIndex: input.segmentIndex, idempotencyKey: input.idempotencyKey })
  const ledgerTaskKey = jmLedgerTaskKey(taskId, input.idempotencyKey)
  const budget = await deps.budget()
  const result = await budget.withJmBudgetLock(taskId, context.scope, async (tx) => {
    await tx.lockGeneration()
    const task = await deps.store.taskById(taskId, context.scope)
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    const existing = task.budgetRequests.find((req) => req.idempotencyKey === input.idempotencyKey)
    if (existing) return existingOrder(task, existing, digest)
    if (await tx.reservationForTaskKey(ledgerTaskKey)) {
      throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '该预留键已有原单，不能跨轮次重复使用')
    }
    const prepared = await prepareFreshReserve(tx, deps, context, task, input)
    const pricing = prepared.pricing
    const now = deps.now()
    const unknown = 'priceSource' in pricing && pricing.priceSource === 'unknown'
    const reserved =
      unknown || prepared.metered
        ? null
        : await reserveInLedger({
            tx,
            context,
            jmTaskId: task.id,
            ledgerTaskKey,
            prepared,
            now,
          })
    const request = buildRequestMetadata({
      task,
      body: input,
      digest,
      ledgerTaskKey,
      durationSec: prepared.durationSec,
      modelId: prepared.modelId,
      modelConfigVersion: prepared.model.configVersion,
      profile: prepared.profile,
      rule: prepared.rule,
      signature: prepared.signature,
      reservation: reserved?.reservation ?? null,
      nowIso: now.toISOString(),
    })
    if (!reserved) return recordUnheld(tx, task, { ...request, ...pricing }, prepared.estimatedAmount, now)
    await tx.updateReservationMetadata(
      ledgerTaskKey,
      { ...request, ...pricing, roundNumber: task.roundNumber },
      now,
    )
    const saved = await tx.hydrateTask(task)
    return { task: saved, requestId: request.idempotencyKey, replayed: reserved.kind === 'replayed' }
  })
  return finishBudgetOutcome(deps, context, result)
}

function assertReserveQuote(
  input: ReserveBudgetBodyInput,
  signature: string,
  current: Awaited<ReturnType<typeof quoteVersion>>,
  local: ReturnType<typeof resolvePricingRuleForProfile>,
  duration: number,
) {
  if (input.expectedQuoteSignature && input.expectedQuoteSignature !== signature)
    throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '分段或价格已变，请重新核价')
  if (current && conflictsWithLocalPrice(current, local?.ratePerSecond ?? null, duration))
    throw new JmError('JM_BUDGET_REQUEST_CONFLICT', quoteConflict)
}

function resolveCharge(
  local: ReturnType<typeof resolvePricingRuleForProfile>,
  quote: Awaited<ReturnType<typeof quoteVersion>>,
  duration: number,
) {
  if (!quote) {
    if (!local) throw new JmError('JM_PRICING_RULE_MISSING', '缺少平台价目规则')
    return {
      rule: local,
      estimatedAmount: quoteAmount(local.ratePerSecond, duration),
      pricing: {},
    }
  }
  const amount = legacyMicros(quote.estimatedCny, undefined)
  const rule = {
    id: 'video:' + quote.priceVersion,
    feeCurrency: 'CNY' as const,
    version: 1,
    ratePerSecond: 0,
    multiplierNumerator: 1,
    multiplierDenominator: 1,
  }
  return {
    rule,
    estimatedAmount: amount ?? 0,
    pricing: {
      expectedPriceVersion: quote.priceVersion,
      ...(quote.priceSource && { priceSource: quote.priceSource }),
    },
  }
}
async function recordUnheld(
  tx: JmBudgetLedgerTx,
  task: JmTaskRecord,
  request: ReturnType<typeof buildRequestMetadata>,
  estimatedAmount: number,
  now: Date,
) {
  const saved = await tx.saveUnheld(
    task,
    {
      ...request,

      roundNumber: task.roundNumber,
      feeCurrency: 'CNY',
      status: 'review_required',
      estimatedAmount,
      reservedAmount: 0,
      settledAmount: 0,
      reversedAmount: 0,
      measuredQuantity: null,
      executionId: null,
      usageId: null,
      reviewReason: 'platform_usage_cost_pending',
      releaseReason: null,
      updatedAt: now.toISOString(),
      settledAt: null,
      releasedAt: null,
    },
    now,
  )
  return { task: saved, requestId: request.idempotencyKey, replayed: false }
}

function existingOrder(task: JmTaskRecord, existing: JmTaskRecord['budgetRequests'][number], digest: string) {
  if (existing.requestDigest !== digest) {
    throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '同一幂等键不能用于不同的预留参数')
  }
  return { task, requestId: existing.idempotencyKey, replayed: true }
}
