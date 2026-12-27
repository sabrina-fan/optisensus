'use client'

import type { ReactNode, RefObject } from 'react'
import type { ShellBrand, ShellUser } from './shell-types.ts'
import { ThemeToggle } from './ThemeToggle.tsx'

function userInitial(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  const first = Array.from(trimmed)[0]
  return first ? first.toUpperCase() : '?'
}

function NavToggle({
  open,
  sidebarId,
  toggleRef,
  onToggle,
}: {
  open: boolean
  sidebarId: string
  toggleRef: RefObject<HTMLButtonElement | null>
  onToggle: () => void
}) {
  return (
    <button
      ref={toggleRef}
      type="button"
      className="os-button os-button--ghost os-nav-toggle"
      aria-expanded={open}
      aria-controls={sidebarId}
      onClick={onToggle}
      data-testid="nav-toggle"
    >
      <span className="os-nav-toggle-bars" aria-hidden="true" />
      菜单
    </button>
  )
}

function BrandLink({ brand }: { brand: ShellBrand }) {
  return (
    <a
      className="os-brand"
      href={brand.href}
      aria-label={['O', brand.name, brand.tagline, '首页'].filter(Boolean).join(' ')}
    >
      <span className="os-brand-mark" aria-hidden="true">
        O
      </span>{' '}
      <span className="os-brand-text">
        <strong>{brand.name}</strong>
        {brand.tagline ? <span>{brand.tagline}</span> : null}
      </span>
    </a>
  )
}

function UserChip({ user }: { user: ShellUser }) {
  return (
    <div className="os-user" title={user.email ?? user.name}>
      <span className="os-user-avatar" aria-hidden="true">
        {userInitial(user.name)}
      </span>
      <span className="os-user-text">
        <strong>{user.name}</strong>
        {user.email ? <span>{user.email}</span> : null}
      </span>
    </div>
  )
}

function SignOutButton({ onSignOut, busy, label }: { onSignOut: () => void; busy: boolean; label: string }) {
  return (
    <button
      type="button"
      className="os-button os-button--ghost"
      onClick={onSignOut}
      disabled={busy}
      data-testid="sign-out-button"
    >
      {busy ? '正在退出…' : label}
    </button>
  )
}

function TopbarStart({
  navigationAvailable,
  open,
  sidebarId,
  toggleRef,
  onToggle,
  brand,
}: {
  navigationAvailable: boolean
  open: boolean
  sidebarId: string
  toggleRef: RefObject<HTMLButtonElement | null>
  onToggle: () => void
  brand: ShellBrand
}) {
  return (
    <div className="os-topbar-start">
      {navigationAvailable ? (
        <NavToggle open={open} sidebarId={sidebarId} toggleRef={toggleRef} onToggle={onToggle} />
      ) : null}
      <BrandLink brand={brand} />
    </div>
  )
}

function TopbarActions({
  user,
  onSignOut,
  signOutBusy,
  signOutLabel,
}: {
  user?: ShellUser | undefined
  onSignOut?: (() => void) | undefined
  signOutBusy: boolean
  signOutLabel: string
}) {
  return (
    <div className="os-topbar-actions">
      {user ? <UserChip user={user} /> : null}
      <ThemeToggle />
      {onSignOut ? <SignOutButton onSignOut={onSignOut} busy={signOutBusy} label={signOutLabel} /> : null}
    </div>
  )
}

export type ShellTopbarProps = {
  children: ReactNode
  brand: ShellBrand
  navigationAvailable: boolean
  open: boolean
  sidebarId: string
  toggleRef: RefObject<HTMLButtonElement | null>
  onToggle: () => void
  user?: ShellUser | undefined
  onSignOut?: (() => void) | undefined
  signOutBusy: boolean
  signOutLabel: string
}

export function ShellTopbar({
  children,
  brand,
  navigationAvailable,
  open,
  sidebarId,
  toggleRef,
  onToggle,
  user,
  onSignOut,
  signOutBusy,
  signOutLabel,
}: ShellTopbarProps) {
  return (
    <header className="os-topbar">
      <a className="os-skip-link" href="#os-main-content">
        跳到主要内容
      </a>
      <TopbarStart
        navigationAvailable={navigationAvailable}
        open={open}
        sidebarId={sidebarId}
        toggleRef={toggleRef}
        onToggle={onToggle}
        brand={brand}
      />
      {children}
      <TopbarActions
        user={user}
        onSignOut={onSignOut}
        signOutBusy={signOutBusy}
        signOutLabel={signOutLabel}
      />
    </header>
  )
}
