'use client'

import { WorkspaceLayout } from '../../layouts/WorkspaceLayout.tsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { modelSettingsBase } from '../../../../lib/model-settings-client.ts'
import { canConfigure, roleLabel, type WorkbenchDetail } from '../../../../lib/workbench-model.ts'
import { IcSystemPromptsPanel } from './IcSystemPromptsPanel.tsx'
import { useMemberPanel } from './ModelMemberPanel.tsx'
import { ModelSelectionPanel } from './ModelSelectionPanel.tsx'
import styles from './ModelSettingsPanel.module.css'
import { loadModelSettingsData, type ModelSettingsData } from './model-settings-data.ts'
import { errorMessage, type ModelNotice } from './model-settings-ui.ts'
import { useMountedRef } from './use-model-request.ts'

function PanelHeader({
  capabilityCount,
  loading,
  onRefresh,
}: {
  capabilityCount: number
  loading: boolean
  onRefresh: () => void
}) {
  return (
    <div className={styles.panelHeader}>
      <div className={styles.row}>
        <h2>配置与调用</h2>
        <p className={styles.metaText} data-testid="model-settings-summary">
          模型配置 {capabilityCount} 项
        </p>
      </div>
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

function useModelSettingsLoader(base: string) {
  const mounted = useMountedRef()
  const latestRequest = useRef(0)

  async function fetchLatest(): Promise<ModelSettingsData | false> {
    const requestId = ++latestRequest.current
    try {
      const loaded = await loadModelSettingsData(base)
      if (!mounted.current || requestId !== latestRequest.current) return false
      return loaded
    } catch (error) {
      if (!mounted.current || requestId !== latestRequest.current) return false
      throw error
    }
  }

  return { mounted, latestRequest, fetchLatest }
}

function useInitialModelSettings(
  base: string,
  mounted: { current: boolean },
  latestRequest: { current: number },
) {
  const [data, setData] = useState<ModelSettingsData>({ capabilities: [], selections: [] })
  const [initialLoading, setInitialLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const requestId = ++latestRequest.current
    setInitialLoading(true)
    loadModelSettingsData(base)
      .then((loaded) => {
        if (!active || !mounted.current || requestId !== latestRequest.current) return
        setData(loaded)
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (!active || !mounted.current || requestId !== latestRequest.current) return
        setLoadError(errorMessage(error))
      })
      .finally(() => {
        if (!active || !mounted.current) return
        setInitialLoading(false)
      })
    return () => {
      active = false
      if (latestRequest.current === requestId) latestRequest.current += 1
    }
  }, [base, latestRequest, mounted])

  return { data, setData, initialLoading, loadError, setLoadError }
}

function useModelSettingsData(base: string) {
  const [refresh, setRefresh] = useState(0)
  const [notice, setNotice] = useState<ModelNotice | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const { mounted, latestRequest, fetchLatest } = useModelSettingsLoader(base)
  const { data, setData, initialLoading, loadError, setLoadError } = useInitialModelSettings(
    base,
    mounted,
    latestRequest,
  )
  const manualInFlight = useRef(false)
  const loading = initialLoading || refreshing

  async function refreshData(): Promise<void> {
    const loaded = await fetchLatest()
    if (loaded !== false) {
      setData(loaded)
      setLoadError(null)
    }
  }

  async function manualRefresh(): Promise<void> {
    if (manualInFlight.current || initialLoading) return
    manualInFlight.current = true
    setRefreshing(true)
    setRefresh((value) => value + 1)
    try {
      const loaded = await fetchLatest()
      if (!mounted.current || loaded === false) return
      setData(loaded)
      setLoadError(null)
      setNotice({ tone: 'ok', text: '已刷新模型配置' })
    } catch (error) {
      if (!mounted.current) return
      setLoadError(errorMessage(error))
      setNotice(null)
    } finally {
      manualInFlight.current = false
      if (mounted.current) setRefreshing(false)
    }
  }

  return { data, loading, loadError, refreshData, manualRefresh, refresh, notice, setNotice }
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
  data: ModelSettingsData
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
          ，仅可选择已授权模型；工作台默认选择由本台管理员维护，越权修改会被服务端拒绝。
        </p>
      )}
    </>
  )
}

export function ModelSettingsPanel({ detail, children }: { detail: WorkbenchDetail; children: ReactNode }) {
  const base = modelSettingsBase(detail.workspace.id, detail.workbench)
  const canManage = canConfigure(detail)
  const state = useModelSettingsData(base)
  const { refresh, notice, setNotice } = state
  const member = useMemberPanel({
    base,
    ...state.data,
    canWrite: detail.canWrite,
    onNotice: setNotice,
    onRefresh: state.refreshData,
  })
  return (
    <section className={styles.settingsPanel} data-testid="model-settings-panel" data-role={detail.role}>
      <WorkspaceLayout
        variant="management"
        label="模型设置"
        navigation={<div>{children}</div>}
        toolbar={
          <PanelHeader
            capabilityCount={state.data.capabilities.length}
            loading={state.loading}
            onRefresh={() => {
              void state.manualRefresh()
            }}
          />
        }
        {...(member.inspector ? { inspector: member.inspector } : {})}
      >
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
        {member.list}
      </WorkspaceLayout>
    </section>
  )
}
