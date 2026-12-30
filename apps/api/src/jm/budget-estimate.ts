import { awaitingCharge } from './video-meter.ts'
import { money, quoteAmount } from './money.ts'
import { createHash } from 'node:crypto'
import type {
  BudgetAccountSnapshot,
  BudgetPricingRule,
  JmBudgetEstimateResult,
  JmBudgetRowState,
  JmBudgetRowView,
  JmGenerationMode,
  JmPauseReason,
  JmResolution,
  JmSegmentProfile,
  LedgerTotalsInput,
} from './budget-estimate-types.ts'
import {
  computeTotals,
  publicAccountOf,
  summarizeReconciliation,
  taskBudgetUsed,
} from './budget-reconcile.ts'
import type { JmBudgetRequestRecord, JmJsonObject, JmPurpose, JmSegment, JmTaskRecord } from './types.ts'

export { taskBudgetUsed, taskCommittedAmount } from './budget-reconcile.ts'

export type {
  BudgetAccountSnapshot,
  BudgetPricingRule,
  JmBudgetEstimateResult,
  JmPauseReason,
  JmResolution,
  JmSegmentProfile,
  LedgerTotalsInput,
} from './budget-estimate-types.ts'

export const JM_BUDGET_UNIT = 'provider_fee_micros' as const
const JM_DEFAULT_ASPECT_RATIO = '9:16' as const

const VALID_RESOLUTIONS = new Set<string>(['480p', '720p', '1080p'])

export const PAUSE_MESSAGES: Readonly<Record<JmPauseReason, string>> = {
  MODEL_REQUIRED: '请先选择视频生成模型后再估算与预留费用',
  MATERIAL_REQUIRED: '请先套用包含人物和音色的授权素材库',
  MATERIAL_UNAVAILABLE: '素材不可用，请重新套用授权素材库',
  AUTHORIZATION_REVOKED: '模型授权已撤销，请重新授权或选择其他模型',
  AUTHORIZATION_EXPIRED: '授权已过期，请更新授权后重试',
  AUTHORIZATION_DENIED: '素材授权不允许当前用途，请更换授权素材',
  MODEL_DISABLED: '模型已停用，请重新选择模型',
  MODEL_UNAVAILABLE: '模型不可用，请刷新模型列表后重新选择',
  MODEL_CONFIG_CHANGED: '模型配置已更新，请重新保存草稿后再生成',
  MODEL_PARAMETERS_INVALID: '请检查并重新保存模型参数',
  GENERATION_NOT_READY: '请检查分段及参考素材后再生成',
  QUOTE_PENDING: '轮到本段时按实际生成参数核价并确认费用',
  QUOTE_UNAVAILABLE: '报价服务未配置，请联系管理员检查视频渠道配置',
  PRICING_RULE_MISSING: '尚未配置平台 API 价目规则，已暂停下一次付费提交',
  BUDGET_ACCOUNT_MISSING: '当前用户尚未配置平台预算账户，已暂停下一次付费提交',
  TASK_BUDGET_EXCEEDED: '任务预算不足，已暂停下一次付费提交',
  ACCOUNT_BUDGET_EXCEEDED: '平台账户可用额度不足，已暂停下一次付费提交',
  SEGMENT_ACTIVE: '存在进行中的预留，请勿重复占额',
  REVIEW_REQUIRED: '存在待核对回执，请先核对后再继续',
}

function explicitResolution(parameters: JmJsonObject): JmResolution | null {
  for (const key of ['resolution', 'ratio']) {
    const raw = parameters[key]
    if (typeof raw === 'string' && VALID_RESOLUTIONS.has(raw)) return raw as JmResolution
  }
  return null
}

function draftProfile(): JmSegmentProfile {
  return {
    resolution: '480p',
    aspectRatio: JM_DEFAULT_ASPECT_RATIO,
    mode: 'draft',
    referenceMode: 'all_reference',
  }
}

