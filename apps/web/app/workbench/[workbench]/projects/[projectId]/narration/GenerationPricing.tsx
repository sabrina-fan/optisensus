'use client'
import { cnyIssue, SegmentCosts } from './JmCosts.tsx'
import { yuan } from '../../../../../../lib/jm-cny.ts'
import { useJmCny } from './JmMoney.tsx'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { plannedCredits, segmentIssue } from '../../../../../../lib/narration-segment-budget.ts'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import { spendingItems, type BudgetView } from '../../../../../../lib/narration-spending.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { formatAmount, modelStatusText } from '../../../../../../lib/narration-format.ts'
import type { NarrationGenerationState } from './use-narration-generation.ts'
import styles from './narration.module.css'

type Pricing = { budget: BudgetView | null; reason: string | null }
const PricingContext = createContext<Pricing>({ budget: null, reason: '等待核对授权' })

function useExpired(expiresAt: string | null) {
  const expiry = expiresAt === null ? Infinity : Date.parse(expiresAt)
  const [, update] = useState(0)
  useEffect(() => {
    if (!Number.isFinite(expiry)) return
    let timer: ReturnType<typeof setTimeout>
    function check() {
      const remaining = expiry - Date.now()
      if (remaining > 0) timer = setTimeout(check, Math.min(remaining, 2_147_483_647))
      else update((n) => n + 1)
    }
    check()
    return () => clearTimeout(timer)
  }, [expiry])
  return !(expiry > Date.now())
}

function authorized(model: ModelCapability, expired: boolean) {
  return !expired && model.authorization.authorized && model.authorization.state === 'active'
}

function modelIssue(task: JmTask | null, model: ModelCapability | undefined, expired: boolean) {
  if (!task || !model) return '请先选择可用模型并保存任务，再核对授权。'
  if (task.modelProfileKey !== model.profileKey || task.modelConfigVersion !== model.configVersion)
    return '模型或配置有变，请重新保存任务。'
  if (!model.available) return modelStatusText(model)
  if (!authorized(model, expired)) return '授权不可用，请刷新模型授权。'
  if (!task.media.person || !task.media.voice) return '请先套用已授权的人物和音色。'
  return null
}

export function GenerationPricing({
  task,
  budget,
  models,
  profile,
  children,
}: {
  task: JmTask | null
  budget: BudgetView | null
  models: readonly ModelCapability[]
  profile: string
  children: ReactNode
}) {
  const model = models.find((entry) => entry.profileKey === profile)
  const expired = useExpired(model?.authorization.expiresAt ?? null)
  const reason = modelIssue(task, model, expired)
  const value = useMemo(() => ({ budget, reason }), [budget, reason])
  return <PricingContext.Provider value={value}>{children}</PricingContext.Provider>
}

function sameVersion(generation: NarrationGenerationState, task: JmTask) {
  return generation.data?.taskId === task.id && generation.data.taskVersion === task.version
}

function priceIssue(budget: BudgetView | null, generation: NarrationGenerationState, task: JmTask) {
  if (generation.loading || generation.error) return '等待核对生成回执，请刷新生成状态。'
  if (!sameVersion(generation, task)) return '任务版本已变化，请重新打开任务。'
  if (!budget) return '尚未取得当前版本报价，请刷新费用估算。'
  return null
}

function splitCostItem(item: string) {
  const match = item.match(/^(.*?)([-+]?\d[\d,.]*(?:\s*(?:元|微元|积分))?)(.*)$/u)
  if (!match?.[1]?.trim()) return null
  return { label: match[1].trim(), value: `${match[2] ?? ''}${match[3] ?? ''}`.trim() }
}

function CostItems({ items }: { items: string[] }) {
  return items.map((item, index) => {
    const split = splitCostItem(item)
    return (
      <span key={index} className={styles.costItem}>
        {split ? (
          <>
            <span className={styles.costLabel}>{split.label}</span>{' '}
            <bdi className={styles.costValue}>{split.value}</bdi>
          </>
        ) : (
          item
        )}
      </span>
    )
  })
}

function CostLibrary({ task }: { task: JmTask }) {
  return (
    <span className={styles.costLibrary}>
      <span className={styles.costLabel}>人物与音色</span>{' '}
      <bdi className={styles.costValue}>{task.libraryName ?? '未套用'}</bdi>
    </span>
  )
}

