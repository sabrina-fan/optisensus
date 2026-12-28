'use client'
import { useAuthorizedBudget } from './GenerationPricing.tsx'
import { hasPending, cnyIssue, SegmentCosts, CnyTotals } from './JmCosts.tsx'
import { useState } from 'react'
import { yuan } from '../../../../../../lib/jm-cny.ts'
import { useJmCny } from './JmMoney.tsx'

import { BudgetCapEditor } from './BudgetCapEditor.tsx'
import { plannedCredits, segmentIssue } from '../../../../../../lib/narration-segment-budget.ts'
import type { BudgetFields } from '../../../../../../lib/narration-form.ts'
import { formatAmount, unitLabel } from '../../../../../../lib/narration-format.ts'
import type { JmTaskBudgetRequest, JmTaskBudgetRow } from '../../../../../../lib/narration-budget-types.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import type { BudgetView } from '../../../../../../lib/narration-spending.ts'
import styles from './narration.module.css'

const ROW_STATE_LABELS: Readonly<Record<string, string>> = {
  draft: '待预留',
  reserved: '已预留',
  review_required: '待核对',
  settled: '已结算',
  released: '已释放',
  cancelled: '已取消',
  imported: '已有片段',
}

function amountText(value: number | null): string {
  return value === null ? '待核价' : formatAmount(value)
}

function budgetStatus(budget: BudgetView, pending: boolean, cny: boolean) {
  if (cny)
    return budget.rows.some((row) => !cnyIssue(budget, row))
      ? '按段核对，可提交符合条件的分段'
      : '暂无可提交分段'
  if (budget.paused && budget.rows.some((row) => row.can_reserve === true)) return '整单预估不足，按段核对'
  if (budget.paused) return `已暂停（${budget.pause_message ?? budget.pause_reason ?? '额度受限'}）`
  return pending ? '额度未暂停' : '额度充足，可提交'
}

function BudgetStatusHeader({
  budget,
  loading,
  disabled,
  onRefresh,
}: {
  budget: BudgetView | null
  loading: boolean
  disabled: boolean
  onRefresh: () => void
}) {
  const cny = useJmCny()
  const pending = hasPending(budget)
  return (
    <div className={styles.panelHead}>
      <div>
        <h3>API 费用估算与预算上限</h3>
        <p className={styles.metaText}>
          单位：{cny ? '人民币元' : unitLabel('provider_fee_micros')} ·
          预估、预留、实耗分别显示，修改时长或参数后自动重报价。
        </p>
      </div>
      <div className={styles.actions}>
        {budget ? (
          <span
            className={budget.paused || pending ? styles.dangerBadge : styles.okBadge}
            data-testid="narration-budget-status"
          >
            {budgetStatus(budget, pending, cny)}
          </span>
        ) : null}
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="narration-budget-refresh"
          disabled={loading || disabled}
          onClick={onRefresh}
        >
          {loading ? '核价中…' : '刷新报价与账本'}
        </button>
      </div>
      {pending && budget && (
        <p role="status" className={styles.noticeError} data-testid="narration-budget-review">
          供应商费用待核对。当前共预留{' '}
          {cny ? yuan(budget.reserved_total_cny) : formatAmount(budget.reserved_total) + ' 微元'}
          ，待核费用尚未计入实耗。
        </p>
      )}
    </div>
  )
}

function creditText(value: number | null) {
  return value === null ? '待估' : formatAmount(value) + ' 积分'
}

function CreditSummary({ budget }: { budget: BudgetView }) {
  const cny = useJmCny()
  const plan = budget.credit_plan
  return (
    <div data-testid="narration-credit-plan" className={styles.metaText}>
      {plan ? (
        <div className={styles.budgetTotals}>
          <span>规划上限 {creditText(plan.limit)}</span>
          <span>已占用 {creditText(plan.committed)}</span>
          <span>剩余预估 {creditText(plan.remaining_estimate)}</span>
          <span>差额 {creditText(plan.shortfall)}</span>
        </div>
      ) : (
        '暂无积分估算。'
      )}
      {cny ? (
        <>
          <p>
            网页积分仅用于规划，需单独登录即梦网页并授权。以网页有效报价为准，预留不代表已扣款。此处不会派单。
          </p>
          {budget.rows.map((row) => (
            <p key={row.index}>
              第 {row.index} 段 · {plannedCredits(budget, row.index)}
            </p>
          ))}
        </>
      ) : (
        '积分仅用于规划，与平台微元限额独立。整单差额仅提示，提交前逐段核价。'
      )}
    </div>
  )
}