export function segmentGenerationProfile(
  kind: JmPurpose,
  segmentIndex: number,
  modelParameters: JmJsonObject,
): JmSegmentProfile {
  if (kind === 'tour' || segmentIndex !== 1) return draftProfile()
  const resolution = explicitResolution(modelParameters) ?? '720p'
  const mode: JmGenerationMode = resolution === '480p' ? 'draft' : 'standard'
  return {
    resolution,
    aspectRatio: JM_DEFAULT_ASPECT_RATIO,
    mode,
    referenceMode: 'all_reference',
  }
}

export function resolvePricingRuleForProfile(
  rules: readonly BudgetPricingRule[],
  modelId: string | null,
  resolution: JmResolution,
): BudgetPricingRule | null {
  if (!modelId) return null
  const eligible = rules.filter(
    (rule) => rule.active && rule.model === modelId && rule.unit === JM_BUDGET_UNIT,
  )
  const candidates: readonly (readonly [string, string])[] = [
    [`jm_video_${resolution}`, modelId],
    [`jm_video_${resolution}`, 'video.generate'],
    ['jm_video', modelId],
    ['jm_video', 'video.generate'],
  ]
  for (const [taskKind, operation] of candidates) {
    const matched = eligible
      .filter((rule) => rule.taskKind === taskKind && rule.operation === operation)
      .sort((a, b) => b.version - a.version)[0]
    if (matched) return matched
  }
  return null
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`
}

export function sha256Hex(payload: unknown): string {
  return createHash('sha256').update(stableJson(payload), 'utf8').digest('hex')
}

export function jmLedgerTaskKey(taskId: string, idempotencyKey: string): string {
  return `jmr_${createHash('sha256').update(`${taskId}:${idempotencyKey}`, 'utf8').digest('hex').slice(0, 24)}`
}

export function quoteSignature(
  task: Pick<
    JmTaskRecord,
    | 'kind'
    | 'scene'
    | 'shootingMode'
    | 'wardrobe'
    | 'materialRevision'
    | 'modelProfileKey'
    | 'modelConfigVersion'
    | 'modelParameters'
  >,
  segment: JmSegment,
  profile: JmSegmentProfile,
  rule: BudgetPricingRule | null,
): string {
  return sha256Hex({
    kind: task.kind,
    scene: task.scene,
    shootingMode: task.shootingMode,
    wardrobe: task.wardrobe,
    materialRevision: task.materialRevision,
    modelProfileKey: task.modelProfileKey,
    modelConfigVersion: task.modelConfigVersion,
    modelParameters: task.modelParameters,
    segment: {
      index: segment.index,
      text: segment.text ?? '',
      duration: segment.duration ?? 0,
      prompt: segment.prompt ?? '',
    },
    profile,
    pricingRuleId: rule?.id ?? null,
    pricingRuleVersion: rule?.version ?? null,
    ratePerSecond: rule?.ratePerSecond ?? null,
  })
}

function durationOf(segment: JmSegment): number {
  return typeof segment.duration === 'number' && Number.isFinite(segment.duration) && segment.duration > 0
    ? Math.trunc(segment.duration)
    : 0
}

function segmentIndexOf(segment: JmSegment, position: number): number {
  return typeof segment.index === 'number' && Number.isInteger(segment.index) && segment.index >= 1
    ? segment.index
    : position + 1
}

function importedSegment(segment: JmSegment): boolean {
  const file = segment.file
  return file !== undefined && file !== null && file !== false && file !== '' && file !== 0
}

function latestSegmentRequest(task: JmTaskRecord, segmentIndex: number): JmBudgetRequestRecord | null {
  const matched = task.budgetRequests.filter((req) => req.segmentIndex === segmentIndex)
  const active = matched.find(
    (req) => req.status === 'reserved' || (req.status === 'review_required' && !awaitingCharge(task, req)),
  )
  return active ?? matched.at(-1) ?? null
}

function rowTotals(requests: readonly JmBudgetRequestRecord[], segmentIndex: number) {
  let reserved = 0
  let grossSettled = 0
  let reversed = 0
  for (const req of requests) {
    if (req.segmentIndex !== segmentIndex) continue
    if (req.status === 'reserved' || req.status === 'review_required') reserved += req.reservedAmount
    if (req.status === 'settled') {
      grossSettled += req.settledAmount
      reversed += req.reversedAmount
    }
  }
  return { reserved, grossSettled, reversed, actual: grossSettled - reversed }
}

type RowInfo = { state: JmBudgetRowState; basis: string; rowPause: JmPauseReason | null; pending: boolean }

const STATUS_ROW_INFO: Partial<
  Record<JmBudgetRequestRecord['status'], (r: JmBudgetRequestRecord) => RowInfo>
> = {
  review_required: () => ({
    state: 'review_required',
    basis: '回执或实耗待核对，已保留预留额度，禁止重复占额或盲重提',
    rowPause: 'REVIEW_REQUIRED',
    pending: false,
  }),
  reserved: (req) => ({
    state: 'reserved',
    basis: `已按平台价目 v${req.pricingRuleVersion} 预留，不重复计入待支出预估`,
    rowPause: 'SEGMENT_ACTIVE',
    pending: false,
  }),
  settled: (req) => ({
    state: 'settled',
    basis: req.feeCurrency === 'CNY' ? '已按确认实扣金额完成结算并入账' : '已按实测用量完成结算并入账',
    rowPause: null,
    pending: false,
  }),
}

function rowStateAndBasis(
  latest: JmBudgetRequestRecord | null,
  imported: boolean,
  rule: BudgetPricingRule | null,
  profile: JmSegmentProfile,
  duration: number,
): RowInfo {
  const locked = latest ? STATUS_ROW_INFO[latest.status]?.(latest) : undefined
  if (locked) return locked
  if (imported) {
    return { state: 'imported', basis: '已有分段视频，不新增生成费用', rowPause: null, pending: false }
  }
  const state: JmBudgetRowState = latest?.status ?? 'draft'
  if (!rule) {
    return {
      state,
      basis: '尚未配置平台 API 价目规则，暂不可付费提交',
      rowPause: 'PRICING_RULE_MISSING',
      pending: true,
    }
  }
  return {
    state,
    basis:
      rule.feeCurrency === 'CNY'
        ? `按平台价目 v${rule.version}（${profile.resolution} ${money(rule.ratePerSecond)?.amount} 元/秒 × ${duration} 秒）估算，提交前重新核价`
        : `按平台价目 v${rule.version}（${profile.resolution} ${rule.ratePerSecond} 微元/秒 × ${duration} 秒）估算，提交前重新核价`,
    rowPause: null,
    pending: true,
  }
}

function activeMetaOf(latest: JmBudgetRequestRecord | null) {
  if (!latest) {
    return {
      active_request_id: null,
      reservation_id: null,
      review_reason: null,
      provider_request_id: null,
    }
  }
  const active = latest.status === 'reserved' || latest.status === 'review_required'
  return {
    active_request_id: active ? latest.idempotencyKey : null,
    reservation_id: latest.reservationId,
    review_reason: latest.status === 'review_required' ? latest.reviewReason : null,
    provider_request_id: latest.providerRequestId,
  }
}

export function reservationShortfall(taskBudget: number, used: number, quote: number): number {
  return Math.max(0, quote - (taskBudget - used))
}

type ReservationLimits = {
  modelId: string | null
  taskBudget: number
  used: number
  account: BudgetAccountSnapshot | null
}

function pauseReason(limits: ReservationLimits, amount: number | null): JmPauseReason | null {
  if (!limits.modelId) return 'MODEL_REQUIRED'
  if (amount === null) return 'PRICING_RULE_MISSING'
  if (amount > 0 && !limits.account) return 'BUDGET_ACCOUNT_MISSING'
  if (reservationShortfall(limits.taskBudget, limits.used, amount) > 0) return 'TASK_BUDGET_EXCEEDED'
  if (limits.account && amount > limits.account.availableAmount) return 'ACCOUNT_BUDGET_EXCEEDED'
  return null
}

function reservationStatus(info: RowInfo, limits: ReservationLimits, quote: number | null) {
  // 已结算或导入的段不计入全片待支出，但再次预留仍要按本段新报价核额。
  const reason = info.rowPause ?? pauseReason(limits, quote)
  return { can_reserve: reason === null, pause_reason: reason }
}

function buildRowView(
  task: JmTaskRecord,
  rules: readonly BudgetPricingRule[],
  segment: JmSegment,
  position: number,
  limits: ReservationLimits,
): JmBudgetRowView {
  const index = segmentIndexOf(segment, position)
  const duration = durationOf(segment)
  const profile = segmentGenerationProfile(task.kind, index, task.modelParameters)
  const rule = resolvePricingRuleForProfile(rules, limits.modelId, profile.resolution)
  const latest = latestSegmentRequest(task, index)
  const totals = rowTotals(task.budgetRequests, index)
  const info = rowStateAndBasis(latest, importedSegment(segment), rule, profile, duration)
  const estimatedAmount = rule ? quoteAmount(rule.ratePerSecond, duration) : null
  return {
    index,
    duration,
    profile: {
      resolution: profile.resolution,
      aspect_ratio: profile.aspectRatio,
      mode: profile.mode,
      reference_mode: profile.referenceMode,
    },
    quote_signature: quoteSignature(task, segment, profile, rule),
    pricing_status: rule ? 'configured' : 'unverified',
    pricing_rule_id: rule?.id ?? null,
    pricing_rule_version: rule?.version ?? null,
    rate_per_second: rule?.ratePerSecond ?? null,
    estimated_amount: estimatedAmount,
    reserved_amount: totals.reserved,
    actual_spent_amount: totals.actual,
    gross_settled_amount: totals.grossSettled,
    reversed_amount: totals.reversed,
    remaining_estimate_amount: info.pending ? estimatedAmount : 0,
    state: info.state,
    ...activeMetaOf(latest),
    basis: info.basis,
    ...reservationStatus(info, limits, estimatedAmount),
  }
}

export function pricingStatusOf(rows: readonly JmBudgetRowView[]): 'configured' | 'partial' | 'unverified' {
  if (rows.length === 0) return 'unverified'
  const configured = rows.filter((row) => row.pricing_status === 'configured').length
  if (configured === rows.length) return 'configured'
  return configured === 0 ? 'unverified' : 'partial'
}

export function computeBudgetEstimate(input: {
  task: JmTaskRecord
  modelId: string | null
  rules: readonly BudgetPricingRule[]
  account: BudgetAccountSnapshot | null
  ledgerTotals: LedgerTotalsInput
}): JmBudgetEstimateResult {
  const limits = {
    modelId: input.modelId,
    taskBudget: input.task.budget,
    used: taskBudgetUsed(input.task),
    account: input.account,
  }
  const rows = input.task.segments.map((segment, position) =>
    buildRowView(input.task, input.rules, segment, position, limits),
  )
  const reconciliation = summarizeReconciliation(input.task.budgetRequests, input.ledgerTotals)
  const totals = computeTotals(rows, reconciliation, input.task.budget, input.account, limits.used)
  const pricingStatus = pricingStatusOf(rows)
  const next = rows.find((row) => ['draft', 'released', 'cancelled'].includes(row.state))
  const reason =
    input.task.feeCurrency === 'CNY' && next
      ? next.pause_reason
      : pauseReason(limits, pricingStatus === 'unverified' ? null : totals.remaining)
  return {
    unit: JM_BUDGET_UNIT,
    pricing_status: pricingStatus,
    estimated_remaining: totals.remaining,
    reserved_total: totals.reserved,
    actual_spent_total: totals.actual,
    gross_settled_total: reconciliation.task_settled_total,
    reversed_total: reconciliation.task_reversed_total,
    estimated_total: totals.estimated,
    task_budget: input.task.budget,
    task_budget_shortfall: totals.taskShortfall,
    account: publicAccountOf(input.account),
    account_shortfall: totals.accountShortfall,
    shortfall: totals.shortfall,
    paused: reason !== null,
    pause_reason: reason,
    pause_message: reason ? PAUSE_MESSAGES[reason] : null,
    rows,
    reconciliation,
  }
}
