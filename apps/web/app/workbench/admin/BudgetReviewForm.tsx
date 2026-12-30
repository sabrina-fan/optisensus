import { useState, type FormEvent } from 'react'
import {
  lineUnit,
  lineText,
  inYuan,
  decisions,
  prepare,
  type Decision,
  type Detail,
  type Intent,
} from '../../../lib/budget-review.ts'
import styles from '../settings/models/SettingsPrimitives.module.css'
import local from './BudgetReview.module.css'

const warning = {
  review: '只记录核实结果，保留预占，不作结算。',
  release: '将释放本单全部预占。请确认无需从这笔预占扣费。',
  settle: '将按填写的各项金额和数量结算，解除本单预占。仅在有明确依据时填写零。',
  reverse: '将按填写的数量冲正已结算记录。留空的单位不变，冲正会写入账本。',
}

function available(detail: Detail): Decision[] {
  if (!detail.consistent) return []
  if (detail.status === 'settled' || detail.status === 'reversed') return ['reverse']
  if (!detail.rows.every((row) => row.status === 'reserved')) return []
  if (detail.status === 'reviewed') return ['release', 'settle']
  return detail.status === 'review_required' ? ['review', 'release', 'settle'] : []
}

function AmountFields({ detail, action }: { detail: Detail; action: Decision }) {
  if (action !== 'settle' && action !== 'reverse') return null
  return (
    <div className={local.columns}>
      {detail.rows.map((row) => (
        <label className={styles.field} key={row.id}>
          {action === 'settle' ? '批准实扣' : '冲正数量'} · {lineUnit(row)}
          <input
            className={styles.input}
            name={row.id}
            autoComplete="off"
            inputMode={inYuan(row) ? 'decimal' : 'numeric'}
            required={action === 'settle'}
            placeholder={inYuan(row) ? '人民币元，最多六位小数' : '整数'}
          />
        </label>
      ))}
    </div>
  )
}

type Props = {
  detail: Detail
  entitlementId: string
  submit: (intent: Intent) => void
  busy: boolean
  retry: boolean
}

function Confirmation({
  detail,
  intent,
  submit,
  busy,
  retry,
  cancel,
}: Props & { intent: Intent; cancel: () => void }) {
  return (
    <div className={local.stack}>
      <strong>请确认{decisions[intent.action]}</strong>
      <div>{warning[intent.action]}</div>
      {intent.amounts?.map((entry) => {
        const row = detail.rows.find((r) => r.id === entry.reservationId)!
        return (
          <div key={entry.reservationId}>
            {lineUnit(row)} · {lineText(row, entry.amountCny ?? entry.amount)}
          </div>
        )
      })}
      <div>原因 · {intent.reason}</div>
      <div>依据 · {intent.basis}</div>
      <div className={styles.actions}>
        <button type="button" disabled={busy} className={styles.primaryButton} onClick={() => submit(intent)}>
          {busy ? '正在提交…' : retry ? '按原记录重试' : '确认' + decisions[intent.action]}
        </button>
        {!retry && (
          <button type="button" className={styles.button} disabled={busy} onClick={cancel}>
            取消
          </button>
        )}
      </div>
    </div>
  )
}

const invalidInput =
  '请填写原因和依据，检查单位和范围。人民币最多六位小数，原始数量须为安全整数，冲正至少填写一项正数。'
export function BudgetReviewForm(props: Props) {
  const { detail, entitlementId } = props
  const [action, setAction] = useState<Decision>()
  const [intent, setIntent] = useState<Intent>()
  const [error, setError] = useState(false)
  function edit(next?: Decision) {
    setIntent(undefined)
    setError(false)
    setAction(next)
  }
  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action) return
    const next = prepare(detail, entitlementId, action, new FormData(event.currentTarget))
    setError(!next)
    setIntent(next)
  }
  if (!detail.consistent) return <p role="alert">账本核对未通过，暂不可处理。</p>
  if (intent) return <Confirmation {...props} intent={intent} cancel={() => edit()} />
  if (!action)
    return (
      <div className={styles.actions}>
        {available(detail).map((key) => (
          <button type="button" key={key} className={styles.button} onClick={() => edit(key)}>
            {decisions[key]}
          </button>
        ))}
      </div>
    )
  return (
    <form onSubmit={confirm} className={local.stack}>
      <strong>{decisions[action]}</strong>
      <div>{warning[action]}</div>
      <AmountFields detail={detail} action={action} />
      <div className={local.columns}>
        <label className={styles.field}>
          处理原因
          <input className={styles.input} name="reason" maxLength={256} required />
        </label>
        <label className={styles.field}>
          核实依据
          <input className={styles.input} name="basis" maxLength={1000} required />
        </label>
      </div>
      <div className={styles.metaText}>请填写可追溯的记录编号或说明，不要填写密钥、凭据或签名链接。</div>
      {error && <div role="alert">{invalidInput}</div>}
      <div className={styles.actions}>
        <button type="submit" className={styles.primaryButton}>
          核对提交内容
        </button>
        <button type="button" className={styles.button} onClick={() => edit()}>
          取消
        </button>
      </div>
    </form>
  )
}
