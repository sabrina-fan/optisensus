import { moneyDetail } from './money-views.ts'
import { creditPlan } from './credit-plan.ts'
import { assertVideoPlan } from './model-video.ts'
import type { JmGenerationRecord } from './generation-types.ts'
import type { ModelCapabilityView } from '../mp-005-views.ts'
import type { BudgetAccountRecord, PricingRuleRecord } from '../budget-records.ts'
import { TaskError } from '../task-policy.ts'
import {
  JM_BUDGET_UNIT,
  computeBudgetEstimate,
  type BudgetAccountSnapshot,
  type BudgetPricingRule,
} from './budget-estimate.ts'
import { budgetDetailView, ledgerTotalsOf, type JmBudgetDetailView } from './budget-views.ts'
import type { ReserveBudgetBodyInput } from './budget-policy.ts'
import { JmError } from './errors.ts'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import {
  JM_MODEL_PURPOSE,
  type JmBudgetRequestMetadata,
  type JmBudgetRequestRecord,
  type JmTaskRecord,
} from './types.ts'

export function mapTaskBudgetError(error: unknown): never {
  if (!(error instanceof TaskError)) throw error
  switch (error.code) {
    case 'BUDGET_ACCOUNT_MISSING':
      throw new JmError('JM_BUDGET_ACCOUNT_MISSING', '当前用户尚未配置平台预算账户，已暂停下一次付费提交')
    case 'BUDGET_EXCEEDED':
      throw new JmError('JM_BUDGET_EXCEEDED', '平台账户可用额度不足，已暂停下一次付费提交')
    case 'RESERVATION_NOT_FOUND':
      throw new JmError('JM_BUDGET_REQUEST_NOT_FOUND', '未找到对应的预算预留记录')
    case 'RESERVATION_NOT_SETTLED':
      throw new JmError('JM_BUDGET_STATE_INVALID', '仅已结算预留可冲正')
    case 'REVERSAL_EXCEEDS_SETTLED':
      throw new JmError('JM_REVERSAL_EXCEEDS_SETTLED', '冲正金额超过可冲正结算额')
    case 'LEDGER_IDEMPOTENCY_CONFLICT':
      throw new JmError('JM_LEDGER_IDEMPOTENCY_CONFLICT', '账本幂等键对应不同冲正请求')
    case 'BUDGET_CONFLICT':
      throw new JmError('JM_TASK_CONFLICT', '预算状态并发更新冲突，请刷新后重试')
    case 'BUDGET_LIMIT_BELOW_USED':
      throw new JmError('JM_BUDGET_INVALID', '预算上限不能低于已占用或已结算额度')
    default:
      throw error
  }
}

export function pricingRulesFromRecords(
  records: readonly PricingRuleRecord[],
  feeCurrency?: 'CNY' | null,
): BudgetPricingRule[] {
  const result: BudgetPricingRule[] = []
  for (const record of records) {
    const term = record.terms.find((entry) => entry.unit === JM_BUDGET_UNIT)
    if (!term || (term.feeCurrency ?? null) !== (feeCurrency ?? null)) continue
    result.push({
      id: record.id,
      taskKind: record.taskKind,
      operation: record.operation,
      model: record.model,
      version: record.version,
      active: record.active,
      unit: JM_BUDGET_UNIT,
      ratePerSecond: term.estimateAmount,
      feeCurrency: term.feeCurrency ?? null,
      multiplierNumerator: term.multiplierNumerator,
      multiplierDenominator: term.multiplierDenominator,
    })
  }
  return result
}

export function accountSnapshotOf(account: BudgetAccountRecord): BudgetAccountSnapshot {
  return {
    model: account.model,
    unit: account.unit,
    limitAmount: account.limitAmount,
    reservedAmount: account.reservedAmount,
    settledAmount: account.settledAmount,
    reversedAmount: account.reversedAmount,
    availableAmount:
      account.limitAmount - account.reservedAmount - (account.settledAmount - account.reversedAmount),
  }
}

async function resolveLiveModel(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
): Promise<ModelCapabilityView | JmError> {
  if (task.modelProfileKey === null || task.modelConfigVersion === null) {
    return new JmError('JM_MODEL_REQUIRED', '请先选择模型并保存草稿')
  }
  const profiles = await deps.models.listCapabilities(
    callerOf(context),
    { purpose: JM_MODEL_PURPOSE },
    deps.traceId,
  )
  const profile = profiles.find((entry) => entry.profileKey === task.modelProfileKey)
  if (!profile?.modelId) return new JmError('JM_MODEL_UNAVAILABLE', '模型配置当前不可用，请刷新模型列表')
  if (profile.configVersion !== task.modelConfigVersion) {
    return new JmError('JM_MODEL_CONFIG_CHANGED', '模型配置已更新，请重新保存草稿后再生成')
  }
  return availableModel(profile)
}

