import { useState } from 'react'
import { useClientActionLifecycle } from '../../../lib/client-action-lifecycle.ts'
import { type UsageAmount } from '../../../lib/usage-amount.ts'
import styles from '../settings/models/SettingsPrimitives.module.css'
import { BudgetReviewForm } from './BudgetReviewForm.tsx'
import {
  lineUnit,
  lineText,
  decisions,
  states,
  getReview,
  listReviews,
  submitReview,
  issueOf,
  type Scope,
  type Queue,
  type Detail,
  type Issue,
  type Intent,
  type Review,
} from '../../../lib/budget-review.ts'
import local from './BudgetReview.module.css'

const messages = {
  denied: '权限或访问范围已变更，请刷新管理页。',
  conflict: '记录或预算发生冲突，请重新加载详情，核对后再确认。',
  rejected: '请求被拒绝，请重新加载并检查处理依据与数量。',
  invalid: '返回的记录无法核对，请检查归属、单位与数值后重新加载。',
  unavailable: '暂时无法读取待核记录，请重新加载。',
}

function reason(item: Review) {
  return item.reason.replace(/^measured_usage_missing:/u, '缺少实测用量 · ')
}

function Quantities({ detail }: { detail: Detail }) {
  return (
    <div className={local.columns}>
      {detail.rows.map((row) => {
        const text = (value: UsageAmount) => lineText(row, value)
        const settled = ['settled', 'reversed'].includes(row.status)
        return (
          <div key={row.id}>
            <strong>{lineUnit(row)}</strong>
            <div>
              预估 {text(row.estimatedAmount)} · 实测 {text(row.measuredQuantity)}
            </div>
            <div>
              实扣 {settled ? text(row.settledAmount) : '未知'}
              {settled ? ' · 已冲正 ' + text(row.reversedAmount) : ''}
            </div>
          </div>
        )
      })}
    </div>
  )
}

type Props = Scope & { onSaved: (message: string) => void; onDenied: () => void }

function outcome(intent: Intent, result: { replayed: boolean; consistent: boolean }) {
  const message = result.replayed ? '已处理，未重复记账。' : decisions[intent.action] + '成功。'
  return message + (result.consistent ? '' : '账本核对未通过，请检查流水。')
}

function useReviewPanel(props: Props) {
  const task = useClientActionLifecycle<string, 'read' | 'write', Issue>(
    props.workspaceId + ':' + props.workbench,
  )
  const [queue, setQueue] = useState<Queue>()
  const [detail, setDetail] = useState<Detail>()
  const [all, setAll] = useState(false)
  const [retry, setRetry] = useState(false)
  const onFailure = (issue: Issue) => {
    if (issue === 'denied') props.onDenied()
    else {
      setDetail(undefined)
      setQueue(undefined)
    }
  }
  function load(history: boolean, trail: readonly string[] = []) {
    setAll(history)
    setDetail(undefined)
    setQueue(undefined)
    setRetry(false)
    void task.run({
      activity: 'read',
      execute: (signal) => listReviews(props, history, signal, trail),
      onSuccess: setQueue,
      failureOf: issueOf,
      onFailure,
    })
  }
  function select(item: Review) {
    void task.run({
      activity: 'read',
      execute: (signal) => getReview(props, item, signal),
      onSuccess: setDetail,
      failureOf: issueOf,
      onFailure,
    })
  }
  function submit(intent: Intent) {
    if (!detail) return
    void task.run({
      activity: 'write',
      execute: (signal) => submitReview(props, detail, intent, signal),
      failureOf: issueOf,
      onFailure: (issue) => {
        if (issue === 'unavailable' || issue === 'invalid') setRetry(true)
        else onFailure(issue)
      },
      onSuccess: (result) => props.onSaved(outcome(intent, result)),
    })
  }
  function close() {
    task.cancel()
    setQueue(undefined)
    setDetail(undefined)
    setRetry(false)
  }
  return { task, queue, detail, retry, all, load, select, submit, close, back: () => setDetail(undefined) }
}

