'use client'
import styles from './roles.module.css'
import { useEffect, useRef, useState } from 'react'
import { workbenchNames } from '../../../lib/workbench-names.ts'
import { loadLimits, saveBudget } from './workflow-budget-actions.ts'
import {
  model,
  tasks,
  describe,
  type Scope,
  type Member,
  type Change,
  type Limits,
} from './workflow-budget.ts'

type Target = { scope: Scope; member: Member }
type Review = (change: Change) => void
export function WorkflowBudget({ scope, members }: { scope: Scope; members: Member[] }) {
  const [selected, setSelected] = useState('')
  const labels = memberLabels(members)
  const member = members.find((m) => m.userId === selected)
  return (
    <details className={styles.budget} data-testid="workflow-budget">
      <summary>工作流预算与定价</summary>
      <p>
        {workbenchNames[scope.workbench]} · {model} · media.frame
      </p>
      <p>先为运行成员分别开通费用和计算时长账户，再按任务发布本台定价。已有账户只读，不影响积分或 Token。</p>
      <label>
        运行成员
        <select value={member?.userId ?? ''} onChange={(e) => setSelected(e.target.value)}>
          <option value="">请选择本台可创作成员</option>
          {members.map((m, index) => (
            <option key={m.userId} value={m.userId}>
              {labels[index]}
            </option>
          ))}
        </select>
      </label>
      {member && <MemberBudget key={member.userId} scope={scope} member={member} />}
    </details>
  )
}
function memberLabels(members: Member[]) {
  const suffixes = members.map((member) => member.userId.slice(-6))
  const unique = new Set(suffixes).size === members.length
  return members.map(({ name }, index) => {
    const chars = Array.from(name.trim() || '未命名')
    const short = chars.length > 7 ? chars.slice(0, 6).join('') + '…' : chars.join('')
    const suffix = unique ? suffixes[index] : String(index + 1) + ' · ' + suffixes[index]
    return short + ' · ' + suffix
  })
}

function MemberDetails({ member }: { member: Member }) {
  const [feedback, setFeedback] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(member.userId)
      setFeedback('已复制')
    } catch {
      setFeedback('复制失败，请手动选择上方编号。')
    }
  }
  return (
    <details className={styles.identifier}>
      <summary>查看完整成员编号</summary>
      <div>
        <span>
          {member.name}
          <code>{member.userId}</code>
        </span>
        <button type="button" className="os-button os-button--secondary" onClick={() => void copy()}>
          复制编号
        </button>
        <span aria-live="polite">{feedback}</span>
      </div>
    </details>
  )
}

function useBudget({ scope, member }: Target) {
  const [state, setState] = useState<Awaited<ReturnType<typeof loadLimits>>>()
  const [pending, setPending] = useState<Change | null>(null)
  const [busy, setBusy] = useState(false)
  const [published, setPublished] = useState<string[]>([])
  const lock = useRef(false)
  useEffect(() => {
    let active = true
    void loadLimits(scope, member.userId).then(
      (result) => {
        if (active) setState(result)
      },
      () => {
        if (active) setState({ error: '账户未能读取，请刷新。' })
      },
    )
    return () => {
      active = false
    }
  }, [scope, member.userId])
  async function confirm() {
    if (!pending || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const result = await saveBudget(scope, member.userId, pending)
      setState(result)
      if (pending.kind === 'price' && 'limits' in result)
        setPublished((previous) => Array.from(new Set([...previous, pending.task])))
    } catch {
      setState({ error: '未能确认保存结果，请先核对记录，不要重复提交。' })
    } finally {
      setPending(null)
      setBusy(false)
      lock.current = false
    }
  }
  return { state, pending, busy, published, setPending, confirm }
}
function MemberBudget({ scope, member }: Target) {
  const { state, pending, busy, published, setPending, confirm } = useBudget({ scope, member })
  const origin = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!pending) {
      origin.current?.focus()
      origin.current = null
    }
  }, [pending])
  function review(change: Change) {
    if (document.activeElement instanceof HTMLElement) origin.current = document.activeElement
    setPending(change)
  }
  if (!state) return <p>正在核对本台授权与账户…</p>
  if ('error' in state) return <p role="alert">{state.error}</p>
  return (
    <>
      <MemberDetails member={member} />
      {state.message && <p role="status">{state.message}</p>}
      {published.length > 0 && <p>本次已发布任务 · {published.join('、')}</p>}
      {pending && (
        <Confirmation
          pending={pending}
          busy={busy}
          wb={scope.workbench}
          confirm={confirm}
          cancel={() => setPending(null)}
        />
      )}
      <div hidden={!!pending}>
        <BudgetForms key={state.message} limits={state.limits} scope={scope} review={review} />
      </div>
    </>
  )
}

