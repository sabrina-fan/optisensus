'use client'

import { useRouter } from 'next/navigation.js'
import { useState } from 'react'
import type { AdminConsoleTarget } from '../../../lib/admin-console-model.ts'
import { ROLE_LABELS } from '../../../lib/workbench-model.ts'
import styles from '../settings/models/ModelSettingsPanel.module.css'
import adminStyles from './admin-console.module.css'
import { AdminLogsSection } from './AdminLogsSection.tsx'
import { AdminModelsSection } from './AdminModelsSection.tsx'
import { AdminSettingsSection } from './AdminSettingsSection.tsx'
import { AdminNoticeBanner } from './AdminShared.tsx'
import { AdminSkillsSection } from './AdminSkillsSection.tsx'
import { AdminUsageSection } from './AdminUsageSection.tsx'
import { AdminUsersSection } from './AdminUsersSection.tsx'
import type { AdminNotice } from './admin-console-ui.ts'

function AdminPanelHeader({ target, onRefresh }: { target: AdminConsoleTarget; onRefresh: () => void }) {
  return (
    <div className={styles.panelHeader}>
      <div>
        <p className={styles.eyebrow}>WORKBENCH · 管理后台</p>
        <h2 data-testid="admin-panel-title">{target.workspaceName}</h2>
        <p className={styles.metaText} data-testid="admin-panel-meta">
          {ROLE_LABELS[target.role]}
          {target.workbench
            ? ` · ${target.workbenchLabel ?? target.workbench}（${target.workbench}）`
            : ' · 尚未开通工作台'}
        </p>
      </div>
      <div className={styles.row}>
        <button className={styles.button} data-testid="admin-refresh" type="button" onClick={onRefresh}>
          刷新数据
        </button>
      </div>
    </div>
  )
}

function WorkspaceScope({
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
  return (
    <div
      className={adminStyles.group}
      data-testid="admin-workspace-sections"
      role="group"
      aria-label="工作空间级管理"
    >
      <p className={adminStyles.scopeLabel}>空间级：成员与工作空间设置</p>
      <AdminUsersSection workspaceId={workspaceId} refreshToken={refreshToken} />
      <AdminSettingsSection
        workspaceId={workspaceId}
        workspaceName={workspaceName}
        refreshToken={refreshToken}
        onSaved={onSaved}
      />
    </div>
  )
}

function WorkbenchScope({ target, refreshToken }: { target: AdminConsoleTarget; refreshToken: number }) {
  const label = target.workbenchLabel ?? target.workbench ?? '当前工作台'
  return (
    <div
      className={adminStyles.group}
      data-testid="admin-workbench-sections"
      role="group"
      aria-label={`${label}工作台级管理`}
    >
      <p className={adminStyles.scopeLabel}>工作台级：{label} 的模型、技能、用量与日志</p>
      <AdminModelsSection
        workspaceId={target.workspaceId}
        workbench={target.workbench}
        refreshToken={refreshToken}
      />
      <AdminSkillsSection
        workspaceId={target.workspaceId}
        workbench={target.workbench}
        refreshToken={refreshToken}
      />
      <AdminUsageSection
        workspaceId={target.workspaceId}
        workbench={target.workbench}
        refreshToken={refreshToken}
      />
      <AdminLogsSection
        workspaceId={target.workspaceId}
        workbench={target.workbench}
        refreshToken={refreshToken}
      />
    </div>
  )
}

export function AdminConsolePanel({ target }: { target: AdminConsoleTarget }) {
  const router = useRouter()
  const [refreshToken, setRefreshToken] = useState(0)
  const [notice, setNotice] = useState<AdminNotice | null>(null)

  function refreshAll(): void {
    setRefreshToken((current) => current + 1)
    setNotice({ tone: 'ok', text: '已刷新管理后台数据' })
  }

  function handleSaved(): void {
    setRefreshToken((current) => current + 1)
    router.refresh()
  }

  return (
    <section
      className={styles.panel}
      data-testid="admin-console-panel"
      data-workspace-id={target.workspaceId}
      data-role={target.role}
      data-workbench={target.workbench ?? ''}
    >
      <AdminPanelHeader target={target} onRefresh={refreshAll} />
      <AdminNoticeBanner notice={notice} testId="admin-notice" />
      <WorkspaceScope
        workspaceId={target.workspaceId}
        workspaceName={target.workspaceName}
        refreshToken={refreshToken}
        onSaved={handleSaved}
      />
      <WorkbenchScope target={target} refreshToken={refreshToken} />
    </section>
  )
}
