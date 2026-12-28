'use client'

import { parseBudget, type BudgetFields } from '../../../../../../lib/narration-form.ts'
import styles from './narration.module.css'

type Props = {
  budgetCapDraft: BudgetFields
  disabled: boolean
  onDraftChange: (value: BudgetFields) => void
  onSave: () => void
}

function CapInput({ budgetCapDraft, disabled, onDraftChange, field }: Props & { field: keyof BudgetFields }) {
  const credits = field === 'creditBudget'
  const value = budgetCapDraft[field]
  const parsed = value === undefined ? null : parseBudget(value, credits ? '积分' : '微元')
  const error = parsed && !parsed.ok ? parsed.message : null
  const id = 'jm-' + field + '-cap-error'
  return (
    <>
      <label className={styles.segmentDuration}>
        <span>{credits ? '任务积分上限' : '平台上限（微元）'}</span>
        <input
          className={styles.input}
          data-testid={credits ? 'narration-credit-cap-input' : 'narration-budget-cap-input'}
          type="number"
          step="1"
          min="1"
          max={Number.MAX_SAFE_INTEGER}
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
  return (
    <div className={styles.actions}>
      <CapInput {...props} field="creditBudget" />
      <CapInput {...props} field="budget" />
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
