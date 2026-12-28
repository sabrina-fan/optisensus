'use client'
import { parseYuan } from '../../../../../../lib/jm-cny.ts'
import { useJmCny } from './JmMoney.tsx'

import { parseBudget, type BudgetFields } from '../../../../../../lib/narration-form.ts'
import styles from './narration.module.css'

type Props = {
  budgetCapDraft: BudgetFields
  disabled: boolean
  onDraftChange: (value: BudgetFields) => void
  onSave: () => void
}

function capError(field: keyof BudgetFields, value?: string) {
  if (value === undefined) return null
  const result =
    field === 'budgetCny' ? parseYuan(value) : parseBudget(value, field === 'creditBudget' ? '积分' : '微元')
  return result.ok ? null : result.message
}
function CapInput({ budgetCapDraft, disabled, onDraftChange, field }: Props & { field: keyof BudgetFields }) {
  const cny = field === 'budgetCny'
  const credits = field === 'creditBudget'
  const value = budgetCapDraft[field]
  const error = capError(field, value)
  const id = 'jm-' + field + '-cap-error'
  return (
    <>
      <label className={styles.segmentDuration}>
        <span>{credits ? '任务积分上限' : cny ? 'API 人民币上限（元）' : '平台上限（微元）'}</span>
        <input
          className={styles.input}
          data-testid={credits ? 'narration-credit-cap-input' : 'narration-budget-cap-input'}
          type={cny ? 'text' : 'number'}
          inputMode="decimal"
          aria-invalid={!!error}
          aria-describedby={error ? id : undefined}
          value={value ?? ''}
          placeholder="未设置"
          disabled={disabled}
          onChange={(event) => onDraftChange({ ...budgetCapDraft, [field]: event.target.value })}
        />
      </label>
      {error && (
        <p id={id} role="alert" className={styles.noticeError}>
          {error}
        </p>
      )}
    </>
  )
}

export function BudgetCapEditor(props: Props) {
  const cny = useJmCny()
  return (
    <div className={styles.actions}>
      {!cny && <CapInput {...props} field="creditBudget" />}
      <CapInput {...props} field={cny ? 'budgetCny' : 'budget'} />
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-budget-cap-save"
        disabled={props.disabled}
        onClick={props.onSave}
      >
        更新任务预算
      </button>
    </div>
  )
}