type SegmentPrice = {
  priceVersion?: string
  ready: boolean
  authorized: boolean
  message: ReactNode
  canCheckBill?: boolean
}
export function useSegmentPrice(
  task: JmTask,
  index: number,
  generation: NarrationGenerationState,
): SegmentPrice {
  const cny = useJmCny()
  const { budget, reason } = useContext(PricingContext)
  const issue = reason ?? priceIssue(budget, generation, task)
  if (issue) return { ready: false, authorized: false, message: issue }
  const row = budget?.rows.find((entry) => entry.index === index)
  if (!budget || !row) return { ready: false, authorized: true, message: '暂无本段报价，请刷新费用估算。' }
  if (cny) {
    return cnyPrice(budget, row)
  }
  return segmentPrice(task, budget, row)
}

function segmentPrice(task: JmTask, budget: BudgetView, row: BudgetView['rows'][number]) {
  const reviewing = row.pause_reason === 'REVIEW_REQUIRED' || row.state === 'review_required'
  const pending = '本段费用待核对，供应商实扣未知'
  if (reviewing && (row.pricing_status !== 'configured' || row.estimated_amount === null))
    return { ready: false, authorized: false, message: pending }
  if (row.estimated_amount === null)
    return { ready: false, authorized: true, message: '暂无本段报价，请刷新费用估算。' }
  const blocked = segmentIssue(budget, row)
  if (blocked && !reviewing) return { ready: false, authorized: false, message: blocked }
  const items = [
    plannedCredits(budget, row.index),
    `第 ${row.index} 段预计 ${formatAmount(row.estimated_amount)} 微元`,
    `任务预算 ${formatAmount(task.budget)} 微元`,
    ...spendingItems(budget),
  ]
  if (reviewing) items.unshift(pending)
  return { ready: !reviewing, authorized: !reviewing, message: <CostItems items={items} /> }
}

export function CostSummary({ task }: { task: JmTask | null }) {
  const cny = useJmCny()
  const { budget, reason } = useContext(PricingContext)
  if (!task) return null
  if (cny) return <CnySummary task={task} budget={reason ? null : budget} />
  const quote =
    !reason && budget?.pricing_status === 'configured' && budget.rows.length > 0
      ? budget.estimated_total
      : null
  return (
    <small data-testid="jm-cost-summary" className={styles.costSummary}>
      <CostItems items={[...spendingItems(budget), quote == null ? '待核价' : '预计 ' + quote + ' 微元']} />
      <CostLibrary task={task} />
    </small>
  )
}

function CnySummary({ task, budget }: { task: JmTask; budget: BudgetView | null }) {
  const items = budget
    ? [
        '预计 ' + yuan(budget.estimated_total_cny),
        '预留 ' + yuan(budget.reserved_total_cny),
        '任务可用 ' + yuan(budget.available_amount_cny),
      ]
    : ['待核价']
  return (
    <small data-testid="jm-cost-summary" className={styles.costSummary}>
      <CostItems items={items} />
      <CostLibrary task={task} />
    </small>
  )
}

export function useAuthorizedBudget(budget: BudgetView | null) {
  const { reason } = useContext(PricingContext)
  const cny = useJmCny()
  // 保留历史预留与对账事实，当前授权失效后不能继续展示或使用本次报价。
  if (!budget || !cny || !reason) return budget
  return {
    ...budget,
    estimated_total_cny: null,
    estimated_remaining_cny: null,
    shortfall_cny: null,
    rows: budget.rows.map((row) => ({ ...row, estimated_amount_cny: null, can_reserve: false })),
  }
}

function cnyPrice(budget: BudgetView, row: BudgetView['rows'][number]) {
  const block = cnyIssue(budget, row)
  return {
    ...(row.price_source && typeof row.price_version === 'string' ? { priceVersion: row.price_version } : {}),
    canCheckBill: row.state === 'review_required' || row.cost_state != null,
    ready: !block,
    authorized: !block,
    message: (
      <>
        {block ?? '本段可提交'} · 任务可用 {yuan(budget.available_amount_cny)}
        <SegmentCosts item={row} />
      </>
    ),
  }
}
