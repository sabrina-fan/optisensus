'use client'

import type { ReactNode, RefObject } from 'react'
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
        <span className="os-nav-link-label">{item.label}</span>
        {item.meta ? <span className="os-nav-link-meta">{item.meta}</span> : null}
      </a>
    </li>
  )
}

function WorkspaceNavGroup({
  group,
  index,
  baseId,
  activeKey,
  onNavigate,
}: {
  group: ShellWorkspaceGroup
  index: number
  baseId: string
  activeKey?: string | undefined
  onNavigate: () => void
}) {
  const headingId = `${baseId}-workspace-${index}`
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
  return (
    <nav className="os-nav" aria-label="工作台切换与导航">
      <OverviewLink overview={overview} activeKey={activeKey} onNavigate={onNavigate} />
      {navigation.length === 0 ? (
        <p className="os-nav-empty">暂无可访问的工作空间</p>
      ) : (
        navigation.map((group, index) => (
          <WorkspaceNavGroup
            key={group.id}
            group={group}
            index={index}
            baseId={baseId}
            activeKey={activeKey}
            onNavigate={onNavigate}
          />
        ))
      )}
    </nav>
  )
}

function ShellSidebar({
  sidebarId,
  open,
  sidebarRef,
  overview,
  navigation,
  activeKey,
  baseId,
  onNavigate,
}: {
  sidebarId: string
  open: boolean
  sidebarRef: RefObject<HTMLElement | null>
  overview?: ShellOverviewLink | undefined
  navigation: readonly ShellWorkspaceGroup[]
  activeKey?: string | undefined
  baseId: string
  onNavigate: () => void
}) {
  return (
    <aside id={sidebarId} className="os-sidebar" data-open={open ? 'true' : 'false'} ref={sidebarRef}>
      <SidebarNav
        overview={overview}
        navigation={navigation}
        activeKey={activeKey}
        baseId={baseId}
        onNavigate={onNavigate}
      />
    </aside>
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

export type ShellBodyProps = {
  navigation?: readonly ShellWorkspaceGroup[] | undefined
  open: boolean
  sidebarId: string
  sidebarRef: RefObject<HTMLElement | null>
  overview?: ShellOverviewLink | undefined
  activeKey?: string | undefined
  baseId: string
  onNavigate: () => void
  mainClass: string
  children: ReactNode
}

export function ShellBody({
  navigation,
  open,
  sidebarId,
  sidebarRef,
  overview,
  activeKey,
  baseId,
  onNavigate,
  mainClass,
  children,
}: ShellBodyProps) {
  const main = (
    <main id="os-main-content" className={mainClass} tabIndex={-1}>
      {children}
    </main>
  )
  if (!navigation) return main
  return (
    <div className="os-shell-body">
      <SidebarScrim open={open} onClose={onNavigate} />
      <ShellSidebar
        sidebarId={sidebarId}
        open={open}
        sidebarRef={sidebarRef}
        overview={overview}
        navigation={navigation}
        activeKey={activeKey}
        baseId={baseId}
        onNavigate={onNavigate}
      />
      {main}
    </div>
  )
}
