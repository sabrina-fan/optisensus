import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { canonicalJson } from './books/creation-free.js'
import type { PricingRuleRecord } from './budget-records.js'
import { TaskDatabaseService } from './task-database.service.js'

const FREE_BILLING_TASK_KIND = 'book_free'
const FREE_BILLING_OPERATION = 'book.free'
const MODEL_BILLING_TASK_KIND = 'model_invocation'

export type FreeBillingScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
}

type FreeBillingTermView = {
  unit: string
  estimateAmount: number
  multiplierNumerator: number
  multiplierDenominator: number
}

export type FreeBillingView = {
  taskKind: string
  operation: string
  model: string
  pricingRuleId: string | null
  pricingRuleVersion: number | null
  terms: FreeBillingTermView[]
  description: string
  digest: string
}

const UNIT_LABELS: Record<string, string> = {
  provider_fee_micros: '模型费用（微元）',
  compute_ms: '计算耗时（毫秒）',
  total_tokens: '总词元数（Token）',
}

function termsOf(rule: PricingRuleRecord | null): FreeBillingTermView[] {
  if (rule === null) return []
  return rule.terms.map((term) => ({
    unit: term.unit,
    estimateAmount: term.estimateAmount,
    multiplierNumerator: term.multiplierNumerator,
    multiplierDenominator: term.multiplierDenominator,
  }))
}

function termText(term: FreeBillingTermView): string {
  const label = UNIT_LABELS[term.unit] ?? term.unit
  const rate =
    term.multiplierDenominator === 0 ? '—' : `${term.multiplierNumerator}/${term.multiplierDenominator}`
  return `${label}：预估 ${term.estimateAmount} × ${rate}`
}

function descriptionOf(rule: PricingRuleRecord | null, model: string): string {
  if (rule === null) {
    return `未配置 ${model} 的专属定价规则：确认后按中台实际用量计量模型调用与渲染耗时。`
  }
  const terms = termsOf(rule)
  const detail = terms.length === 0 ? '无计费项' : terms.map(termText).join('；')
  const prefix = rule.taskKind === MODEL_BILLING_TASK_KIND ? `未配置 ${model} 的专属定价规则，使用通用` : ''
  return `${prefix}定价规则 v${rule.version}：${detail}。确认后按中台实际用量计量。`
}

function digestOf(view: Omit<FreeBillingView, 'digest'>): string {
  return createHash('sha256').update(canonicalJson(view)).digest('hex')
}

@Injectable()
export class BookCreationBillingService {
  constructor(@Inject(TaskDatabaseService) private readonly tasks: TaskDatabaseService) {}

  async billingFor(scope: FreeBillingScope, model: string): Promise<FreeBillingView> {
    const store = await this.tasks.store()
    const rule =
      (await store.findPricingRule(scope, FREE_BILLING_TASK_KIND, FREE_BILLING_OPERATION, model)) ??
      (await store.findPricingRule(scope, MODEL_BILLING_TASK_KIND, FREE_BILLING_OPERATION, model))
    const base = {
      taskKind: rule?.taskKind ?? FREE_BILLING_TASK_KIND,
      operation: FREE_BILLING_OPERATION,
      model,
      pricingRuleId: rule?.id ?? null,
      pricingRuleVersion: rule?.version ?? null,
      terms: termsOf(rule),
      description: descriptionOf(rule, model),
    }
    return { ...base, digest: digestOf(base) }
  }
}
