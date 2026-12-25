import {
  JM_BUDGET_UNIT,
  jmLedgerTaskKey,
  quoteSignature,
  resolvePricingRuleForProfile,
  segmentGenerationProfile,
  sha256Hex,
  taskCommittedAmount,
} from './budget-estimate.ts'
import {
  loadBudgetDetail,
  loadTaskWithMedia,
  mapTaskBudgetError,
  pricingRulesFromRecords,
  replaceRequest,
  selectedModelInfo,
} from './budget-ops-helpers.ts'
import type { ReserveBudgetBodyInput, TaskBudgetUpdateInput } from './budget-policy.ts'
import {
  buildRequestFromReservation,
  finishBudgetOutcome,
  type BudgetOpOutcome,
} from './budget-settle.ops.ts'
import type { JmBudgetDetailView } from './budget-views.ts'
import { JmError } from './errors.ts'
import { requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import type { JmSegment, JmTaskMediaRecord, JmTaskRecord } from './types.ts'

export {
  markSegmentBudgetReview,
  releaseSegmentBudget,
  reverseSegmentBudget,
  settleSegmentBudget,
  type BudgetOpOutcome,
} from './budget-settle.ops.ts'

export async function readTaskBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
): Promise<{ task: JmTaskRecord; media: JmTaskMediaRecord[]; budget: JmBudgetDetailView }> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const [media, budget] = await Promise.all([
    deps.store.taskMediaFor(task.id, context.scope),
    loadBudgetDetail(deps, context, task),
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
    const committed = taskCommittedAmount(task.budgetRequests)
    if (input.budget < Math.max(1, committed)) {
      throw new JmError(
        'JM_BUDGET_INVALID',
        committed > 0 ? `预算不能低于已预留或已结算金额（${committed}）` : '任务预算必须为大于 0 的整数',
      )
    }
    return tx.saveBudgetState({
      budgetRequests: task.budgetRequests,
      spent: committed,
      budget: input.budget,
      now: deps.now(),
    })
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
  const active = task.budgetRequests.find(
    (req) =>
      req.segmentIndex === input.segmentIndex &&
      (req.status === 'reserved' || req.status === 'review_required'),
  )
  if (active) {
    throw new JmError('JM_SEGMENT_BUDGET_ACTIVE', `第${input.segmentIndex}段已有未决预留，请勿重复占额`)
  }
}

async function prepareFreshReserve(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  input: ReserveBudgetBodyInput,
) {
  assertReserveAllowed(task, input)
  const model = await selectedModelInfo(deps, context, task)
  if (!model.modelId) throw new JmError('JM_MODEL_REQUIRED', '请先选择可用视频生成模型')
  const segment = findSegment(task, input.segmentIndex)
  const durationSec = typeof segment.duration === 'number' ? Math.trunc(segment.duration) : 0
  if (durationSec <= 0) throw new JmError('JM_SEGMENTS_INVALID', '分段时长无效')
  const profile = segmentGenerationProfile(task.kind, input.segmentIndex, task.modelParameters)
  const ledger = await deps.budget()
  const rules = pricingRulesFromRecords(await ledger.findActiveJmPricingRules(context.scope))
  const rule = resolvePricingRuleForProfile(rules, model.modelId, profile.resolution)
  if (!rule) throw new JmError('JM_PRICING_RULE_MISSING', '尚未配置平台 API 价目规则，已暂停下一次付费提交')
  const signature = quoteSignature(task, segment, profile, rule)
  if (input.expectedQuoteSignature && input.expectedQuoteSignature !== signature) {
    throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '分段时长或参数已变化，报价已失效，请重新核价后预留')
  }
  const estimatedAmount = rule.ratePerSecond * durationSec
  const committed = taskCommittedAmount(task.budgetRequests)
  if (committed + estimatedAmount > task.budget) {
    throw new JmError(
      'JM_TASK_BUDGET_EXCEEDED',
      `任务预算不足（差额 ${committed + estimatedAmount - task.budget}），已暂停下一次付费提交`,
    )
  }
  return { model, modelId: model.modelId, durationSec, profile, rule, signature, estimatedAmount, ledger }
}

async function reserveInLedger(
  context: JmProjectContext,
  ledgerTaskKey: string,
  prepared: Awaited<ReturnType<typeof prepareFreshReserve>>,
  now: Date,
) {
  try {
    return await prepared.ledger.reserveJmBudget({
      workspaceId: context.scope.workspaceId,
      ownerNamespace: context.scope.ownerNamespace,
      workbench: context.scope.workbench,
      projectId: context.scope.projectId,
      userId: context.userId,
      model: prepared.modelId,
      unit: JM_BUDGET_UNIT,
      ledgerTaskKey,
      pricingRuleId: prepared.rule.id,
      estimatedAmount: prepared.estimatedAmount,
      multiplierNumerator: prepared.rule.multiplierNumerator,
      multiplierDenominator: prepared.rule.multiplierDenominator,
      now,
    })
  } catch (error) {
    mapTaskBudgetError(error)
  }
}

export async function reserveSegmentBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  input: ReserveBudgetBodyInput,
): Promise<BudgetOpOutcome> {
  const digest = sha256Hex({ taskId, segmentIndex: input.segmentIndex, idempotencyKey: input.idempotencyKey })
  const ledgerTaskKey = jmLedgerTaskKey(taskId, input.idempotencyKey)
  const result = await deps.store.withTaskBudgetLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    const existing = task.budgetRequests.find((req) => req.idempotencyKey === input.idempotencyKey)
    if (existing) {
      if (existing.requestDigest !== digest) {
        throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '同一幂等键不能用于不同的预留参数')
      }
      return { task, request: existing, replayed: true }
    }
    const prepared = await prepareFreshReserve(deps, context, task, input)
    const now = deps.now()
    const reserved = await reserveInLedger(context, ledgerTaskKey, prepared, now)
    const request = buildRequestFromReservation({
      task,
      body: input,
      digest,
      ledgerTaskKey,
      durationSec: prepared.durationSec,
      modelId: prepared.modelId,
      modelConfigVersion: prepared.model.configVersion ?? task.modelConfigVersion ?? 1,
      profile: prepared.profile,
      rule: prepared.rule,
      signature: prepared.signature,
      reservation: reserved.reservation,
      nowIso: now.toISOString(),
    })
    const nextRequests = replaceRequest(task.budgetRequests, request)
    const saved = await tx.saveBudgetState({
      budgetRequests: nextRequests,
      spent: taskCommittedAmount(nextRequests),
      now,
    })
    return { task: saved, request, replayed: reserved.kind === 'replayed' }
  })
  return finishBudgetOutcome(deps, context, result)
}
