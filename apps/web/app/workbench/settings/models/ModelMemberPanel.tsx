'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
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
import { useMountedRef, useSingleFlight } from './use-model-request.ts'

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
  const purposes = useMemo(
    () => uniquePurposes(capabilities.map((profile) => profile.purpose)),
    [capabilities],
  )
  const effectivePurposeFilter = purposes.includes(purposeFilter) ? purposeFilter : ''
  const visible = useMemo(
    () =>
      effectivePurposeFilter
        ? capabilities.filter((profile) => profile.purpose === effectivePurposeFilter)
        : capabilities,
    [capabilities, effectivePurposeFilter],
  )
  const selected = capabilities.find((profile) => profile.profileKey === selectedKey && profile.available)

  useEffect(() => {
    if (purposeFilter && !purposes.includes(purposeFilter)) setPurposeFilter('')
    if (!selectedKey) return
    const current = capabilities.find((profile) => profile.profileKey === selectedKey)
    if (!current || !current.available) {
      setSelectedKey('')
      setValues({})
    }
  }, [capabilities, purposes, purposeFilter, selectedKey])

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
    purposeFilter: effectivePurposeFilter,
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
  const [refreshingIds, setRefreshingIds] = useState<ReadonlySet<string>>(() => new Set())
  const mounted = useMountedRef()
  const inFlight = useRef(new Set<string>())
  const baseRef = useRef(base)
  baseRef.current = base

  function recordInvocation(invocation: ModelInvocation): void {
    setInvocations((previous) => [
      invocation,
      ...previous.filter((item) => item.invocationId !== invocation.invocationId),
    ])
  }

  async function refreshInvocation(invocationId: string): Promise<void> {
    if (inFlight.current.has(invocationId)) return
    inFlight.current.add(invocationId)
    const requestBase = base
    setRefreshingIds((previous) => new Set(previous).add(invocationId))
    try {
      const invocation = await fetchModelInvocation(requestBase, invocationId)
      if (!mounted.current || baseRef.current !== requestBase) return
      recordInvocation(invocation)
    } catch (error) {
      if (mounted.current && baseRef.current === requestBase) {
        onNotice({ tone: 'error', text: errorMessage(error) })
      }
    } finally {
      inFlight.current.delete(invocationId)
      if (mounted.current) {
        setRefreshingIds((previous) => {
          const next = new Set(previous)
          next.delete(invocationId)
          return next
        })
      }
    }
  }

  return { invocations, refreshingIds, recordInvocation, refreshInvocation }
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

function useCapabilityRefresh(
  onRefresh: () => Promise<void>,
  onNotice: (notice: ModelNotice | null) => void,
) {
  const [refreshing, setRefreshing] = useState(false)
  const mounted = useMountedRef()
  const { run, locked } = useSingleFlight(setRefreshing)

  function refresh(): void {
    if (locked.current) return
    void run(async () => {
      try {
        await onRefresh()
      } catch (error) {
        if (mounted.current) onNotice({ tone: 'error', text: errorMessage(error) })
      }
    })
  }

  return { refreshing, refresh }
}

export function useMemberPanel(props: Props) {
  const { base, capabilities, selections = [], canWrite, onNotice, onRefresh } = props
  const selection = useMemberSelection(capabilities)
  const history = useInvocationHistory(base, onNotice)
  const capability = useCapabilityRefresh(onRefresh, onNotice)
  const [submittingInvocation, setSubmittingInvocation] = useState(false)
  const [open, setOpen] = useState(false)
  const busy = capability.refreshing || submittingInvocation

  const list = (
    <MemberList
      selection={selection}
      busy={busy}
      selections={selections}
      onRefresh={capability.refresh}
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
          onBusyChange={setSubmittingInvocation}
        />
        <InvocationHistory
          invocations={history.invocations}
          refreshingIds={history.refreshingIds}
          onRefresh={(id) => void history.refreshInvocation(id)}
        />
      </div>
    ),
  }
  return { list, inspector }
}
