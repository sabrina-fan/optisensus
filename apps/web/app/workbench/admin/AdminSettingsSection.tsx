'use client'

import { useEffect, useRef, useState } from 'react'
import { fetchAdminSettings, updateAdminSettings } from '../../../lib/admin-console-client.ts'
import type { AdminWorkbenchOption } from '../../../lib/admin-console-model.ts'
import styles from '../settings/models/SettingsPrimitives.module.css'
import { AdminNoticeBanner, AdminSectionHeader } from './AdminShared.tsx'
import { errorMessage, type AdminNotice } from './admin-console-ui.ts'
import { useAdminData } from './use-admin-data.ts'

const EMPTY_WORKBENCHES: readonly AdminWorkbenchOption[] = []

function useMountedRef() {
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  return mountedRef
}

function SettingsWorkbenches({ workbenches }: { workbenches: readonly AdminWorkbenchOption[] }) {
  if (workbenches.length === 0) {
    return (
      <p className={styles.hint} data-testid="admin-settings-workbenches-empty">
        当前工作空间尚未开通工作台。
      </p>
    )
  }
  return (
    <>
      <p className={styles.metaText}>空间已开通的工作台：</p>
      <ul className={styles.list} data-testid="admin-settings-workbenches">
        {workbenches.map((entry) => (
          <li
            key={entry.workbench}
            data-testid="admin-settings-workbench-row"
            data-workbench={entry.workbench}
          >
            <strong>{entry.label}</strong> <code className={styles.code}>{entry.workbench}</code>
          </li>
        ))}
      </ul>
    </>
  )
}

function SettingsForm({
  name,
  onNameChange,
  saving,
  notice,
  workbenches,
  onSubmit,
}: {
  name: string
  onNameChange: (value: string) => void
  saving: boolean
  notice: AdminNotice | null
  workbenches: readonly AdminWorkbenchOption[]
  onSubmit: () => void
}) {
  return (
    <form
      className={styles.card}
      data-testid="admin-settings-form"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <div className={styles.inlineForm}>
        <label className={`${styles.field} ${styles.grow}`}>
          工作空间名称
          <input
            className={styles.input}
            data-testid="admin-settings-name"
            value={name}
            maxLength={200}
            disabled={saving}
            onChange={(event) => onNameChange(event.target.value)}
          />
        </label>
        <button
          className={styles.primaryButton}
          data-testid="admin-settings-submit"
          type="submit"
          disabled={saving}
        >
          {saving ? '保存中…' : '保存设置'}
        </button>
      </div>
      <p className={styles.hint}>修改将写入访问审计与可观测性审计记录，并同步到工作空间与导航。</p>
      <AdminNoticeBanner notice={notice} testId="admin-settings-notice" />
      <SettingsWorkbenches workbenches={workbenches} />
    </form>
  )
}

function useSettingsEditor(
  workspaceId: string,
  workspaceName: string,
  refreshToken: number,
  onSaved: () => void,
) {
  const [name, setName] = useState(workspaceName)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<AdminNotice | null>(null)
  const savingRef = useRef(false)
  const mountedRef = useMountedRef()
  const nameRef = useRef(name)
  const lastServerNameRef = useRef(workspaceName)
  const loadSeqRef = useRef(0)
  const loadSeqAtSaveRef = useRef(0)
  nameRef.current = name

  const state = useAdminData(async () => {
    const seq = ++loadSeqRef.current
    const payload = await fetchAdminSettings(workspaceId)
    return { seq, payload }
  }, [workspaceId, refreshToken])

  useEffect(() => {
    const loaded = state.data
    if (!loaded || savingRef.current) return
    if (loaded.seq <= loadSeqAtSaveRef.current) return
    const serverName = loaded.payload.workspace.name
    const clean = nameRef.current === lastServerNameRef.current
    lastServerNameRef.current = serverName
    if (!clean) return
    nameRef.current = serverName
    setName(serverName)
  }, [state.data])

  async function submit(): Promise<void> {
    if (savingRef.current) return
    const trimmed = name.trim()
    if (!trimmed) {
      setNotice({ tone: 'error', text: '工作空间名称不能为空' })
      return
    }
    savingRef.current = true
    setSaving(true)
    try {
      const updated = await updateAdminSettings(workspaceId, trimmed)
      if (!mountedRef.current) return
      loadSeqAtSaveRef.current = loadSeqRef.current
      lastServerNameRef.current = updated.workspace.name
      nameRef.current = updated.workspace.name
      setName(updated.workspace.name)
      setNotice({ tone: 'ok', text: `设置已保存并记录审计：${updated.workspace.name}` })
      onSaved()
    } catch (error) {
      if (!mountedRef.current) return
      setNotice({ tone: 'error', text: errorMessage(error) })
    } finally {
      savingRef.current = false
      if (mountedRef.current) setSaving(false)
    }
  }

  return { state, name, setName, saving, notice, submit }
}

export function AdminSettingsSection({
  workspaceId,
  workspaceName,
  refreshToken,
  onSaved,
}: {
  workspaceId: string
  workspaceName: string
  refreshToken: number
  onSaved: () => void
}) {
  const editor = useSettingsEditor(workspaceId, workspaceName, refreshToken, onSaved)
  const workbenches = editor.state.data?.payload.workbenches ?? EMPTY_WORKBENCHES
  return (
    <section className={styles.section} data-testid="admin-settings-section">
      <AdminSectionHeader
        title="工作空间设置"
        description="更新工作空间名称；变更写入审计并同步导航。"
        badge={<span className={styles.countBadge}>{workbenches.length} 个工作台</span>}
      />
      {editor.state.loading && !editor.state.data ? (
        <p className={styles.metaText} data-testid="admin-settings-loading">
          正在加载设置…
        </p>
      ) : null}
      {editor.state.error ? (
        <p className={styles.noticeError} data-testid="admin-settings-error" role="alert">
          {editor.state.error}
        </p>
      ) : null}
      <SettingsForm
        name={editor.name}
        onNameChange={editor.setName}
        saving={editor.saving}
        notice={editor.notice}
        workbenches={workbenches}
        onSubmit={() => {
          void editor.submit()
        }}
      />
    </section>
  )
}
