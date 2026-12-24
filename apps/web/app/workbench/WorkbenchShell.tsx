'use client'

import { AppShell, type ShellUser, type ShellWorkspaceGroup } from '@optisensus/ui'
import { useRouter } from 'next/navigation.js'
import { useState, type ReactNode } from 'react'
import { SHELL_OFFLINE_COPY, WORKBENCH_BRAND } from '../../lib/shell-config.ts'
import { overviewNavigationKey } from '../../lib/shell-navigation.ts'

export function WorkbenchShell({
  navigation,
  activeKey,
  user,
  children,
}: {
  navigation: readonly ShellWorkspaceGroup[]
  activeKey: string
  user?: ShellUser | undefined
  children: ReactNode
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function signOut() {
    setBusy(true)
    try {
      await fetch('/api/auth/sign-out', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      })
    } finally {
      setBusy(false)
      router.replace('/login')
    }
  }

  return (
    <AppShell
      brand={WORKBENCH_BRAND}
      navigation={navigation}
      overview={{ key: overviewNavigationKey(), label: '工作空间总览', href: '/workbench' }}
      activeKey={activeKey}
      user={user}
      onSignOut={() => {
        void signOut()
      }}
      signOutBusy={busy}
      offlineCopy={SHELL_OFFLINE_COPY}
    >
      {children}
    </AppShell>
  )
}