function BudgetSummaryStrip({ budget }: { budget: BudgetView }) {
  const shortfall = budget.shortfall
  return (
    <div className={styles.budgetTotals}>
      <span data-testid="narration-budget-estimated-total">
        预估总计 {amountText(budget.estimated_total)}
      </span>
      <span data-testid="narration-budget-estimated-remaining">
        待支出预估 {amountText(budget.estimated_remaining)}
      </span>
      <span data-testid="narration-budget-reserved-total">已预留 {formatAmount(budget.reserved_total)}</span>
      <span data-testid="narration-budget-actual-total">
        实耗净额 {formatAmount(budget.actual_spent_total)}
      </span>
      <span>本轮占用 {budget.spending?.used ?? '待核对'}</span>
      <span>旧支出 {budget.spending?.carried ?? '待核对'}</span>
      <span>累计已花费 {budget.spending?.paid ?? '待核对'}</span>
      <span>任务预算 {formatAmount(budget.task_budget)}</span>
      <span data-testid="narration-budget-shortfall">差额 {amountText(shortfall)}</span>
      <span>账户可用 {budget.account ? formatAmount(budget.account.available_amount) : '未配置'}</span>
      <span
        className={budget.reconciliation.balanced ? styles.okBadge : styles.dangerBadge}
        data-testid="narration-budget-reconcile"
      >
        {budget.reconciliation.balanced
          ? `内部账本已对账（${budget.reconciliation.entry_count} 条分录）`
          : '内部账本存在差异'}
      </span>
    </div>
  )
}

function canReserveRow(row: JmTaskBudgetRow, disabled: boolean, issue: string | null) {
  return !disabled && !issue && !['reserved', 'review_required', 'settled'].includes(row.state)
}
function BudgetSegmentRow({
  row,
  budget,
  disabled,
  onReserve,
}: {
  row: JmTaskBudgetRow
  budget: BudgetView
  disabled: boolean
  onReserve: (index: number, signature: string) => void
}) {
  const cny = useJmCny()
  const issue = cny ? cnyIssue(budget, row) : segmentIssue(budget, row)
  const canReserve = canReserveRow(row, disabled, issue)
  return (
    <li className={styles.segmentRow} data-testid={`narration-budget-row-${row.index}`}>
      <div className={styles.segmentHead}>
        <strong>第 {row.index} 段</strong>
        <span className={styles.badge}>
          {row.profile.resolution} · {row.profile.mode === 'standard' ? '普通' : '样片'} · {row.duration} 秒
        </span>
        <span className={row.state === 'review_required' ? styles.dangerBadge : styles.badge}>
          {ROW_STATE_LABELS[row.state] ?? row.state}
        </span>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid={`narration-budget-reserve-${row.index}`}
          disabled={!canReserve}
          onClick={() => onReserve(row.index, row.quote_signature)}
        >
          预留额度
        </button>
      </div>
      {cny ? (
        <SegmentCosts item={row} />
      ) : (
        <div className={styles.budgetAmounts}>
          <span>{plannedCredits(budget, row.index)}</span>
          <span>预估 {amountText(row.estimated_amount)} 微元</span>
          <span>预留 {formatAmount(row.reserved_amount)}</span>
          <span>实耗 {formatAmount(row.actual_spent_amount)}</span>
          {row.reversed_amount > 0 ? <span>冲正 {formatAmount(row.reversed_amount)}</span> : null}
          <span>签名 {row.quote_signature.slice(0, 12)}</span>
        </div>
      )}
      {issue && <p className={styles.metaText}>{issue}</p>}
      {!cny && <p className={styles.metaText}>{row.basis}</p>}
    </li>
  )
}

