import { modelMeterOnly } from './budget-policy.js'
import { managedText } from './text-model-policy.js'
import { termCny } from './budget-cny.js'
import type { Cny } from './cny.js'
import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { canonicalJson } from './books/creation-free.js'
import type { PricingRuleRecord, UsageUnit } from './budget-records.js'
import { TaskDatabaseService } from './task-database.service.js'
import type { BudgetMode } from './budget-policy.js'

const FREE_BILLING_TASK_KIND = 'book_free'
const FREE_BILLING_OPERATION = 'book.free'
const MODEL_BILLING_TASK_KIND = 'model_invocation'

export type FreeBillingScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
  userId: string
}

type FreeBillingTermView = {
  unit: UsageUnit
  estimateAmount: number
  estimateAmountCny?: Cny | null
  multiplierNumerator: number
  multiplierDenominator: number
}

export type FreeBillingView = {
  status: 'blocked' | 'priced' | 'unmetered' | 'usage_only'
  taskKind: string
  operation: string
  model: string
  pricingRuleId: string | null
  pricingRuleVersion: number | null
  terms: FreeBillingTermView[]
  description: string
  digest: string
}

const UNIT_LABELS: Record<UsageUnit, string> = {
  provider_fee_micros: '供应商费用（人民币元）',
  compute_ms: '算力（毫秒）',
  input_tokens: '输入词元（Token）',
  output_tokens: '输出词元（Token）',
  characters: '字符数',
  audio_ms: '音频时长（毫秒）',
  total_tokens: '总词元数（Token）',
}

function termsOf(rule: PricingRuleRecord | null): FreeBillingTermView[] {
  if (rule === null) return []
  return rule.terms.map((term) => ({
    unit: term.unit,
    estimateAmount: term.estimateAmount,
    ...termCny(term),
    multiplierNumerator: term.multiplierNumerator,
    multiplierDenominator: term.multiplierDenominator,
  }))
}

function termText(term: FreeBillingTermView): string {
  if (term.estimateAmountCny === null) return '供应商费用币种待核实'
  const estimate = term.estimateAmountCny?.amount ?? term.estimateAmount
  const label = UNIT_LABELS[term.unit]
  if (term.multiplierNumerator === term.multiplierDenominator && term.multiplierDenominator > 0) {
    return `${label}：按预估 ${estimate} 预留，按实际用量结算`
  }
  const rate =
    term.multiplierDenominator === 0 ? '—' : `${term.multiplierNumerator}/${term.multiplierDenominator}`
  return `${label}：预留 ${estimate}，结算按实际用量 × ${rate} 向上取整`
}

function conditionsOf(
  rule: PricingRuleRecord | null,
  model: string,
  mode: BudgetMode,
): Pick<FreeBillingView, 'status' | 'description'> {
  if (mode === 'unmetered') {
    const reference = rule ? `定价规则 v${rule.version} 仅供参考。` : '未配置定价规则。'
    return {
      status: 'unmetered',
      description: `${reference}当前工作台尚未配置预算账户，允许调用模型，不预留、不扣减预算。中台可能产生实际费用。`,
    }
  }
  if (!rule?.terms.length) {
    return {
      status: 'blocked',
      description: `${model} 缺少定价规则或计费项，暂时无法使用。请联系管理员配置后重试。`,
    }
  }
  if (mode === 'missing')
    return { status: 'blocked', description: '当前用户缺少预算账户，请联系管理员补齐此模型所需的计费单位。' }
  const detail = termsOf(rule).map(termText).join('；')
  const prefix = rule.taskKind === MODEL_BILLING_TASK_KIND ? `未配置 ${model} 的专属定价规则，使用通用` : ''
  return {
    status: 'priced',
    description: `${prefix}定价规则 v${rule.version}：${detail}。确认后须通过账户和余额校验。`,
  }
}

function digestOf(view: Omit<FreeBillingView, 'digest'>): string {
  return createHash('sha256').update(canonicalJson(view)).digest('hex')
}

@Injectable()
export class BookCreationBillingService {
  constructor(@Inject(TaskDatabaseService) private readonly tasks: TaskDatabaseService) {}

  async billingFor(scope: FreeBillingScope, model: string): Promise<FreeBillingView> {
    if (managedText(FREE_BILLING_OPERATION) && model === process.env.OPTISENSUS_TEXT_MODEL_ID) {
      const base = {
        taskKind: FREE_BILLING_TASK_KIND,
        operation: FREE_BILLING_OPERATION,
        model,
        status: 'usage_only' as const,
        pricingRuleId: null,
        pricingRuleVersion: null,
        terms: [],
        description:
          '按实际用量记录人民币费用，无需个人预算。首次创作调用一次，预检未通过时最多再调用一次修正，分别记账。',
      }
      return { ...base, digest: digestOf(base) }
    }
    return this.pricedBilling(scope, model)
  }
  private async pricedBilling(scope: FreeBillingScope, model: string): Promise<FreeBillingView> {
    const store = await this.tasks.store()
    const rule =
      (await store.findPricingRule(scope, FREE_BILLING_TASK_KIND, FREE_BILLING_OPERATION, model)) ??
      (await store.findPricingRule(scope, MODEL_BILLING_TASK_KIND, FREE_BILLING_OPERATION, model))
    if (modelMeterOnly(scope.workbench)) return meterBilling(rule, model)
    const base = {
      taskKind: rule?.taskKind ?? FREE_BILLING_TASK_KIND,
      operation: FREE_BILLING_OPERATION,
      model,
      pricingRuleId: rule?.id ?? null,
      pricingRuleVersion: rule?.version ?? null,
      terms: termsOf(rule),
      ...conditionsOf(rule, model, await store.quoteBudgetMode(scope, scope.userId, rule)),
    }
    if (base.status !== 'blocked') {
      base.description +=
        ' 首次创作调用一次。作品预检不通过时最多再调用一次修正，每次按上述条件独立计量，余额不足时不发起修正。'
    }
    return { ...base, digest: digestOf(base) }
  }
}

function meterBilling(rule: PricingRuleRecord | null, model: string) {
  const view = {
    taskKind: rule?.taskKind ?? FREE_BILLING_TASK_KIND,
    operation: FREE_BILLING_OPERATION,
    model,
    status: 'usage_only' as const,
    pricingRuleId: rule?.id ?? null,
    pricingRuleVersion: rule?.version ?? null,
    terms: termsOf(rule),
    description:
      '按原单记录实际用量，未知费用待核。首次创作调用一次，预检未通过时最多再调用一次修正，分别记账。',
  }
  return { ...view, digest: digestOf(view) }
}
