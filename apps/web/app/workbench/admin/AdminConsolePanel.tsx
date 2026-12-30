'use client'

import { useEffect, useRef } from 'react'
import type { AdminConsoleTarget } from '../../../lib/admin-console-model.ts'
import { ROLE_LABELS } from '../../../lib/workbench-model.ts'
import primitives from '../settings/models/SettingsPrimitives.module.css'
import adminStyles from './admin-console.module.css'
import adminSectionStyles from './admin-sections.module.css'
import { AdminLogsSection } from './AdminLogsSection.tsx'
import { AdminModelsSection } from './AdminModelsSection.tsx'
import { AdminSettingsSection } from './AdminSettingsSection.tsx'
import { AdminNoticeBanner } from './AdminShared.tsx'
import { AdminSkillsSection } from './AdminSkillsSection.tsx'
import { AdminUsageSection } from './AdminUsageSection.tsx'
import { AdminUsersSection } from './AdminUsersSection.tsx'
import type { AdminNotice } from './admin-console-ui.ts'
import { SPACE_TABS, WORKBENCH_TABS, type AdminSectionId, type AdminSectionTab } from './admin-sections.ts'
import type { AdminFocusRequest } from './use-admin-section-controller.ts'

function AdminPanelHeader({ target, onRefresh }: { target: AdminConsoleTarget; onRefresh: () => void }) {
  return (
    <div className={`${primitives.panelHeader} ${adminSectionStyles.panelHeader}`}>
      <div>
        <h2 data-testid="admin-panel-title">
          <span data-testid="admin-workspace">{target.workspaceName}</span>
        </h2>
        <p className={primitives.metaText} data-testid="admin-panel-meta">
          <span data-testid="admin-role" data-role={target.role}>
            {ROLE_LABELS[target.role]}
          </span>
          {target.workbench ? (
            <>
              {' '}
              · {target.workbenchLabel}（<span data-testid="admin-workbench">{target.workbench}</span>）
            </>
          ) : (
            ' · 尚未开通工作台'
          )}
        </p>
      </div>
      <div className={primitives.row}>
        <button className={primitives.button} data-testid="admin-refresh" type="button" onClick={onRefresh}>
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
  focusRequest,
  testId,
  onSelect,
}: {
  label: string
  scope: React.ReactNode
  tabs: readonly AdminSectionTab[]
  active: AdminSectionId
  focusRequest: AdminFocusRequest | null
  testId: string
  onSelect: (id: AdminSectionId) => void
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const activeIndex = tabs.findIndex((tab) => tab.id === active)
  const tabbable = activeIndex >= 0 ? activeIndex : 0

  useEffect(() => {
    if (!focusRequest) return
    const index = tabs.findIndex((tab) => tab.id === focusRequest.id)
    if (index >= 0) refs.current[index]?.focus({ preventScroll: true })
  }, [focusRequest, tabs])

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
  focusRequest,
  onSelect,
}: {
  target: AdminConsoleTarget
  active: AdminSectionId
  focusRequest: AdminFocusRequest | null
  onSelect: (id: AdminSectionId) => void
}) {
  const label = target.workbenchLabel ?? target.workbench ?? '当前工作台'
  return (
    <div className={adminStyles.sectionNav} data-testid="admin-section-nav">
      <SectionTabGroup
        label="工作空间级管理"
        scope={
          <span data-testid="admin-space-scope" data-role="admin">
            空间级
          </span>
        }
        tabs={SPACE_TABS}
        active={active}
        focusRequest={focusRequest}
        testId="admin-workspace-sections"
        onSelect={onSelect}
      />
      <SectionTabGroup
        label={`${label}工作台级管理`}
        scope={`工作台级 · ${label}`}
        tabs={WORKBENCH_TABS}
        active={active}
        focusRequest={focusRequest}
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

export function AdminConsolePanel({
  target,
  active,
  visited,
  tokens,
  notice,
  focusRequest,
  onSelect,
  onRefresh,
  onSaved,
}: {
  target: AdminConsoleTarget
  active: AdminSectionId
  visited: readonly AdminSectionId[]
  tokens: Partial<Record<AdminSectionId, number>>
  notice: AdminNotice | null
  focusRequest: AdminFocusRequest | null
  onSelect: (id: AdminSectionId) => void
  onRefresh: () => void
  onSaved: () => void
}) {
  return (
    <section
      className={adminSectionStyles.panel}
      data-testid="admin-console-panel"
      data-workspace-id={target.workspaceId}
      data-role={target.role}
      data-workbench={target.workbench ?? ''}
      data-active-section={active}
    >
      <AdminPanelHeader target={target} onRefresh={onRefresh} />
      <AdminNoticeBanner notice={notice} testId="admin-notice" />
      <SectionNav target={target} active={active} focusRequest={focusRequest} onSelect={onSelect} />
      <AdminSectionPanels
        target={target}
        active={active}
        visited={visited}
        tokens={tokens}
        onSaved={onSaved}
      />
    </section>
  )
}
