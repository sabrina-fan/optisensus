'use client'

import { useEffect, useState } from 'react'
import {
  fetchAdminCredentials,
  fetchAdminProfiles,
  fetchModelCapabilities,
  modelSettingsBase,
} from '../../../../lib/model-settings-client.ts'
import type {
  ModelAdminProfile,
  ModelCapability,
  ModelCredential,
} from '../../../../lib/model-settings-model.ts'
import { ROLE_LABELS, type WorkbenchDetail } from '../../../../lib/workbench-model.ts'
import { ModelAdminPanel } from './ModelAdminPanel.tsx'
import { ModelMemberPanel } from './ModelMemberPanel.tsx'
import styles from './ModelSettingsPanel.module.css'
import { errorMessage, type ModelNotice } from './model-settings-ui.ts'

type LoadedData = {
  capabilities: ModelCapability[]
  profiles: ModelAdminProfile[]
  credentials: ModelCredential[]
}

async function loadModelSettings(base: string, canManage: boolean): Promise<LoadedData> {
  const capabilities = await fetchModelCapabilities(base)
  if (!canManage) return { capabilities, profiles: [], credentials: [] }
  const [profiles, credentials] = await Promise.all([fetchAdminProfiles(base), fetchAdminCredentials(base)])
  return { capabilities, profiles, credentials }
}

function isModelManager(detail: WorkbenchDetail): boolean {
  return detail.role === 'owner' || detail.role === 'admin'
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
          {detail.workspace.name} · {detail.label}（{detail.workbench}）· {ROLE_LABELS[detail.role]} ·
          可用配置 {capabilityCount} 项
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

function useModelSettingsData(base: string, canManage: boolean) {
  const [data, setData] = useState<LoadedData>({
    capabilities: [],
    profiles: [],
    credentials: [],
  })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    loadModelSettings(base, canManage)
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
  }, [base, canManage])

  async function refreshData(): Promise<void> {
    const loaded = await loadModelSettings(base, canManage)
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
  const showInitialLoading = loading && data.capabilities.length === 0 && data.profiles.length === 0
  return (
    <>
      {showInitialLoading ? (
        <p className={styles.metaText} data-testid="model-settings-loading">
          正在加载模型配置…
        </p>
      ) : null}
      {canManage ? (
        <ModelAdminPanel
          base={base}
          profiles={data.profiles}
          credentials={data.credentials}
          onRefresh={refreshData}
          onNotice={setNotice}
        />
      ) : (
        <p className={styles.hint} data-testid="model-settings-role-hint">
          当前角色为{ROLE_LABELS[detail.role]}
          ，仅可查看并选择已授权的模型配置；配置管理需所有者或管理员。越权修改会被服务端拒绝并记录审计。
        </p>
      )}
      <ModelMemberPanel
        base={base}
        capabilities={data.capabilities}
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
  const state = useModelSettingsData(base, canManage)
  const [notice, setNotice] = useState<ModelNotice | null>(null)

  async function manualRefresh(): Promise<void> {
    try {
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
