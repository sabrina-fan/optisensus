'use client'

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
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

type NavigationProps = {
  overview?: ShellOverviewLink | undefined
  navigation: readonly ShellWorkspaceGroup[]
  activeKey?: string | undefined
  baseId: string
  onNavigate: () => void
  open: boolean
  sidebarId: string
  toggleRef: RefObject<HTMLButtonElement | null>
}

const navigationControls = 'nav a[href], nav select:enabled'

// 原生模态隔离背景，首尾显式循环，避免 Tab 跳到浏览器工具栏。
function cycleNavigation(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab') return
  const controls = event.currentTarget.querySelectorAll<HTMLElement>(navigationControls)
  const first = controls[0]
  const last = controls[controls.length - 1]
  if (event.target !== (event.shiftKey ? first : last)) return
  event.preventDefault()
  const target = event.shiftKey ? last : first
  target?.focus()
}

function useDrawer(open: boolean, toggleRef: NavigationProps['toggleRef'], onNavigate: () => void) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const sidebarRef = useRef<HTMLDivElement>(null)
  const desktopFocus = useRef<number | null>(null)
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) {
      if (desktopFocus.current !== null) {
        const controls = sidebarRef.current?.querySelectorAll<HTMLElement>(navigationControls)
        controls?.[desktopFocus.current]?.focus()
        desktopFocus.current = null
      }
      return
    }
    const toggle = toggleRef.current
    const desktop = window.matchMedia('(min-width: 900px)')
    const switchToDesktop = () => {
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>(navigationControls))
      desktopFocus.current = Math.max(
        0,
        controls.findIndex((el) => el === document.activeElement),
      )
      onNavigate()
    }
    dialog.showModal()
    desktop.addEventListener('change', switchToDesktop)
    if (desktop.matches) switchToDesktop()
    return () => {
      desktop.removeEventListener('change', switchToDesktop)
      dialog.close()
      toggle?.focus()
    }
  }, [open, toggleRef, onNavigate])
  return { dialogRef, sidebarRef }
}

export function ShellNavigation({
  overview,
  navigation,
  activeKey,
  baseId,
  onNavigate,
  open,
  sidebarId,
  toggleRef,
}: NavigationProps) {
  const { dialogRef, sidebarRef } = useDrawer(open, toggleRef, onNavigate)
  const [selected, setSelected] = useState<string>()
  const current = navigation.find((group) => group.workbenches.some((item) => item.key === activeKey))
  const group = navigation.find((item) => item.id === selected) ?? current ?? navigation[0]
  const sidebar = (
    <div ref={sidebarRef} id={sidebarId} className="os-sidebar" data-open={open}>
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
    </div>
  )
  if (!open) return sidebar
  return (
    <dialog
      ref={dialogRef}
      className="os-nav-dialog"
      aria-label="导航菜单"
      onCancel={onNavigate}
      onKeyDown={cycleNavigation}
    >
      {sidebar}
      <button
        type="button"
        className="os-sidebar-scrim"
        aria-label="关闭导航"
        tabIndex={-1}
        onClick={onNavigate}
      />
    </dialog>
  )
}
