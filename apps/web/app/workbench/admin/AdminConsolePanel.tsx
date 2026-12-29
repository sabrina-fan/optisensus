'use client'

import { useRouter } from 'next/navigation.js'
import { useRef, useState } from 'react'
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

type AdminSectionId = 'users' | 'settings' | 'models' | 'skills' | 'usage' | 'logs'
type SectionTab = { id: AdminSectionId; label: string }

const SPACE_TABS: readonly SectionTab[] = [
  { id: 'users', label: '成员与角色' },
  { id: 'settings', label: '工作空间设置' },
]

const WORKBENCH_TABS: readonly SectionTab[] = [
  { id: 'models', label: '模型授权' },
  { id: 'skills', label: '技能提示词' },
  { id: 'usage', label: '用量账本' },
  { id: 'logs', label: '运行日志' },
]

function AdminPanelHeader({ target, onRefresh }: { target: AdminConsoleTarget; onRefresh: () => void }) {
  return (
    <div className={`${styles.panelHeader} ${adminStyles.panelHeader}`}>
      <div>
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
          刷新当前分区
        </button>
      </div>
    </div>
  )
}

function nextTabIndex(key: string, index: number, count: number): number | undefined {
  if (count === 0) return undefined
  if (key === 'ArrowRight') return (index + 1) % count
  if (key === 'ArrowLeft') return (index - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return undefined
}

function SectionTabGroup({
  label,
  scope,
  tabs,
  active,
  testId,
  onSelect,
}: {
  label: string
  scope: string
  tabs: readonly SectionTab[]
  active: AdminSectionId
  testId: string
  onSelect: (id: AdminSectionId) => void
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const activeIndex = tabs.findIndex((tab) => tab.id === active)
  const tabbable = activeIndex >= 0 ? activeIndex : 0

  function handleKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number): void {
    const next = nextTabIndex(event.key, index, tabs.length)
    if (next === undefined) return
    event.preventDefault()
    onSelect(tabs[next]!.id)
    refs.current[next]?.focus()
  }

  return (
    <div className={adminStyles.navGroup} data-testid={testId} role="group" aria-label={label}>
      <p className={adminStyles.navScope}>{scope}</p>
      <div className={adminStyles.navTabs} role="tablist" aria-label={label}>
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(node) => {
              refs.current[index] = node
            }}
            id={`admin-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={active === tab.id}
            aria-controls={`admin-section-${tab.id}`}
            tabIndex={index === tabbable ? 0 : -1}
            className={adminStyles.navTab}
            data-testid={`admin-section-tab-${tab.id}`}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(event) => handleKey(event, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function SectionNav({
  target,
  active,
  onSelect,
}: {
  target: AdminConsoleTarget
  active: AdminSectionId
  onSelect: (id: AdminSectionId) => void
}) {
  const label = target.workbenchLabel ?? target.workbench ?? '当前工作台'
  return (
    <div className={adminStyles.sectionNav} data-testid="admin-section-nav">
      <SectionTabGroup
        label="工作空间级管理"
        scope="空间级"
        tabs={SPACE_TABS}
        active={active}
        testId="admin-workspace-sections"
        onSelect={onSelect}
      />
      <SectionTabGroup
        label={`${label}工作台级管理`}
        scope={`工作台级 · ${label}`}
        tabs={WORKBENCH_TABS}
        active={active}
        testId="admin-workbench-sections"
        onSelect={onSelect}
      />
    </div>
  )
}

function SectionPanel({
  id,
  active,
  children,
}: {
  id: AdminSectionId
  active: AdminSectionId
  children: React.ReactNode
}) {
  return (
    <div
      id={`admin-section-${id}`}
      className={adminStyles.sectionPanel}
      data-testid={`admin-section-panel-${id}`}
      role="tabpanel"
      aria-labelledby={`admin-tab-${id}`}
      hidden={active !== id}
    >
      {children}
    </div>
  )
}

function SpaceSectionPanels({
  target,
  active,
  visited,
  token,
  onSaved,
}: {
  target: AdminConsoleTarget
  active: AdminSectionId
  visited: readonly AdminSectionId[]
  token: (id: AdminSectionId) => number
  onSaved: () => void
}) {
  return (
    <>
      {visited.includes('users') ? (
        <SectionPanel id="users" active={active}>
          <AdminUsersSection workspaceId={target.workspaceId} refreshToken={token('users')} />
        </SectionPanel>
      ) : null}
      {visited.includes('settings') ? (
        <SectionPanel id="settings" active={active}>
          <AdminSettingsSection
            workspaceId={target.workspaceId}
            workspaceName={target.workspaceName}
            refreshToken={token('settings')}
            onSaved={onSaved}
          />
        </SectionPanel>
      ) : null}
    </>
  )
}

function WorkbenchSectionPanels({
  target,
  active,
  visited,
  token,
}: {
  target: AdminConsoleTarget
  active: AdminSectionId
  visited: readonly AdminSectionId[]
  token: (id: AdminSectionId) => number
}) {
  const workbench = target.workbench
  const workspaceId = target.workspaceId
  return (
    <>
      {visited.includes('models') ? (
        <SectionPanel id="models" active={active}>
          <AdminModelsSection
            workspaceId={workspaceId}
            workbench={workbench}
            refreshToken={token('models')}
          />
        </SectionPanel>
      ) : null}
      {visited.includes('skills') ? (
        <SectionPanel id="skills" active={active}>
          <AdminSkillsSection
            workspaceId={workspaceId}
            workbench={workbench}
            refreshToken={token('skills')}
          />
        </SectionPanel>
      ) : null}
      {visited.includes('usage') ? (
        <SectionPanel id="usage" active={active}>
          <AdminUsageSection workspaceId={workspaceId} workbench={workbench} refreshToken={token('usage')} />
        </SectionPanel>
      ) : null}
      {visited.includes('logs') ? (
        <SectionPanel id="logs" active={active}>
          <AdminLogsSection workspaceId={workspaceId} workbench={workbench} refreshToken={token('logs')} />
        </SectionPanel>
      ) : null}
    </>
  )
}

function AdminSectionPanels({
  target,
  active,
  visited,
  tokens,
  onSaved,
}: {
  target: AdminConsoleTarget
  active: AdminSectionId
  visited: readonly AdminSectionId[]
  tokens: Partial<Record<AdminSectionId, number>>
  onSaved: () => void
}) {
  const token = (id: AdminSectionId) => tokens[id] ?? 0
  return (
    <div className={adminStyles.sectionPanels} data-testid="admin-panel-sections">
      <SpaceSectionPanels target={target} active={active} visited={visited} token={token} onSaved={onSaved} />
      <WorkbenchSectionPanels target={target} active={active} visited={visited} token={token} />
    </div>
  )
}

export function AdminConsolePanel({ target }: { target: AdminConsoleTarget }) {
  const router = useRouter()
  const [active, setActive] = useState<AdminSectionId>('users')
  const [visited, setVisited] = useState<AdminSectionId[]>(['users'])
  const [tokens, setTokens] = useState<Partial<Record<AdminSectionId, number>>>({})
  const [notice, setNotice] = useState<AdminNotice | null>(null)

  function bump(id: AdminSectionId): void {
    setTokens((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }))
  }

  function selectSection(id: AdminSectionId): void {
    setActive(id)
    setVisited((current) => (current.includes(id) ? current : [...current, id]))
  }

  function refreshActive(): void {
    bump(active)
    setNotice({ tone: 'ok', text: '已刷新当前分区数据' })
  }

  function handleSaved(): void {
    bump('logs')
    router.refresh()
  }

  return (
    <section
      className={`${styles.panel} ${adminStyles.panel}`}
      data-testid="admin-console-panel"
      data-workspace-id={target.workspaceId}
      data-role={target.role}
      data-workbench={target.workbench ?? ''}
      data-active-section={active}
    >
      <AdminPanelHeader target={target} onRefresh={refreshActive} />
      <AdminNoticeBanner notice={notice} testId="admin-notice" />
      <SectionNav target={target} active={active} onSelect={selectSection} />
      <AdminSectionPanels
        target={target}
        active={active}
        visited={visited}
        tokens={tokens}
        onSaved={handleSaved}
      />
    </section>
  )
}
