'use client'

import { useState, type FormEvent } from 'react'
import { resetModelSelection, saveModelSelection } from '../../../../lib/model-settings-client.ts'
import {
  buildMemberParameters,
  initialMemberValues,
  type ModelCapability,
  type ModelWorkbenchSelection,
} from '../../../../lib/model-settings-model.ts'
import { ParameterFields } from './ModelMemberFields.tsx'
import styles from './ModelSettingsPanel.module.css'
import { errorMessage, uniquePurposes, type ModelNotice } from './model-settings-ui.ts'

type Props = {
  base: string
  capabilities: readonly ModelCapability[]
  selections: readonly ModelWorkbenchSelection[]
  onRefresh: () => Promise<void>
  onNotice: (notice: ModelNotice | null) => void
}

function initialValuesFromSelection(
  capability: ModelCapability | undefined,
  selection: ModelWorkbenchSelection | undefined,
): Record<string, string | boolean> {
  if (!capability) return {}
  const baseValues = initialMemberValues(capability.parameters)
  if (!selection || selection.profileKey !== capability.profileKey) return baseValues
  for (const [key, value] of Object.entries(selection.defaultParameters)) {
    if (typeof value === 'boolean') baseValues[key] = value
    else if (typeof value === 'string' || typeof value === 'number') baseValues[key] = String(value)
  }
  return baseValues
}

function resolveEditorState(
  purposes: readonly string[],
  capabilities: readonly ModelCapability[],
  selections: readonly ModelWorkbenchSelection[],
  purpose: string,
  profileKey: string,
) {
  const effectivePurpose = purposes.includes(purpose) ? purpose : (purposes[0] ?? '')
  const options = capabilities.filter((item) => item.purpose === effectivePurpose && item.available)
  const existing = selections.find((item) => item.purpose === effectivePurpose)
  const effectiveProfileKey = options.some((item) => item.profileKey === profileKey)
    ? profileKey
    : (options.find((item) => item.profileKey === existing?.profileKey)?.profileKey ??
      options[0]?.profileKey ??
      '')
  const selectedCap = options.find((item) => item.profileKey === effectiveProfileKey)
  return { effectivePurpose, options, existing, effectiveProfileKey, selectedCap }
}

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

function SavedSelectionsTable({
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

async function submitSelectionChoice(input: {
  base: string
  purpose: string
  selectedCap: ModelCapability | undefined
  values: Record<string, string | boolean>
  setBusy: (value: boolean) => void
  onRefresh: () => Promise<void>
  onNotice: (notice: ModelNotice | null) => void
}): Promise<void> {
  if (!input.purpose || !input.selectedCap) {
    input.onNotice({ tone: 'error', text: '请选择已授权且可用的模型配置' })
    return
  }
  const built = buildMemberParameters(input.selectedCap.parameters, input.values)
  if (!built.ok) {
    input.onNotice({ tone: 'error', text: built.message })
    return
  }
  input.setBusy(true)
  try {
    await saveModelSelection(input.base, input.purpose, {
      profileKey: input.selectedCap.profileKey,
      defaultParameters: built.value,
    })
    input.onNotice({
      tone: 'ok',
      text: `已保存本工作台 ${input.purpose} 默认模型为 ${input.selectedCap.profileKey}`,
    })
    await input.onRefresh()
  } catch (error) {
    input.onNotice({ tone: 'error', text: errorMessage(error) })
  } finally {
    input.setBusy(false)
  }
}

function useSelectionEditor({
  base,
  purposes,
  capabilities,
  selections,
  setBusy,
  onRefresh,
  onNotice,
}: {
  base: string
  purposes: readonly string[]
  capabilities: readonly ModelCapability[]
  selections: readonly ModelWorkbenchSelection[]
  setBusy: (value: boolean) => void
  onRefresh: () => Promise<void>
  onNotice: (notice: ModelNotice | null) => void
}) {
  const [purpose, setPurpose] = useState<string>(purposes[0] ?? '')
  const [profileKey, setProfileKey] = useState<string>('')
  const resolved = resolveEditorState(purposes, capabilities, selections, purpose, profileKey)
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    initialValuesFromSelection(resolved.selectedCap, resolved.existing),
  )

  function handlePurposeChange(nextPurpose: string): void {
    setPurpose(nextPurpose)
    const next = resolveEditorState(purposes, capabilities, selections, nextPurpose, '')
    setProfileKey(next.effectiveProfileKey)
    setValues(initialValuesFromSelection(next.selectedCap, next.existing))
  }

  function handleProfileChange(nextKey: string): void {
    setProfileKey(nextKey)
    const nextCap = resolved.options.find((item) => item.profileKey === nextKey)
    setValues(initialValuesFromSelection(nextCap, resolved.existing))
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    void submitSelectionChoice({
      base,
      purpose: resolved.effectivePurpose,
      selectedCap: resolved.selectedCap,
      values,
      setBusy,
      onRefresh,
      onNotice,
    })
  }

  return { resolved, values, setValues, handlePurposeChange, handleProfileChange, submit }
}

function SelectionEditor(props: {
  base: string
  purposes: readonly string[]
  capabilities: readonly ModelCapability[]
  selections: readonly ModelWorkbenchSelection[]
  busy: boolean
  setBusy: (value: boolean) => void
  onRefresh: () => Promise<void>
  onNotice: (notice: ModelNotice | null) => void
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

export function ModelSelectionPanel({ base, capabilities, selections, onRefresh, onNotice }: Props) {
  const [busy, setBusy] = useState(false)
  const purposes = uniquePurposes(capabilities.map((item) => item.purpose))

  async function handleReset(purpose: string): Promise<void> {
    setBusy(true)
    try {
      await resetModelSelection(base, purpose)
      onNotice({ tone: 'ok', text: `已清除 ${purpose} 的本工作台默认选择` })
      await onRefresh()
    } catch (error) {
      onNotice({ tone: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.section} data-testid="model-selection-panel">
      <div className={styles.sectionHead}>
        <div>
          <h3>本工作台默认模型与参数</h3>
          <p className={styles.hint} data-testid="shared-catalog-readonly-notice">
            共享模型目录、凭据与版本发布由平台管理员维护；此处只选择本工作台默认模型与允许的业务参数，不修改共享目录。
          </p>
        </div>
      </div>
      <SavedSelectionsTable
        selections={selections}
        busy={busy}
        onReset={(purpose) => {
          void handleReset(purpose)
        }}
      />
      {purposes.length > 0 ? (
        <SelectionEditor
          base={base}
          purposes={purposes}
          capabilities={capabilities}
          selections={selections}
          busy={busy}
          setBusy={setBusy}
          onRefresh={onRefresh}
          onNotice={onNotice}
        />
      ) : (
        <p className={styles.metaText}>当前租户尚无已发布的共享模型。</p>
      )}
    </section>
  )
}
