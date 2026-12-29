'use client'

import { useMemo, useState } from 'react'
import { fetchModelInvocation } from '../../../../lib/model-settings-client.ts'
import {
  initialMemberValues,
  type ModelCapability,
  type ModelInvocation,
  type ModelWorkbenchSelection,
} from '../../../../lib/model-settings-model.ts'
import { CapabilityList } from './ModelMemberFields.tsx'
import { InvocationForm } from './ModelMemberForm.tsx'
import { InvocationHistory } from './ModelMemberInvocations.tsx'
import styles from './ModelSettingsPanel.module.css'
import { errorMessage, uniquePurposes, type ModelNotice } from './model-settings-ui.ts'

type Props = {
  base: string
  capabilities: readonly ModelCapability[]
  selections?: readonly ModelWorkbenchSelection[]
  canWrite: boolean
  onNotice: (notice: ModelNotice | null) => void
  onRefresh: () => Promise<void>
}

const DEFAULT_INPUT = '{\n  "prompt": "请用一句话总结今天的计划"\n}'

function useMemberSelection(capabilities: readonly ModelCapability[]) {
  const [purposeFilter, setPurposeFilter] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [values, setValues] = useState<Record<string, string | boolean>>({})
  const [inputText, setInputText] = useState(DEFAULT_INPUT)
  const purposes = uniquePurposes(capabilities.map((profile) => profile.purpose))
  const visible = purposeFilter
    ? capabilities.filter((profile) => profile.purpose === purposeFilter)
    : capabilities
  const selected = capabilities.find((profile) => profile.profileKey === selectedKey)

  function changePurpose(next: string): void {
    setPurposeFilter(next)
    if (selected && next && selected.purpose !== next) {
      setSelectedKey('')
      setValues({})
    }
  }

  function selectProfile(profile: ModelCapability): void {
    if (!profile.available) return
    setSelectedKey(profile.profileKey)
    setValues(initialMemberValues(profile.parameters))
  }

  function setValue(name: string, value: string | boolean): void {
    setValues((previous) => ({ ...previous, [name]: value }))
  }

  return {
    purposeFilter,
    changePurpose,
    purposes,
    visible,
    selected,
    selectedKey,
    selectProfile,
    values,
    setValue,
    inputText,
    setInputText,
  }
}

function useInvocationHistory(base: string, onNotice: (notice: ModelNotice | null) => void) {
  const [invocations, setInvocations] = useState<ModelInvocation[]>([])
  const [refreshingId, setRefreshingId] = useState<string | null>(null)

  function recordInvocation(invocation: ModelInvocation): void {
    setInvocations((previous) => [
      invocation,
      ...previous.filter((item) => item.invocationId !== invocation.invocationId),
    ])
  }

  async function refreshInvocation(invocationId: string): Promise<void> {
    setRefreshingId(invocationId)
    try {
      recordInvocation(await fetchModelInvocation(base, invocationId))
    } catch (error) {
      onNotice({ tone: 'error', text: errorMessage(error) })
    } finally {
      setRefreshingId(null)
    }
  }

  return { invocations, refreshingId, recordInvocation, refreshInvocation }
}

function MemberToolbar({
  purposes,
  purposeFilter,
  busy,
  onPurposeChange,
  onRefresh,
}: {
  purposes: readonly string[]
  purposeFilter: string
  busy: boolean
  onPurposeChange: (value: string) => void
  onRefresh: () => void
}) {
  return (
    <div className={styles.inlineForm}>
      <label className={styles.field}>
        <span>用途</span>
        <select
          className={styles.select}
          data-testid="model-purpose-select"
          value={purposeFilter}
          onChange={(event) => onPurposeChange(event.target.value)}
        >
          <option value="">全部用途</option>
          {purposes.map((purpose) => (
            <option key={purpose} value={purpose}>
              {purpose}
            </option>
          ))}
        </select>
      </label>
      <button
        className={styles.button}
        type="button"
        data-testid="model-member-refresh"
        disabled={busy}
        onClick={onRefresh}
      >
        刷新授权模型
      </button>
    </div>
  )
}

function MemberSectionHead({
  purposes,
  selection,
  busy,
  onRefresh,
}: {
  purposes: readonly string[]
  selection: ReturnType<typeof useMemberSelection>
  busy: boolean
  onRefresh: () => void
}) {
  return (
    <div className={styles.sectionHead}>
      <div>
        <h3>选择授权模型并调用</h3>
        <p className={styles.hint}>仅显示当前工作台已发布且已授权的模型；不可用项会禁用并说明原因。</p>
      </div>
      <MemberToolbar
        purposes={purposes}
        purposeFilter={selection.purposeFilter}
        busy={busy}
        onPurposeChange={selection.changePurpose}
        onRefresh={onRefresh}
      />
    </div>
  )
}

function MemberList({
  selection,
  busy,
  selections,
  onRefresh,
  onSelect,
}: {
  selection: ReturnType<typeof useMemberSelection>
  busy: boolean
  selections: readonly ModelWorkbenchSelection[]
  onRefresh: () => void
  onSelect: (profile: ModelCapability) => void
}) {
  const defaultKeys = useMemo(() => selections.map((item) => item.profileKey), [selections])
  return (
    <section className={styles.section} data-testid="model-member-panel">
      <MemberSectionHead
        purposes={selection.purposes}
        selection={selection}
        busy={busy}
        onRefresh={onRefresh}
      />
      <CapabilityList
        profiles={selection.visible}
        defaultKeys={defaultKeys}
        selectedKey={selection.selectedKey}
        disabled={busy}
        onSelect={onSelect}
      />
    </section>
  )
}

export function useMemberPanel(props: Props) {
  const { base, capabilities, selections = [], canWrite, onNotice, onRefresh } = props
  const selection = useMemberSelection(capabilities)
  const history = useInvocationHistory(base, onNotice)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)

  async function refreshCapabilities(): Promise<void> {
    setBusy(true)
    try {
      await onRefresh()
    } catch (error) {
      onNotice({ tone: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const list = (
    <MemberList
      selection={selection}
      busy={busy}
      selections={selections}
      onRefresh={() => void refreshCapabilities()}
      onSelect={(profile) => {
        selection.selectProfile(profile)
        setOpen(true)
      }}
    />
  )
  if (!selection.selectedKey && !history.invocations.length) return { list }
  const inspector = {
    label: '调用详情',
    open,
    onOpenChange: setOpen,
    children: (
      <div className={styles.details}>
        <InvocationForm
          base={base}
          selected={selection.selected}
          canWrite={canWrite}
          busy={busy}
          values={selection.values}
          inputText={selection.inputText}
          onValueChange={selection.setValue}
          onInputChange={selection.setInputText}
          onSubmit={history.recordInvocation}
          onNotice={onNotice}
          onBusyChange={setBusy}
        />
        <InvocationHistory
          invocations={history.invocations}
          refreshingId={history.refreshingId}
          onRefresh={(id) => void history.refreshInvocation(id)}
        />
      </div>
    ),
  }
  return { list, inspector }
}
