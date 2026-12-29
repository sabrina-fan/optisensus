'use client'

import type { ModelCapability, ModelWorkbenchSelection } from '../../../../lib/model-settings-model.ts'
import { ParameterFields } from './ModelMemberFields.tsx'
import styles from './ModelSettingsPanel.module.css'
import type { SelectionChoice } from './model-selection-state.ts'
import { useSelectionEditor } from './use-selection-editor.ts'

function SelectionRow({
  item,
  busy,
  onReset,
}: {
  item: ModelWorkbenchSelection
  busy: boolean
  onReset: (purpose: string) => void
}) {
  return (
    <tr data-testid="model-selection-row" data-purpose={item.purpose} data-profile-key={item.profileKey}>
      <td data-label="用途">
        <code className={styles.code}>{item.purpose}</code>
      </td>
      <td data-label="默认模型档案">
        <code className={styles.code}>{item.profileKey}</code>
      </td>
      <td data-label="默认业务参数">
        <code className={styles.code}>{JSON.stringify(item.defaultParameters)}</code>
      </td>
      <td data-label="操作">
        <button
          type="button"
          className={styles.smallButton}
          data-testid={`model-selection-reset-${item.purpose}`}
          disabled={busy}
          onClick={() => onReset(item.purpose)}
        >
          清除
        </button>
      </td>
    </tr>
  )
}

export function SavedSelectionsTable({
  selections,
  busy,
  onReset,
}: {
  selections: readonly ModelWorkbenchSelection[]
  busy: boolean
  onReset: (purpose: string) => void
}) {
  if (selections.length === 0) {
    return (
      <p className={styles.metaText} data-testid="model-selections-empty">
        当前工作台尚未保存默认模型选择。
      </p>
    )
  }
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} data-testid="model-selections-table">
        <thead>
          <tr>
            <th>用途</th>
            <th>默认模型档案</th>
            <th>允许的默认业务参数</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {selections.map((item) => (
            <SelectionRow key={item.purpose} item={item} busy={busy} onReset={onReset} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SelectionSelects({
  purposes,
  effectivePurpose,
  options,
  effectiveProfileKey,
  busy,
  onPurposeChange,
  onProfileChange,
}: {
  purposes: readonly string[]
  effectivePurpose: string
  options: readonly ModelCapability[]
  effectiveProfileKey: string
  busy: boolean
  onPurposeChange: (next: string) => void
  onProfileChange: (next: string) => void
}) {
  return (
    <div className={styles.inlineForm}>
      <label className={styles.field}>
        <span>用途</span>
        <select
          className={styles.select}
          data-testid="model-selection-purpose"
          value={effectivePurpose}
          disabled={busy || purposes.length === 0}
          onChange={(event) => onPurposeChange(event.target.value)}
        >
          {purposes.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      <label className={`${styles.field} ${styles.grow}`}>
        <span>默认模型（仅已授权项）</span>
        <select
          className={styles.select}
          data-testid="model-selection-profile"
          value={effectiveProfileKey}
          disabled={busy || options.length === 0}
          onChange={(event) => onProfileChange(event.target.value)}
        >
          {options.length === 0 ? <option value="">无可用模型</option> : null}
          {options.map((item) => (
            <option key={item.profileKey} value={item.profileKey}>
              {item.displayName}（{item.profileKey} · v{item.configVersion}）
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function SelectionEditor(props: {
  purposes: readonly string[]
  capabilities: readonly ModelCapability[]
  selections: readonly ModelWorkbenchSelection[]
  busy: boolean
  onSave: (choice: SelectionChoice) => Promise<boolean>
}) {
  const editor = useSelectionEditor(props)
  const { resolved } = editor
  return (
    <form className={styles.card} data-testid="model-selection-form" onSubmit={editor.submit}>
      <SelectionSelects
        purposes={props.purposes}
        effectivePurpose={resolved.effectivePurpose}
        options={resolved.options}
        effectiveProfileKey={resolved.effectiveProfileKey}
        busy={props.busy}
        onPurposeChange={editor.handlePurposeChange}
        onProfileChange={editor.handleProfileChange}
      />
      {resolved.selectedCap ? (
        <ParameterFields
          fields={resolved.selectedCap.parameters}
          values={editor.values}
          disabled={props.busy}
          onChange={(name, value) => editor.setValues((prev) => ({ ...prev, [name]: value }))}
        />
      ) : null}
      <div className={styles.actions}>
        <button
          className={styles.primaryButton}
          data-testid="model-selection-save"
          type="submit"
          disabled={props.busy || !resolved.selectedCap}
        >
          {props.busy ? '保存中…' : '保存本工作台选择'}
        </button>
      </div>
    </form>
  )
}
