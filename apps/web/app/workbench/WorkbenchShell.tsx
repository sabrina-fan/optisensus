'use client'

import { AppShell, FormMessage, type ShellUser, type ShellWorkspaceGroup } from '@optisensus/ui'
import { useRouter } from 'next/navigation.js'
import { useRef, useState, type ReactNode } from 'react'
import { readJsonRecord } from '../../lib/identity-client.ts'
import { SHELL_OFFLINE_COPY, WORKBENCH_BRAND } from '../../lib/shell-config.ts'
import { overviewNavigationKey } from '../../lib/shell-navigation.ts'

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

  return (
    <AppShell
      brand={WORKBENCH_BRAND}
      navigation={navigation}
      overview={overview}
      activeKey={activeKey}
      user={user}
      mainClassName={mainClassName}
      onSignOut={() => {
        void signOut()
      }}
      signOutBusy={state === 'busy'}
      offlineCopy={SHELL_OFFLINE_COPY}
    >
      {(state === 'failed' || state === 'offline') && (
        <FormMessage kind="error" testId="sign-out-error">
          {state === 'offline'
            ? '网络连接异常，无法确认是否已退出登录。请检查网络后重试。'
            : '退出登录失败，请重试。'}
        </FormMessage>
      )}
      {children}
    </AppShell>
  )
}
