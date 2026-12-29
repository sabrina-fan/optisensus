'use client'
import { useJmCny } from './JmMoney.tsx'

import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import studio from './studio.module.css'
import { ToolButton } from './StudioTool.tsx'
import styles from './narration.module.css'

type FieldChange = (field: keyof NarrationForm, value: string) => void

type BasicsFieldProps = {
  form: NarrationForm
  disabled: boolean
  kindLocked?: boolean
  onFieldChange: FieldChange
}

export function ModeFields({ form, disabled, kindLocked, onFieldChange }: BasicsFieldProps) {
  return (
    <section className={studio.between}>
      <div role="radiogroup" aria-label="视频生成方式" className={studio.mode}>
        {(['narration', 'tour'] as const).map((kind) => (
          <label key={kind}>
            <input
              type="radio"
              name="jm-mode"
              value={kind}
              checked={form.kind === kind}
              disabled={disabled || kindLocked}
              onChange={() => onFieldChange('kind', kind)}
            />
            <span>{kind === 'tour' ? '场景带看' : '连续口播'}</span>
          </label>
        ))}
      </div>
      <div className={studio.row}>
        <ToolButton tool="presets">选预设</ToolButton>
        <ToolButton tool="references" />
        {form.kind === 'tour' ? (
          <ToolButton tool="tour" />
        ) : (
          <ToolButton tool="settings">场景描述</ToolButton>
        )}
        <ToolButton tool="prompts" />
      </div>
    </section>
  )
}

export function ScriptFields({ form, disabled, onFieldChange }: BasicsFieldProps) {
  return (
    <section className={studio.writing}>
      <div className={studio.between}>
        <h2>
          <label htmlFor="jm-script">{form.kind === 'tour' ? '带看文案' : '口播文案'}</label>
        </h2>
        <small>{form.script.length} 字</small>
      </div>
      <textarea
        id="jm-script"
        data-testid="narration-task-script"
        className={studio.script}
        rows={5}
        placeholder={
          form.kind === 'tour' ? '写下每个场景的解说，每行预览一段…' : '输入口播文案，每行预览一段…'
        }
        value={form.script}
        disabled={disabled}
        onChange={(event) => onFieldChange('script', event.target.value)}
      />
      <div className={studio.between}>
        <div className={studio.row}>
          <ToolButton tool="transcribe" />
          <ToolButton tool="segments" />
        </div>
        <button
          type="button"
          className={studio.split}
          disabled={!form.script.trim()}
          onClick={() => document.getElementById('jm-first-line')?.focus()}
        >
          预览分段<span aria-hidden="true"> →</span>
        </button>
      </div>
    </section>
  )
}

export function TaskSettings({ form, disabled, kindLocked, onFieldChange }: BasicsFieldProps) {
  const cny = useJmCny()
  return (
    <div className={styles.twoColumns}>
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
        <span>{cny ? '网页积分上限（独立规划）' : '任务积分上限（仅用于规划）'}</span>
        <input
          className={styles.input}
          data-testid="narration-task-credit-budget"
          type="number"
          step="1"
          min="1"
          max={Number.MAX_SAFE_INTEGER}
          placeholder="未设置"
          value={form.creditBudget ?? ''}
          disabled={disabled}
          onChange={(event) => onFieldChange('creditBudget', event.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>{cny ? 'API 人民币预算（元）' : '平台预算（微元，独立限额）'}</span>
        <input
          className={styles.input}
          data-testid="narration-task-budget"
          type={cny ? 'text' : 'number'}
          inputMode="decimal"
          required
          value={cny ? (form.budgetCny ?? (kindLocked ? '' : '100')) : form.budget}
          disabled={disabled}
          onChange={(event) => onFieldChange(cny ? 'budgetCny' : 'budget', event.target.value)}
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
    </div>
  )
}

export function SpeedField({ form, disabled, onFieldChange }: BasicsFieldProps) {
  return (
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
  )
}
