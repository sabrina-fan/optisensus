'use client'
import { useAuthorizedBudget } from './GenerationPricing.tsx'
import { hasPending, cnyIssue, SegmentCosts, CnyTotals } from './JmCosts.tsx'
import { useState } from 'react'
import { yuan } from '../../../../../../lib/jm-cny.ts'

import { BudgetCapEditor } from './BudgetCapEditor.tsx'
import { plannedCredits } from '../../../../../../lib/narration-segment-budget.ts'
import type { BudgetFields } from '../../../../../../lib/narration-form.ts'
import { formatAmount } from '../../../../../../lib/narration-format.ts'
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

function budgetStatus(budget: BudgetView) {
  return budget.rows.some((row) => !cnyIssue(budget, row))
    ? '按段核对，可提交符合条件的分段'
    : '暂无可提交分段'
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
  const pending = hasPending(budget)
  return (
    <div className={styles.panelHead}>
      <div>
        <h3>API 费用估算与预算上限</h3>
        <p className={styles.metaText}>
          单位：人民币元 · 预估、预留、实耗分别显示，修改时长或参数后自动重报价。
        </p>
      </div>
      <div className={styles.actions}>
        {budget ? (
          <span
            className={budget.paused || pending ? styles.dangerBadge : styles.okBadge}
            data-testid="narration-budget-status"
          >
            {budgetStatus(budget)}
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
          供应商费用待核对。当前共预留 {yuan(budget.reserved_total_cny)}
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
      <p>
        网页积分仅用于规划，需单独登录即梦网页并授权。以网页有效报价为准，预留不代表已扣款。此处不会派单。
      </p>
      {budget.rows.map((row) => (
        <p key={row.index}>
          第 {row.index} 段 · {plannedCredits(budget, row.index)}
        </p>
      ))}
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
  const issue = cnyIssue(budget, row)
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
      <SegmentCosts item={row} />
      {issue && <p className={styles.metaText}>{issue}</p>}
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
  if (requests.length === 0) return null
  return (
    <div className={styles.promptSubCard} data-testid="narration-budget-requests">
      <h4>预留与结算记录</h4>
      <ul className={styles.compactList}>
        {requests.map((req) => (
          <li key={req.idempotency_key}>
            第 {req.segment_index} 段 · <code>{req.idempotency_key}</code> ·{' '}
            {ROW_STATE_LABELS[req.status] ?? req.status} <SegmentCosts item={req} />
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
          <CnyTotals budget={budget} />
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
