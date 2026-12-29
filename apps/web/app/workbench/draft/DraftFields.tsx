'use client'

import styles from './Draft.module.css'
import type { DraftAssetOption } from '../../../lib/draft-model.ts'
import { DraftRefPicker } from './DraftRefPicker.tsx'

type DraftFieldProps = {
  label: string
  testId: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}

function DraftTitleField({ label, testId, value, disabled, onChange }: DraftFieldProps) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        className="os-input"
        data-testid={testId}
        value={value}
        maxLength={120}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function DraftBodyField({ label, testId, value, disabled, onChange }: DraftFieldProps) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <textarea
        className={`os-input ${styles.textarea}`}
        data-testid={testId}
        value={value}
        rows={4}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

export function DraftFormFields({
  labels,
  values,
  assets,
  disabled,
  handlers,
}: {
  labels: { title: string; body: string; titleTestId: string; bodyTestId: string; pickerTestId: string }
  values: { title: string; text: string; selected: readonly string[] }
  assets: readonly DraftAssetOption[]
  disabled: boolean
  handlers: {
    onTitle: (value: string) => void
    onText: (value: string) => void
    onToggle: (assetId: string) => void
  }
}) {
  return (
    <>
      <DraftTitleField
        label={labels.title}
        testId={labels.titleTestId}
        value={values.title}
        disabled={disabled}
        onChange={handlers.onTitle}
      />
      <DraftBodyField
        label={labels.body}
        testId={labels.bodyTestId}
        value={values.text}
        disabled={disabled}
        onChange={handlers.onText}
      />
      <DraftRefPicker
        assets={assets}
        selected={values.selected}
        testId={labels.pickerTestId}
        disabled={disabled}
        onToggle={handlers.onToggle}
      />
    </>
  )
}

export function DraftFormActions({
  testId,
  disabled,
  label,
}: {
  testId: string
  disabled: boolean
  label: string
}) {
  return (
    <div className={styles.formActions}>
      <button
        type="submit"
        className="os-button os-button--secondary"
        data-testid={testId}
        disabled={disabled}
      >
        {label}
      </button>
    </div>
  )
}
