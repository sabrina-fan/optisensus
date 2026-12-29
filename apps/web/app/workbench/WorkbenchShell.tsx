'use client'

import { AppShell, FormMessage, type ShellUser, type ShellWorkspaceGroup } from '@optisensus/ui'
import { useRouter } from 'next/navigation.js'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from 'react'
import { readJsonRecord } from '../../lib/identity-client.ts'
import { SHELL_OFFLINE_COPY, WORKBENCH_BRAND } from '../../lib/shell-config.ts'
import { overviewNavigationKey } from '../../lib/shell-navigation.ts'
import { useWorkbenchSession } from './WorkbenchSessionProvider.tsx'
import styles from './WorkbenchShell.module.css'

const overview = { key: overviewNavigationKey(), label: '工作空间总览', href: '/workbench' }

async function requestSignOut() {
  try {
    const response = await fetch('/api/auth/sign-out', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      signal: AbortSignal.timeout(10000),
    })
    if (response.status === 401) return 'expired'
    if (response.ok && (await readJsonRecord(response))?.success === true) return 'signed-out'
    return 'failed'
  } catch {
    return 'offline'
  }
}

type SignOutState = 'idle' | 'busy' | 'failed' | 'offline'

function signOutError(state: SignOutState): string | undefined {
  if (state === 'offline') return '网络连接异常，无法确认是否已退出登录。请检查网络后重试。'
  if (state === 'failed') return '退出登录失败，请重试。'
  return undefined
}

function useWorkbenchSignOut(signOutConfirmation: string | undefined) {
  const router = useRouter()
  const pending = useRef(false)
  const [state, setState] = useState<SignOutState>('idle')

  async function signOut() {
    if (pending.current || (signOutConfirmation && !window.confirm(signOutConfirmation))) return
    pending.current = true
    setState('busy')
    const result = await requestSignOut()
    if (result === 'signed-out' || result === 'expired') {
      router.replace(result === 'expired' ? '/login?reason=session-expired' : '/login')
      return
    }
    pending.current = false
    setState(result)
  }

  return { state, signOut: () => void signOut() }
}

function requireChip(scope: RefObject<HTMLDivElement | null>) {
  return scope.current?.querySelector<HTMLElement>('.os-user') ?? null
}

function bindAccountChip(
  scope: RefObject<HTMLDivElement | null>,
  popoverId: string,
  visibleUser: ShellUser | undefined,
  identityOpen: boolean,
  setIdentityOpen: Dispatch<SetStateAction<boolean>>,
) {
  const chip = requireChip(scope)
  if (!chip || !visibleUser) return
  const label = '当前登录账号：' + visibleUser.name + (visibleUser.email ? '，' + visibleUser.email : '')
  chip.tabIndex = 0
  chip.setAttribute('role', 'button')
  chip.setAttribute('aria-label', label)
  chip.setAttribute('aria-controls', popoverId)
  chip.setAttribute('aria-expanded', String(identityOpen))
  chip.removeAttribute('title')

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!event.repeat) setIdentityOpen((open) => !open)
    } else if (event.key === 'Tab' && identityOpen) {
      setIdentityOpen(false)
    }
  }
  const onClick = () => setIdentityOpen((open) => !open)
  chip.addEventListener('keydown', onKeyDown)
  chip.addEventListener('click', onClick)
  return () => {
    chip.removeEventListener('keydown', onKeyDown)
    chip.removeEventListener('click', onClick)
  }
}

function useAccountChip(
  scope: RefObject<HTMLDivElement | null>,
  popoverId: string,
  visibleUser: ShellUser | undefined,
  identityOpen: boolean,
  setIdentityOpen: Dispatch<SetStateAction<boolean>>,
) {
  useLayoutEffect(
    () => bindAccountChip(scope, popoverId, visibleUser, identityOpen, setIdentityOpen),
    [identityOpen, popoverId, scope, setIdentityOpen, visibleUser],
  )
}

