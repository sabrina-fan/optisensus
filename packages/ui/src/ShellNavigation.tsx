'use client'

import { useState, type RefObject } from 'react'
import type { ShellOverviewLink, ShellWorkbenchLink, ShellWorkspaceGroup } from './shell-types.ts'

function OverviewLink({
  overview,
  activeKey,
  onNavigate,
}: {
  overview?: ShellOverviewLink | undefined
  activeKey?: string | undefined
  onNavigate: () => void
}) {
  if (!overview) return null
  return (
    <a
      className="os-nav-link os-nav-overview"
      href={overview.href}
      aria-current={activeKey === overview.key ? 'page' : undefined}
      onClick={onNavigate}
    >
      <span className="os-nav-icon" aria-hidden="true">
        ▦
      </span>
      <span>{overview.label}</span>
    </a>
  )
}

function NavWorkbenchLink({
  item,
  active,
  onNavigate,
}: {
  item: ShellWorkbenchLink
  active: boolean
  onNavigate: () => void
}) {
  return (
    <li>
      <a
        className="os-nav-link"
        href={item.href}
        aria-current={active ? 'page' : undefined}
        data-nav-workbench={item.key}
        onClick={onNavigate}
      >
        <span className="os-nav-link-label" title={item.label}>
          {item.compactLabel ? (
            <>
              <span className="os-nav-full-label">{item.label}</span>
              <span aria-hidden="true">{item.compactLabel}</span>
            </>
          ) : (
            item.label
          )}
        </span>
        {item.meta ? <span className="os-nav-link-meta">{item.meta}</span> : null}
      </a>
    </li>
  )
}

function WorkspaceNavGroup({
  group,
  baseId,
  activeKey,
  onNavigate,
}: {
  group: ShellWorkspaceGroup
  baseId: string
  activeKey?: string | undefined
  onNavigate: () => void
}) {
  const headingId = `${baseId}-workspace`
  return (
    <section className="os-nav-group" aria-labelledby={headingId}>
      <div className="os-nav-group-head">
        <h2 id={headingId}>{group.name}</h2>
        <span className="os-badge os-badge--neutral">{group.roleLabel}</span>
      </div>
      {group.workbenches.length === 0 ? (
        <p className="os-nav-empty">尚未开通工作台</p>
      ) : (
        <ul className="os-nav-list">
          {group.workbenches.map((item) => (
            <NavWorkbenchLink
              key={item.key}
              item={item}
              active={activeKey === item.key}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function SidebarNav({
  overview,
  navigation,
  activeKey,
  baseId,
  onNavigate,
}: {
  overview?: ShellOverviewLink | undefined
  navigation: readonly ShellWorkspaceGroup[]
  activeKey?: string | undefined
  baseId: string
  onNavigate: () => void
}) {
  const [selected, setSelected] = useState<string>()
  const current = navigation.find((group) => group.workbenches.some((item) => item.key === activeKey))
  const group = navigation.find((item) => item.id === selected) ?? current ?? navigation[0]
  return (
    <nav className="os-nav" aria-label="工作台切换与导航">
      <OverviewLink overview={overview} activeKey={activeKey} onNavigate={onNavigate} />
      {navigation.length > 1 && (
        <select
          aria-label="切换工作空间导航"
          value={group?.id}
          onChange={(event) => setSelected(event.target.value)}
        >
          {navigation.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.roleLabel}
            </option>
          ))}
        </select>
      )}
      {group ? (
        <WorkspaceNavGroup group={group} baseId={baseId} activeKey={activeKey} onNavigate={onNavigate} />
      ) : (
        <p className="os-nav-empty">暂无可访问的工作空间</p>
      )}
    </nav>
  )
}

function SidebarScrim({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <button
      type="button"
      className="os-sidebar-scrim"
      aria-label="关闭导航"
      tabIndex={-1}
      data-open={open ? 'true' : 'false'}
      onClick={onClose}
    />
  )
}

type NavigationProps = Parameters<typeof SidebarNav>[0] & {
  open: boolean
  sidebarId: string
  sidebarRef: RefObject<HTMLDivElement | null>
}

export function ShellNavigation({ open, sidebarId, sidebarRef, ...props }: NavigationProps) {
  return (
    <>
      <SidebarScrim open={open} onClose={props.onNavigate} />
      <div id={sidebarId} className="os-sidebar" data-open={open} ref={sidebarRef}>
        <SidebarNav key={props.activeKey} {...props} />
      </div>
    </>
  )
}
