'use client'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { plannedCredits, segmentIssue } from '../../../../../../lib/narration-segment-budget.ts'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import { spendingItems, type BudgetView } from '../../../../../../lib/narration-spending.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { formatAmount, modelStatusText } from '../../../../../../lib/narration-format.ts'
import type { NarrationGenerationState } from './use-narration-generation.ts'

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

function CostItems({ items }: { items: string[] }) {
  return items.map((item, index) => (
    <span key={index} style={{ display: 'inline-block', maxWidth: '100%' }}>
      {index > 0 && ' · '}
      {item}
    </span>
  ))
}

export function useSegmentPrice(task: JmTask, index: number, generation: NarrationGenerationState) {
  const { budget, reason } = useContext(PricingContext)
  const issue = reason ?? priceIssue(budget, generation, task)
  if (issue) return { ready: false, authorized: false, message: issue }
  const row = budget?.rows.find((entry) => entry.index === index)
  if (!budget || !row) return { ready: false, authorized: true, message: '暂无本段报价，请刷新费用估算。' }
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
  const { budget, reason } = useContext(PricingContext)
  if (!task) return null
  const quote =
    !reason && budget?.pricing_status === 'configured' && budget.rows.length > 0
      ? budget.estimated_total
      : null
  return (
    <small data-testid="jm-cost-summary">
      <CostItems
        items={[
          ...spendingItems(budget),
          quote == null ? '待核价' : '预计 ' + quote + ' 微元',
          task.libraryName ?? '未套用人物与音色',
        ]}
      />
    </small>
  )
}
