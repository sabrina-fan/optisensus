'use client'

import { useEffect, useState } from 'react'
import {
  fetchModelCapabilities,
  fetchModelSelections,
  modelSettingsBase,
} from '../../../../lib/model-settings-client.ts'
import type { ModelCapability, ModelWorkbenchSelection } from '../../../../lib/model-settings-model.ts'
import { roleLabel, type WorkbenchDetail } from '../../../../lib/workbench-model.ts'
import { IcSystemPromptsPanel } from './IcSystemPromptsPanel.tsx'
import { ModelMemberPanel } from './ModelMemberPanel.tsx'
import { ModelSelectionPanel } from './ModelSelectionPanel.tsx'
import styles from './ModelSettingsPanel.module.css'
import { errorMessage, type ModelNotice } from './model-settings-ui.ts'

type LoadedData = {
  capabilities: ModelCapability[]
  selections: ModelWorkbenchSelection[]
}

async function loadModelSettings(base: string): Promise<LoadedData> {
  const [capabilities, selections] = await Promise.all([
    fetchModelCapabilities(base),
    fetchModelSelections(base),
  ])
  return { capabilities, selections }
}

function isModelManager(detail: WorkbenchDetail): boolean {
  return detail.canConfigure ?? (detail.role === 'owner' || detail.role === 'admin')
}

function PanelHeader({
  detail,
  capabilityCount,
  loading,
  onRefresh,
}: {
  detail: WorkbenchDetail
  capabilityCount: number
  loading: boolean
  onRefresh: () => void
}) {
  return (
    <div className={styles.panelHeader}>
      <div>
        <p className={styles.eyebrow}>SYSTEM SETTINGS · 模型接入</p>
        <h2>模型配置</h2>
        <p className={styles.metaText} data-testid="model-settings-summary">
          {detail.workspace.name} · {detail.label}（{detail.workbench}）· {roleLabel(detail)} · 可用配置{' '}
          {capabilityCount} 项
        </p>
      </div>
      <div className={styles.row}>
        <button
          className={styles.button}
          data-testid="model-settings-refresh"
          type="button"
          disabled={loading}
          onClick={onRefresh}
        >
          {loading ? '刷新中…' : '刷新配置'}
        </button>
      </div>
    </div>
  )
}

function NoticeBanner({ notice }: { notice: ModelNotice | null }) {
  if (!notice) return null
  return (
    <div
      className={notice.tone === 'error' ? styles.noticeError : styles.noticeOk}
      data-testid="model-settings-notice"
      data-tone={notice.tone}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      {notice.text}
    </div>
  )
}

function useModelSettingsData(base: string) {
  const [data, setData] = useState<LoadedData>({ capabilities: [], selections: [] })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    loadModelSettings(base)
      .then((loaded) => {
        if (!active) return
        setData(loaded)
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (active) setLoadError(errorMessage(error))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [base])

  async function refreshData(): Promise<void> {
    const loaded = await loadModelSettings(base)
    setData(loaded)
    setLoadError(null)
  }

  async function manualRefresh(): Promise<void> {
    setLoading(true)
    try {
      await refreshData()
    } catch (error) {
      setLoadError(errorMessage(error))
      throw error
    } finally {
      setLoading(false)
    }
  }

  return { data, loading, loadError, refreshData, manualRefresh }
}

function PanelBody({
  detail,
  base,
  canManage,
  data,
  loading,
  refreshData,
  setNotice,
}: {
  detail: WorkbenchDetail
  base: string
  canManage: boolean
  data: LoadedData
  loading: boolean
  refreshData: () => Promise<void>
  setNotice: (notice: ModelNotice | null) => void
}) {
  const showInitialLoading = loading && data.capabilities.length === 0
  return (
    <>
      {showInitialLoading ? (
        <p className={styles.metaText} data-testid="model-settings-loading">
          正在加载模型配置…
        </p>
      ) : null}
      {canManage ? (
        <ModelSelectionPanel
          base={base}
          capabilities={data.capabilities}
          selections={data.selections}
          onRefresh={refreshData}
          onNotice={setNotice}
        />
      ) : (
        <p className={styles.hint} data-testid="model-settings-role-hint">
          当前角色为{roleLabel(detail)}
          ，仅可查看并选择已授权的模型配置；工作台默认选择需所有者或管理员维护，共享模型目录仅限平台管理员维护。越权修改会被服务端拒绝并记录审计。
        </p>
      )}
      <ModelMemberPanel
        base={base}
        capabilities={data.capabilities}
        selections={data.selections}
        canWrite={detail.canWrite}
        onNotice={setNotice}
        onRefresh={refreshData}
      />
    </>
  )
}

export function ModelSettingsPanel({ detail }: { detail: WorkbenchDetail }) {
  const base = modelSettingsBase(detail.workspace.id, detail.workbench)
  const canManage = isModelManager(detail)
  const state = useModelSettingsData(base)
  const [refresh, setRefresh] = useState(0)
  const [notice, setNotice] = useState<ModelNotice | null>(null)

  async function manualRefresh(): Promise<void> {
    try {
      setRefresh((value) => value + 1)
      await state.manualRefresh()
      setNotice({ tone: 'ok', text: '已刷新模型配置' })
    } catch (error) {
      setNotice({ tone: 'error', text: errorMessage(error) })
    }
  }

  return (
    <section className={styles.panel} data-testid="model-settings-panel" data-role={detail.role}>
      <PanelHeader
        detail={detail}
        capabilityCount={state.data.capabilities.length}
        loading={state.loading}
        onRefresh={() => {
          void manualRefresh()
        }}
      />
      <NoticeBanner notice={notice} />
      {state.loadError ? (
        <p className={styles.noticeError} data-testid="model-settings-error" role="alert">
          {state.loadError}
        </p>
      ) : null}
      {detail.workbench === 'ic' ? (
        <IcSystemPromptsPanel key={`${base}:${detail.role}:${refresh}`} base={base} canManage={canManage} />
      ) : null}
      <PanelBody
        detail={detail}
        base={base}
        canManage={canManage}
        data={state.data}
        loading={state.loading}
        refreshData={state.refreshData}
        setNotice={setNotice}
      />
    </section>
  )
}
