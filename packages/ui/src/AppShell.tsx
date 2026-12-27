'use client'

import {
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from 'react'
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

function useSidebarFocus(
  open: boolean,
  setOpen: Dispatch<SetStateAction<boolean>>,
  sidebarRef: RefObject<HTMLElement | null>,
  toggleRef: RefObject<HTMLButtonElement | null>,
): void {
  useEffect(() => {
    if (!open) return
    const first = sidebarRef.current?.querySelector<HTMLElement>('a[href], button:not([disabled])')
    first?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      toggleRef.current?.focus()
    }
    const desktop = window.matchMedia('(min-width: 900px)')
    const closeDrawer = () => setOpen(false)
    desktop.addEventListener('change', closeDrawer)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      desktop.removeEventListener('change', closeDrawer)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, setOpen, sidebarRef, toggleRef])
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
  const sidebarRef = useRef<HTMLDivElement>(null)
  const baseId = useId()
  const sidebarId = `${baseId}-os-sidebar`
  const navigationAvailable = navigation !== undefined
  useSidebarFocus(open, setOpen, sidebarRef, toggleRef)
  const classes = shellClassNames(navigationAvailable, mainClassName)
  const closeNavigation = () => setOpen(false)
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
            sidebarRef={sidebarRef}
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
