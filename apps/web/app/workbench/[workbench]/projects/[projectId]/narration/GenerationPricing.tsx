'use client'
import { SegmentCosts } from './JmCosts.tsx'
import { segmentIssue } from '../../../../../../lib/narration-segment-budget.ts'
import { yuan } from '../../../../../../lib/jm-cny.ts'

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { JmTaskBudget } from '../../../../../../lib/narration-budget-types.ts'
import type { JmTask, JmVideoModel as ModelCapability } from '../../../../../../lib/narration-types.ts'
import { modelStatusText } from '../../../../../../lib/narration-format.ts'
import type { NarrationGenerationState } from './use-narration-generation.ts'
import styles from './narration.module.css'

type Row = JmTaskBudget['rows'][number]
function incompatibleSegment(row: Row, resolutions: string[] | undefined) {
  return (
    resolutions &&
    ['draft', 'released', 'cancelled'].includes(row.state) &&
    !resolutions.includes(row.profile.resolution)
  )
}
function resolutionWarning(task: JmTask, row: Row, resolutions: string[]) {
  const kind = task.kind === 'tour' ? '带看' : '口播'
  const required = row.profile.resolution
  return `${kind}第 ${row.index} 段需要 ${required}，当前模型仅支持 ${resolutions.join('、')}。请改选支持 ${required} 的模型并重新检查。`
}

type Pricing = { resolutions?: string[] | undefined; budget: JmTaskBudget | null; reason: string | null }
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
  budget: JmTaskBudget | null
  models: readonly ModelCapability[]
  profile: string
  children: ReactNode
}) {
  const model = models.find((entry) => entry.profileKey === profile)
  const expired = useExpired(model?.authorization.expiresAt ?? null)
  const reason = modelIssue(task, model, expired)
  const resolutions = model?.generation?.resolutions
  const value = useMemo(() => ({ budget, reason, resolutions }), [budget, reason, resolutions])
  return <PricingContext.Provider value={value}>{children}</PricingContext.Provider>
}

function sameVersion(generation: NarrationGenerationState, task: JmTask) {
  return generation.data?.taskId === task.id && generation.data.taskVersion === task.version
}

function priceIssue(budget: JmTaskBudget | null, generation: NarrationGenerationState, task: JmTask) {
  if (generation.loading || generation.error) return '等待核对生成回执，请刷新生成状态。'
  if (!sameVersion(generation, task)) return '任务版本已变化，请重新打开任务。'
  if (!budget) return '尚未取得当前版本报价，请刷新费用估算。'
  return null
}

function CostItem({ label, value }: { label: string; value: string }) {
  return (
    <span className={styles.costItem}>
      <span className={styles.costLabel}>{label}</span> <bdi className={styles.costValue}>{value}</bdi>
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
  const { budget, reason, resolutions } = useContext(PricingContext)
  const issue = reason ?? priceIssue(budget, generation, task)
  if (issue) return { ready: false, authorized: false, message: issue }
  const row = budget?.rows.find((entry) => entry.index === index)
  if (!budget || !row) return { ready: false, authorized: true, message: '暂无本段报价，请刷新费用估算。' }
  return cnyPrice(budget, row, segmentAdvice(task, row, budget, resolutions))
}

function segmentAdvice(task: JmTask, row: Row, budget: JmTaskBudget, resolutions?: string[]) {
  if (!resolutions) return
  if (incompatibleSegment(row, resolutions))
    return { blocked: true, text: resolutionWarning(task, row, resolutions) }
  if (row.index !== 1 || task.kind !== 'narration') return
  const next = budget.rows.find((entry) => incompatibleSegment(entry, resolutions))
  if (next)
    return {
      blocked: false,
      text: resolutionWarning(task, next, resolutions) + ' 单独提交首段可能产生费用。',
    }
  return undefined
}

export function CostSummary({ task }: { task: JmTask | null }) {
  const { budget, reason, resolutions } = useContext(PricingContext)
  if (!task) return null
  const current = reason ? null : budget
  const incompatible = current?.rows.find((row) => incompatibleSegment(row, resolutions))
  return (
    <small data-testid="jm-cost-summary" className={styles.costSummary}>
      {current ? (
        <>
          <CostItem label="预计" value={yuan(current.estimated_total_cny)} />
          <CostItem label=" · 预留" value={yuan(current.reserved_total_cny)} />
          {current.meter_only ? (
            ' · 仅计量，不限预算'
          ) : (
            <CostItem label=" · 任务可用" value={yuan(current.available_amount_cny)} />
          )}
        </>
      ) : (
        <span className={styles.costLabel}>待核价</span>
      )}
      <span className={styles.costLibrary} title="人物与音色">
        {' · '}
        <bdi>{task.libraryName ?? '未套用人物与音色'}</bdi>
      </span>
      {incompatible && resolutions && (
        <strong role="status" data-testid="jm-plan-warning">
          {resolutionWarning(task, incompatible, resolutions)}
        </strong>
      )}
    </small>
  )
}

export function useMeterOnly() {
  return useContext(PricingContext).budget?.meter_only === true
}

export function useAuthorizedBudget(budget: JmTaskBudget | null) {
  const { reason } = useContext(PricingContext)
  // 保留历史预留与对账事实，当前授权失效后不能继续展示或使用本次报价。
  if (!budget || !reason) return budget
  return {
    ...budget,
    estimated_total_cny: null,
    estimated_remaining_cny: null,
    shortfall_cny: null,
    rows: budget.rows.map((row) => ({ ...row, estimated_amount_cny: null, can_reserve: false })),
  }
}

function canPreviewRemake(budget: JmTaskBudget, row: Row) {
  return (
    budget.meter_only === true &&
    (row.state === 'settled' ||
      (row.cost_state === 'pending' && row.review_reason === 'platform_usage_cost_pending')) &&
    row.cost_state !== 'conflict'
  )
}

function submissionMessage(
  block: ReturnType<typeof segmentIssue>,
  previewOnly: boolean,
  advice: ReturnType<typeof segmentAdvice>,
) {
  if (previewOnly && block) return '重做前请预览并确认费用'
  return block ?? (advice?.blocked ? null : '本段可提交')
}

function cnyPrice(budget: JmTaskBudget, row: Row, advice: ReturnType<typeof segmentAdvice>) {
  const block = segmentIssue(budget, row)
  const previewOnly = canPreviewRemake(budget, row)
  return {
    ...(row.price_source && typeof row.price_version === 'string' ? { priceVersion: row.price_version } : {}),
    canCheckBill: row.state === 'review_required' || row.cost_state != null,
    ready: !block && !advice?.blocked,
    authorized: !block || previewOnly,
    message: (
      <>
        {advice?.text}
        {submissionMessage(block, previewOnly, advice)}
        {budget.meter_only ? ' · 仅计量，不限预算' : ' · 任务可用 ' + yuan(budget.available_amount_cny)}
        <SegmentCosts item={row} />
      </>
    ),
  }
}