function usePopoverPosition(
  scope: RefObject<HTMLDivElement | null>,
  hasUser: boolean,
  identityOpen: boolean,
  setIdentityOpen: Dispatch<SetStateAction<boolean>>,
) {
  const [style, setStyle] = useState<CSSProperties>({})
  useLayoutEffect(() => {
    if (!identityOpen || !hasUser) return
    const reposition = () => {
      const topbar = scope.current?.querySelector<HTMLElement>('.os-topbar')
      if (!topbar) return
      const rect = topbar.getBoundingClientRect()
      if (rect.bottom <= 0) {
        setIdentityOpen(false)
        return
      }
      setStyle({
        top: Math.round(rect.bottom + 8),
        right: Math.max(12, Math.round(window.innerWidth - rect.right)),
      })
    }
    reposition()
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [hasUser, identityOpen, scope, setIdentityOpen])
  return style
}

function useDismissOutside(
  scope: RefObject<HTMLDivElement | null>,
  popover: RefObject<HTMLDivElement | null>,
  identityOpen: boolean,
  setIdentityOpen: Dispatch<SetStateAction<boolean>>,
) {
  useLayoutEffect(() => {
    if (!identityOpen) return
    const dismissOutside = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (requireChip(scope)?.contains(target) || popover.current?.contains(target)) return
      setIdentityOpen(false)
    }
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setIdentityOpen(false)
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissOnEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissOnEscape)
    }
  }, [identityOpen, popover, scope, setIdentityOpen])
}

function AccountDetails({
  id,
  popover,
  user,
  style,
}: {
  id: string
  popover: RefObject<HTMLDivElement | null>
  user: ShellUser
  style: CSSProperties
}) {
  return (
    <div
      ref={popover}
      id={id}
      className={styles.accountPopover}
      role="region"
      aria-label="当前登录账号"
      data-testid="workbench-account-details"
      style={style}
    >
      <p className={styles.accountEyebrow}>当前登录账号</p>
      <dl className={styles.accountDetails}>
        <div>
          <dt>姓名</dt>
          <dd data-testid="workbench-account-name">{user.name}</dd>
        </div>
        {user.email ? (
          <div>
            <dt>邮箱</dt>
            <dd data-testid="workbench-account-email">{user.email}</dd>
          </div>
        ) : null}
      </dl>
    </div>
  )
}

export function WorkbenchShell({
  navigation,
  activeKey,
  user,
  mainClassName,
  signOutConfirmation,
  children,
}: {
  navigation: readonly ShellWorkspaceGroup[]
  activeKey: string
  user?: ShellUser | undefined
  mainClassName?: string | undefined
  signOutConfirmation?: string | undefined
  children: ReactNode
}) {
  const session = useWorkbenchSession()
  const visibleName = session ? session.user?.name : user?.name
  const visibleEmail = session ? session.user?.email : user?.email
  const visibleUser = useMemo(
    () => (visibleName === undefined ? undefined : { name: visibleName, email: visibleEmail }),
    [visibleEmail, visibleName],
  )
  const scopeRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const popoverId = useId()
  const [identityOpen, setIdentityOpen] = useState(false)
  const { state, signOut } = useWorkbenchSignOut(signOutConfirmation)
  const popoverStyle = usePopoverPosition(scopeRef, visibleUser !== undefined, identityOpen, setIdentityOpen)
  const error = signOutError(state)
  useEffect(() => setIdentityOpen(false), [visibleUser])
  useAccountChip(scopeRef, popoverId, visibleUser, identityOpen, setIdentityOpen)
  useDismissOutside(scopeRef, popoverRef, identityOpen, setIdentityOpen)

  return (
    <div ref={scopeRef} className={styles.scope}>
      <AppShell
        brand={WORKBENCH_BRAND}
        navigation={navigation}
        overview={overview}
        activeKey={activeKey}
        user={visibleUser}
        mainClassName={mainClassName}
        onSignOut={signOut}
        signOutBusy={state === 'busy'}
        offlineCopy={SHELL_OFFLINE_COPY}
      >
        {error && (
          <FormMessage kind="error" testId="sign-out-error">
            {error}
          </FormMessage>
        )}
        {children}
      </AppShell>
      {identityOpen && visibleUser && (
        <AccountDetails id={popoverId} popover={popoverRef} user={visibleUser} style={popoverStyle} />
      )}
    </div>
  )
}