type Panel = ReturnType<typeof useReviewPanel>
type ListProps = { queue: Queue; panel: Panel }
function Pagination({ queue: { trail, nextCursor }, panel }: ListProps) {
  if (!trail.length && !nextCursor) return null
  return (
    <nav className={styles.actions} aria-label="预算待核分页">
      {trail.length > 0 && (
        <button
          type="button"
          className={styles.button}
          disabled={panel.task.busy}
          onClick={() => panel.load(panel.all, trail.slice(0, -1))}
        >
          上一页
        </button>
      )}
      <span aria-live="polite">第 {trail.length + 1} 页</span>
      {nextCursor && (
        <button
          type="button"
          className={styles.button}
          disabled={panel.task.busy}
          onClick={() => panel.load(panel.all, [...trail, nextCursor])}
        >
          下一页
        </button>
      )}
    </nav>
  )
}
function ReviewList({ queue, panel }: ListProps) {
  return (
    <>
      <div className={styles.actions}>
        <strong>
          {panel.all ? '全部记录' : '待核记录'} · 本页 {queue.items.length} 条
        </strong>
        <button
          type="button"
          className={styles.button}
          disabled={panel.task.busy}
          onClick={() => panel.load(!panel.all)}
        >
          {panel.all ? '只看待核' : '查看全部记录'}
        </button>
      </div>
      <Pagination queue={queue} panel={panel} />
      {queue.items.length === 0 && <div>当前范围没有{panel.all ? '处理' : '待核'}记录。</div>}
      {queue.items.map((item) => (
        <div key={item.reviewId} className={local.row}>
          <div>
            <strong>
              {item.model} · {states[item.status]}
            </strong>
            <div>{reason(item)}</div>
            <div className={styles.metaText}>
              任务 {item.taskId} · 项目 {item.projectId || '工作台范围'}
            </div>
          </div>
          <button
            className={styles.button}
            type="button"
            disabled={panel.task.busy}
            onClick={() => panel.select(item)}
          >
            查看详情
          </button>
        </div>
      ))}
    </>
  )
}

function ReviewDetail({ detail, queue, panel }: { detail: Detail; queue: Queue; panel: Panel }) {
  return (
    <>
      <div className={styles.actions}>
        <strong>
          {detail.model} · {states[detail.status]}
        </strong>
        {!panel.retry && (
          <button type="button" className={styles.button} disabled={panel.task.busy} onClick={panel.back}>
            返回列表
          </button>
        )}
      </div>
      <div>
        项目 {detail.projectId || '工作台范围'} · 用户 {detail.userId} · 任务 {detail.taskId}
      </div>
      <div>待核原因 · {reason(detail)}</div>
      <Quantities detail={detail} />
      <BudgetReviewForm
        detail={detail}
        entitlementId={queue.entitlementId}
        busy={panel.task.busy}
        submit={panel.submit}
        retry={panel.retry}
      />
    </>
  )
}

function Failure({ panel }: { panel: Panel }) {
  const { task, retry } = panel
  if (!task.error) return null
  return (
    <div className={styles.actions}>
      <span role="alert">
        {retry ? '处理结果未确认。请按原记录重试，避免重复提交。' : messages[task.error]}
      </span>
      {!retry && (
        <button type="button" className={styles.button} onClick={() => panel.load(panel.all)}>
          重新加载
        </button>
      )}
    </div>
  )
}

export function BudgetReviewPanel(props: Props) {
  const panel = useReviewPanel(props)
  const { task, queue, detail } = panel
  const open = Boolean(queue || task.busy || task.error)
  return (
    <section aria-label="预算待核" className={local.stack}>
      <div className={styles.actions}>
        <button
          type="button"
          aria-expanded={open}
          className={open ? styles.button : styles.primaryButton}
          disabled={task.activity === 'write'}
          onClick={() => (open ? panel.close() : panel.load(false))}
        >
          {open ? '收起预算待核' : '查看预算待核'}
        </button>
        {queue && (
          <span>
            {queue.name} · {queue.label}
          </span>
        )}
      </div>
      {task.activity === 'read' && <div role="status">正在加载待核记录…</div>}
      <Failure panel={panel} />
      {queue &&
        (detail ? (
          <ReviewDetail panel={panel} queue={queue} detail={detail} />
        ) : (
          <ReviewList panel={panel} queue={queue} />
        ))}
    </section>
  )
}
