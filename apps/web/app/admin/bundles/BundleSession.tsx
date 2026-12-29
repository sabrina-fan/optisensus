'use client'

import { useCallback, type ReactNode } from 'react'
import { useSessionAccess } from '../../workbench/WorkbenchSessionProvider.tsx'
import type { ScopeCheck } from '../../workbench/use-session-revalidation.ts'

export function BundleSession({ actor, children }: { actor: string; children: ReactNode }) {
  const check = useCallback<ScopeCheck>(
    (account) => (account.id === actor && account.role === 'platform_admin' ? 'active' : 'changed'),
    [actor],
  )
  const access = useSessionAccess(check)
  if (access !== 'active') {
    return (
      <main>
        <p role="alert">
          无法确认当前管理员身份。<a href="/admin/bundles">重新进入资料发布</a>
        </p>
      </main>
    )
  }
  return children
}