function availableModel(profile: ModelCapabilityView): ModelCapabilityView | JmError {
  const { authorization, unavailableReason } = profile
  if (authorization.state === 'revoked' || unavailableReason === 'MODEL_AUTHORIZATION_REVOKED') {
    return new JmError('JM_AUTHORIZATION_REVOKED', '模型授权已撤销')
  }
  if (!authorization.authorized || unavailableReason === 'MODEL_AUTHORIZATION_EXPIRED') {
    return new JmError('JM_AUTHORIZATION_EXPIRED', '模型授权已过期')
  }
  if (unavailableReason === 'MODEL_PROFILE_DISABLED') {
    return new JmError('JM_MODEL_DISABLED', '模型已停用')
  }
  if (!profile.available) return new JmError('JM_MODEL_UNAVAILABLE', '模型当前不可用')
  return profile
}

export async function requireLiveModel(deps: JmOperationDeps, context: JmProjectContext, task: JmTaskRecord) {
  const model = await resolveLiveModel(deps, context, task)
  if (model instanceof JmError) throw model
  return model
}

export async function assertSendModel(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  record: JmGenerationRecord,
): Promise<void> {
  if (record.provider === 'jimeng' && task.generationState?.stoppedAt)
    throw new JmError('JM_GENERATION_STOPPED', '任务已停止，不能继续派发')
  const profile = await requireLiveModel(deps, context, task)
  if (
    profile.profileKey !== record.profileKey ||
    profile.configVersion !== record.configVersion ||
    profile.modelId !== record.modelId
  ) {
    throw new JmError('JM_MODEL_CONFIG_CHANGED', '生成记录与当前模型不一致，请重新核价')
  }
  assertVideoPlan(profile, record, record.modelIdempotencyKey)
}

async function quotableModelId(deps: JmOperationDeps, context: JmProjectContext, task: JmTaskRecord) {
  const model = await resolveLiveModel(deps, context, task)
  return model instanceof JmError ? null : model.modelId
}

export async function loadBudgetDetail(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  modelIdOverride?: string | null,
): Promise<JmBudgetDetailView> {
  const modelId = modelIdOverride !== undefined ? modelIdOverride : await quotableModelId(deps, context, task)
  const ledger = await deps.budget()
  const scope = {
    workspaceId: context.scope.workspaceId,
    ownerNamespace: context.scope.ownerNamespace,
    workbench: context.scope.workbench,
  }
  const keys = task.budgetRequests.map((req) => req.ledgerTaskKey)
  const [ruleRecords, summary, ledgerEntries] = await Promise.all([
    ledger.findActiveJmPricingRules(scope),
    modelId
      ? ledger.budgetSummary({ ...scope, userId: context.userId, model: modelId, unit: JM_BUDGET_UNIT })
      : Promise.resolve({ accounts: [], reservations: [], ledgerEntries: [] }),
    ledger.listJmLedgerEntriesByTaskKeys(scope, keys),
  ])
  const rules = pricingRulesFromRecords(ruleRecords, task.feeCurrency)
  const account =
    summary.accounts[0] && (summary.accounts[0].feeCurrency ?? null) === (task.feeCurrency ?? null)
      ? accountSnapshotOf(summary.accounts[0])
      : null
  const estimate = computeBudgetEstimate({
    task,
    modelId,
    rules,
    account,
    ledgerTotals: ledgerTotalsOf(ledgerEntries),
  })
  return moneyDetail(
    task,
    budgetDetailView(estimate, task.budgetRequests, ledgerEntries, creditPlan(task, estimate.rows)),
  )
}

export function requireRequest(task: JmTaskRecord, requestId: string): JmBudgetRequestRecord {
  const found = task.budgetRequests.find((entry) => entry.idempotencyKey === requestId)
  if (!found) throw new JmError('JM_BUDGET_REQUEST_NOT_FOUND', '未找到对应的预算预留记录')
  return found
}

export async function loadTaskWithMedia(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
) {
  return { task, media: await deps.store.taskMediaFor(task.id, context.scope) }
}

export type BuildRequestInput = {
  task: JmTaskRecord
  body: ReserveBudgetBodyInput
  digest: string
  ledgerTaskKey: string
  durationSec: number
  modelId: string
  modelConfigVersion: number
  profile: { resolution: '480p' | '720p' | '1080p'; aspectRatio: '9:16'; mode: 'standard' | 'draft' }
  rule: { id: string; version: number; ratePerSecond: number }
  signature: string
  reservation: { id: string } | null
  nowIso: string
}

export function buildRequestMetadata(input: BuildRequestInput): JmBudgetRequestMetadata {
  return {
    idempotencyKey: input.body.idempotencyKey,
    requestDigest: input.digest,
    ledgerTaskKey: input.ledgerTaskKey,
    reservationId: input.reservation?.id ?? null,
    segmentIndex: input.body.segmentIndex,
    durationSec: input.durationSec,
    resolution: input.profile.resolution,
    aspectRatio: input.profile.aspectRatio,
    mode: input.profile.mode,
    quoteSignature: input.signature,
    pricingRuleId: input.rule.id,
    pricingRuleVersion: input.rule.version,
    ratePerSecond: input.rule.ratePerSecond,
    modelProfileKey: input.task.modelProfileKey ?? '',
    modelConfigVersion: input.modelConfigVersion,
    modelId: input.modelId,
    unit: JM_BUDGET_UNIT,
    providerRequestId: null,
    createdAt: input.nowIso,
  }
}
