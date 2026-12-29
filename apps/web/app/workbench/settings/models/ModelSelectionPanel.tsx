'use client'

import { useMemo, useState } from 'react'
import { resetModelSelection, saveModelSelection } from '../../../../lib/model-settings-client.ts'
import {
  buildMemberParameters,
  type ModelCapability,
  type ModelWorkbenchSelection,
} from '../../../../lib/model-settings-model.ts'
import { SavedSelectionsTable, SelectionEditor } from './ModelSelectionParts.tsx'
import styles from './ModelSettingsPanel.module.css'
import type { SelectionChoice } from './model-selection-state.ts'
import { errorMessage, uniquePurposes, type ModelNotice } from './model-settings-ui.ts'
import { useMountedRef, useSingleFlight } from './use-model-request.ts'

type Props = {
  base: string
  capabilities: readonly ModelCapability[]
  selections: readonly ModelWorkbenchSelection[]
  onRefresh: () => Promise<void>
  onNotice: (notice: ModelNotice | null) => void
}

function useSelectionActions(
  base: string,
  onRefresh: () => Promise<void>,
  onNotice: (notice: ModelNotice | null) => void,
) {
  const [busy, setBusy] = useState(false)
  const mounted = useMountedRef()
  const { run, locked } = useSingleFlight(setBusy)

  async function save(choice: SelectionChoice): Promise<boolean> {
    if (locked.current) return false
    if (!choice.purpose || !choice.selectedCap) {
      onNotice({ tone: 'error', text: '请选择已授权且可用的模型配置' })
      return false
    }
    const selectedCap = choice.selectedCap
    const built = buildMemberParameters(selectedCap.parameters, choice.values)
    if (!built.ok) {
      onNotice({ tone: 'error', text: built.message })
      return false
    }
    let saved = false
    await run(async () => {
      try {
        await saveModelSelection(base, choice.purpose, {
          profileKey: selectedCap.profileKey,
          defaultParameters: built.value,
        })
        saved = true
        if (!mounted.current) return
        onNotice({
          tone: 'ok',
          text: `已保存本工作台 ${choice.purpose} 默认模型为 ${selectedCap.profileKey}`,
        })
        await onRefresh()
      } catch (error) {
        if (mounted.current) onNotice({ tone: 'error', text: errorMessage(error) })
      }
    })
    return saved
  }

  async function reset(purpose: string): Promise<void> {
    if (locked.current) return
    await run(async () => {
      try {
        await resetModelSelection(base, purpose)
        if (!mounted.current) return
        onNotice({ tone: 'ok', text: `已清除 ${purpose} 的本工作台默认选择` })
        await onRefresh()
      } catch (error) {
        if (mounted.current) onNotice({ tone: 'error', text: errorMessage(error) })
      }
    })
  }

  return { busy, save, reset }
}

export function ModelSelectionPanel({ base, capabilities, selections, onRefresh, onNotice }: Props) {
  const purposes = useMemo(() => uniquePurposes(capabilities.map((item) => item.purpose)), [capabilities])
  const { busy, save, reset } = useSelectionActions(base, onRefresh, onNotice)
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
          void reset(purpose)
        }}
      />
      {purposes.length > 0 ? (
        <SelectionEditor
          purposes={purposes}
          capabilities={capabilities}
          selections={selections}
          busy={busy}
          onSave={save}
        />
      ) : (
        <p className={styles.metaText}>当前租户尚无已发布的共享模型。</p>
      )}
    </section>
  )
}