function BudgetForms({ limits, scope, review }: { limits: Limits; scope: Scope; review: Review }) {
  const [error, setError] = useState('')
  const submit = (change: Change) => {
    if (!describe(change, scope.workbench)) {
      setError(
        '请输入正数，人民币最多六位小数且不超过 9007199254.740991 元，毫秒须为安全整数。不能有空格、符号或指数。',
      )
      return
    }
    setError('')
    review(change)
  }
  return (
    <>
      {limits.fee === null ? <Account kind="fee" submit={submit} /> : <p>费用上限 {limits.fee} 元</p>}
      {limits.time === null ? <Account kind="time" submit={submit} /> : <p>计算上限 {limits.time} 毫秒</p>}
      {limits.fee !== null && limits.time !== null && <Pricing scope={scope} submit={submit} />}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
function field(form: FormData, name: string) {
  const value = form.get(name)
  return typeof value === 'string' ? value : ''
}
function Account({ kind, submit }: { kind: 'fee' | 'time'; submit: Review }) {
  const label = kind === 'fee' ? '费用' : '计算时长'
  return (
    <>
      <p>尚未开通{label}账户</p>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault()
          submit({ kind, value: field(new FormData(e.currentTarget), 'amount') })
        }}
      >
        <label>
          {kind === 'fee' ? '费用上限（人民币元）' : '计算时长上限（毫秒）'}
          <input
            name="amount"
            inputMode={kind === 'fee' ? 'decimal' : 'numeric'}
            required
            autoComplete="off"
          />
        </label>
        <button className="os-button os-button--secondary">开通{label}账户</button>
      </form>
    </>
  )
}
function Pricing({ scope, submit }: { scope: Scope; submit: Review }) {
  return (
    <>
      <h3>本台任务定价</h3>
      <p>
        逐项发布以下任务。按预估值预留，按回执的人民币金额和计算时长分别以 1:1
        结算。不显示历史定价，请先核实是否需要发布新版本。
      </p>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          submit({
            kind: 'price',
            task: field(form, 'task'),
            fee: field(form, 'fee'),
            time: field(form, 'time'),
          })
        }}
      >
        <label>
          任务类型
          <select name="task" required defaultValue="">
            <option value="">选择任务</option>
            {Object.entries(tasks[scope.workbench]).map(([key, name]) => (
              <option value={key} key={key}>
                {name} · {key}
              </option>
            ))}
          </select>
        </label>
        <label>
          每次预留（人民币元）
          <input name="fee" required inputMode="decimal" autoComplete="off" />
        </label>
        <label>
          每次预留（毫秒）
          <input name="time" required inputMode="numeric" autoComplete="off" />
        </label>
        <button className="os-button os-button--secondary">发布本台定价</button>
      </form>
      <p>所需任务配置完毕后，请运行成员回到原工作流，点击「仅恢复未完成步骤」。</p>
    </>
  )
}

function focusCancel(button: HTMLButtonElement | null) {
  button?.focus()
}

function Confirmation({
  pending,
  busy,
  wb,
  confirm,
  cancel,
}: {
  pending: Change
  busy: boolean
  wb: Scope['workbench']
  confirm: () => Promise<void>
  cancel: () => void
}) {
  return (
    <form
      className={styles.form}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy) cancel()
      }}
      onSubmit={(e) => {
        e.preventDefault()
        void confirm()
      }}
    >
      <p>
        {pending.kind === 'price'
          ? '影响本台所有使用该模型和任务的成员，新版本将取代当前定价。'
          : '仅为以上成员开通。'}
        {describe(pending, wb)}
      </p>
      <button
        className="os-button os-button--secondary"
        disabled={busy}
        type="button"
        ref={focusCancel}
        onClick={cancel}
      >
        取消
      </button>
      <button className="os-button os-button--primary" disabled={busy}>
        {busy ? '提交中…' : pending.kind === 'price' ? '确认发布' : '确认开通'}
      </button>
    </form>
  )
}
