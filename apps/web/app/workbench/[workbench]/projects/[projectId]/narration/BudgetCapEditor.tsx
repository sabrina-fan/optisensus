'use client'
import { parseYuan } from '../../../../../../lib/jm-cny.ts'

import type { BudgetFields } from '../../../../../../lib/narration-form.ts'
import styles from './narration.module.css'

type Props = {
  budgetCapDraft: BudgetFields
  disabled: boolean
  onDraftChange: (value: BudgetFields) => void
  onSave: () => void
}

function CapInput({ budgetCapDraft, disabled, onDraftChange }: Props) {
  const value = budgetCapDraft.budgetCny ?? ''
  const parsed = parseYuan(value)
  const error = parsed.ok ? null : parsed.message
  const id = 'jm-budgetCny-cap-error'
  return (
    <>
      <label className={styles.segmentDuration}>
        <span>API 人民币上限（元）</span>
        <input
          className={styles.input}
          data-testid="narration-budget-cap-input"
          type="text"
          inputMode="decimal"
          aria-invalid={!!error}
          aria-describedby={error ? id : undefined}
          value={value}
          placeholder="未设置"
          disabled={disabled}
          onChange={(event) => onDraftChange({ ...budgetCapDraft, budgetCny: event.target.value })}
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
      <CapInput {...props} />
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
