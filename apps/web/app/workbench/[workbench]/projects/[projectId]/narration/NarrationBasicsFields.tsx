'use client'

import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import styles from './narration.module.css'

type FieldChange = (field: keyof NarrationForm, value: string) => void

type BasicsFieldProps = {
  form: NarrationForm
  disabled: boolean
  kindLocked?: boolean
  onFieldChange: FieldChange
}

function BasicsTopFields({ form, disabled, kindLocked, onFieldChange }: BasicsFieldProps) {
  return (
    <>
      <label className={styles.field}>
        <span>任务类型</span>
        <select
          className={styles.select}
          data-testid="narration-task-kind"
          value={form.kind}
          disabled={disabled || kindLocked === true}
          onChange={(event) => onFieldChange('kind', event.target.value)}
        >
          <option value="narration">口播任务</option>
          <option value="tour">场景带看</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>任务名称</span>
        <input
          className={styles.input}
          data-testid="narration-task-name"
          value={form.name}
          disabled={disabled}
          onChange={(event) => onFieldChange('name', event.target.value)}
        />
      </label>
      <div className={styles.twoColumns}>
        <label className={styles.field}>
          <span>语速</span>
          <input
            className={styles.input}
            data-testid="narration-task-speed"
            type="number"
            step="0.1"
            min="2"
            max="9"
            value={form.speed}
            disabled={disabled}
            onChange={(event) => onFieldChange('speed', event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>预算</span>
          <input
            className={styles.input}
            data-testid="narration-task-budget"
            type="number"
            step="1"
            min="1"
            max={Number.MAX_SAFE_INTEGER}
            required
            value={form.budget}
            disabled={disabled}
            onChange={(event) => onFieldChange('budget', event.target.value)}
          />
        </label>
      </div>
    </>
  )
}

function BasicsTextFields({ form, disabled, onFieldChange }: BasicsFieldProps) {
  return (
    <>
      <label className={styles.field}>
        <span>口播文案 · {form.script.length} 字</span>
        <textarea
          className={styles.textarea}
          data-testid="narration-task-script"
          rows={5}
          value={form.script}
          disabled={disabled}
          onChange={(event) => onFieldChange('script', event.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>场景描述</span>
        <textarea
          className={styles.textarea}
          data-testid="narration-task-scene"
          rows={3}
          value={form.scene}
          disabled={disabled}
          onChange={(event) => onFieldChange('scene', event.target.value)}
        />
      </label>
    </>
  )
}

export function BasicsFields(props: BasicsFieldProps) {
  return (
    <div className={styles.sectionBlock}>
      <BasicsTopFields {...props} />
      <BasicsTextFields {...props} />
    </div>
  )
}