function BudgetRequestList({
  requests,
  disabled,
  onRelease,
}: {
  requests: readonly JmTaskBudgetRequest[]
  disabled: boolean
  onRelease: (requestId: string) => void
}) {
  const cny = useJmCny()
  if (requests.length === 0) return null
  return (
    <div className={styles.promptSubCard} data-testid="narration-budget-requests">
      <h4>预留与结算记录</h4>
      <ul className={styles.compactList}>
        {requests.map((req) => (
          <li key={req.idempotency_key}>
            第 {req.segment_index} 段 · <code>{req.idempotency_key}</code> ·{' '}
            {ROW_STATE_LABELS[req.status] ?? req.status}{' '}
            {cny ? (
              <SegmentCosts item={req} />
            ) : (
              <>
                {' '}
                · 预留 {formatAmount(req.reserved_amount)} · 结算 {formatAmount(req.settled_amount)}
                {req.reversed_amount > 0 ? ` · 冲正 ${formatAmount(req.reversed_amount)}` : ''}
              </>
            )}
            {req.status === 'reserved' ? (
              <>
                {' '}
                <button
                  className={styles.ghostButton}
                  type="button"
                  data-testid={`narration-budget-release-${req.idempotency_key}`}
                  disabled={disabled}
                  onClick={() => onRelease(req.idempotency_key)}
                >
                  取消释放
                </button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

type NarrationBudgetPanelProps = {
  currentTask: JmTask | null
  budget: BudgetView | null
  budgetCapDraft: BudgetFields
  budgetLoading: boolean
  budgetConflict: (() => void) | null
  busy: boolean
  disabled: boolean
  onDraftChange: (value: BudgetFields) => void
  onRefresh: () => void
  onSaveCap: () => void
  onReserve: (segmentIndex: number, quoteSignature: string) => void
  onRelease: (requestId: string) => void
}

export function NarrationBudgetPanel(props: NarrationBudgetPanelProps) {
  const cny = useJmCny()
  const [web, setWeb] = useState(false)
  if (!props.currentTask) {
    return (
      <section className={styles.sectionBlock} data-testid="narration-budget-panel">
        <h3>API 费用估算与预算上限</h3>
        <p className={styles.metaText}>保存口播任务草稿后可查看逐段报价、预留、实耗与账本对账。</p>
      </section>
    )
  }
  const budget = props.budget
  return (
    <section className={styles.sectionBlock} data-testid="narration-budget-panel">
      {cny && (
        <div className={styles.actions}>
          {['API 人民币', '网页积分规划'].map((label, i) => (
            <button
              key={label}
              className={styles.ghostButton}
              type="button"
              aria-pressed={web === (i === 1)}
              onClick={() => setWeb(i === 1)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {web ? (
        budget ? (
          <CreditSummary budget={budget} />
        ) : (
          <BudgetUnavailable {...props} />
        )
      ) : (
        <ApiBudget {...props} />
      )}
    </section>
  )
}

function BudgetUnavailable(props: NarrationBudgetPanelProps) {
  return props.budgetConflict ? (
    <div role="alert">
      <p>任务版本冲突，已保留本地编辑，旧报价已停用。同步后请核对草稿和最新费用。</p>
      <button
        type="button"
        className={styles.ghostButton}
        disabled={props.busy}
        onClick={props.budgetConflict}
      >
        同步最新任务
      </button>
    </div>
  ) : (
    <p className={styles.metaText}>
      {props.budgetLoading ? '正在加载报价与账本…' : '暂未取得报价与账本，请刷新重试。'}
    </p>
  )
}

function ApiBudget(props: NarrationBudgetPanelProps) {
  const cny = useJmCny()
  const budget = useAuthorizedBudget(props.budget)
  return (
    <>
      <BudgetStatusHeader
        budget={budget}
        loading={props.budgetLoading}
        disabled={false}
        onRefresh={props.onRefresh}
      />
      <BudgetCapEditor
        budgetCapDraft={props.budgetCapDraft}
        disabled={props.disabled || !budget}
        onDraftChange={props.onDraftChange}
        onSave={props.onSaveCap}
      />
      {budget ? (
        <>
          {cny ? (
            <CnyTotals budget={budget} />
          ) : (
            <>
              <CreditSummary budget={budget} />
              <strong>平台费用（微元）</strong>
              <BudgetSummaryStrip budget={budget} />
            </>
          )}
          {budget.rows.length > 0 ? (
            <ul className={styles.segmentList}>
              {budget.rows.map((row) => (
                <BudgetSegmentRow
                  key={row.index}
                  row={row}
                  budget={budget}
                  disabled={props.disabled}
                  onReserve={props.onReserve}
                />
              ))}
            </ul>
          ) : (
            <p className={styles.metaText}>尚未生成分段，完成分段后将逐段估算 API 费用。</p>
          )}
          <BudgetRequestList
            requests={budget.requests}
            disabled={props.disabled}
            onRelease={props.onRelease}
          />
        </>
      ) : (
        <BudgetUnavailable {...props} />
      )}
    </>
  )
}
