'use client'

import { useCallback, useId, useRef, useState, type ReactNode } from 'react'
import { OfflineBanner, type OfflineCopy } from './OfflineBanner.tsx'
import { ShellNavigation } from './ShellNavigation.tsx'
import { ShellTopbar } from './ShellTopbar.tsx'
import type { ShellBrand, ShellOverviewLink, ShellUser, ShellWorkspaceGroup } from './shell-types.ts'

export type AppShellProps = {
  brand: ShellBrand
  navigation?: readonly ShellWorkspaceGroup[] | undefined
  overview?: ShellOverviewLink | undefined
  activeKey?: string | undefined
  user?: ShellUser | undefined
  onSignOut?: (() => void) | undefined
  signOutBusy?: boolean | undefined
  signOutLabel?: string | undefined
  offlineCopy?: OfflineCopy | undefined
  testId?: string | undefined
  mainClassName?: string | undefined
  children: ReactNode
}

function shellClassNames(
  navigationAvailable: boolean,
  mainClassName: string | undefined,
): { shell: string; main: string } {
  const plain = navigationAvailable ? '' : 'os-main--plain'
  return {
    shell: navigationAvailable ? 'os-shell' : 'os-shell os-shell--plain',
    main: ['os-main', plain, mainClassName ?? ''].filter(Boolean).join(' '),
  }
}

export function AppShell({
  brand,
  navigation,
  overview,
  activeKey,
  user,
  onSignOut,
  signOutBusy = false,
  signOutLabel = '退出登录',
  offlineCopy,
  testId,
  mainClassName,
  children,
}: AppShellProps) {
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const baseId = useId()
  const sidebarId = `${baseId}-os-sidebar`
  const navigationAvailable = navigation !== undefined
  const classes = shellClassNames(navigationAvailable, mainClassName)
  const closeNavigation = useCallback(() => setOpen(false), [])
  const toggleNavigation = () => setOpen((value) => !value)

  return (
    <div className={classes.shell} data-testid={testId}>
      <ShellTopbar
        brand={brand}
        navigationAvailable={navigationAvailable}
        open={open}
        sidebarId={sidebarId}
        toggleRef={toggleRef}
        onToggle={toggleNavigation}
        user={user}
        onSignOut={onSignOut}
        signOutBusy={signOutBusy}
        signOutLabel={signOutLabel}
      >
        {navigation && (
          <ShellNavigation
            navigation={navigation}
            open={open}
            sidebarId={sidebarId}
            key={activeKey}
            toggleRef={toggleRef}
            overview={overview}
            activeKey={activeKey}
            baseId={baseId}
            onNavigate={closeNavigation}
          />
        )}
      </ShellTopbar>
      {offlineCopy ? <OfflineBanner copy={offlineCopy} /> : null}
      <main id="os-main-content" className={classes.main} tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}
