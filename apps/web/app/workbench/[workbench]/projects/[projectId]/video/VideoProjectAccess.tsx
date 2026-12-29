'use client'

import { useCallback, type ReactNode } from 'react'
import { asRecord, readJsonRecord } from '../../../../../../lib/identity-client.ts'
import { useSessionAccess, useWorkbenchSession } from '../../../../WorkbenchSessionProvider.tsx'
import type { ScopeCheck } from '../../../../use-session-revalidation.ts'

type VideoAccessProps = {
  accountId: string
  workspaceId: string
  workbench: string
  projectId: string
  entitlementId: string
  canWrite: boolean
  children: ReactNode
}

const visible = { display: 'contents' }

function matchesProject(
  detail: Record<string, unknown> | undefined,
  {
    workspaceId,
    workbench,
    entitlementId,
    projectId,
    canWrite,
  }: Omit<VideoAccessProps, 'accountId' | 'children'>,
) {
  if (
    detail?.status !== 'ok' ||
    asRecord(detail.workspace)?.id !== workspaceId ||
    detail.workbench !== workbench ||
    detail.entitlementId !== entitlementId ||
    !Array.isArray(detail.projects)
  )
    return false
  if (canWrite && detail.canWrite !== true) return false
  return detail.projects.some((item) => {
    const project = asRecord(item)
    return project?.id === projectId && project.canWrite === canWrite
  })
}

export function VideoProjectAccess({
  accountId,
  workspaceId,
  workbench,
  projectId,
  entitlementId,
  canWrite,
  children,
}: VideoAccessProps) {
  const session = useWorkbenchSession()
  const check = useCallback<ScopeCheck>(
    async (account, signal) => {
      if (account.id !== accountId) return 'changed'
      const path =
        '/api/workbench/workspaces/' +
        encodeURIComponent(workspaceId) +
        '/workbenches/' +
        workbench +
        '/projects'
      const response = await fetch(path, { cache: 'no-store', redirect: 'error', signal })
      if (response.status >= 500) return 'offline'
      const detail = response.ok ? await readJsonRecord(response) : undefined
      return matchesProject(detail, { workspaceId, workbench, entitlementId, projectId, canWrite })
        ? 'active'
        : 'changed'
    },
    [accountId, workspaceId, workbench, projectId, entitlementId, canWrite],
  )
  const access = useSessionAccess(check)
  if (access !== 'active' || (session?.user && session.user.id !== accountId))
    return (
      <p role="alert">
        {access === 'offline'
          ? '暂时无法核对视频项目权限，请恢复网络后刷新。'
          : '账号或项目权限已变化，请重新进入项目。'}{' '}
        <a href="/workbench">返回工作空间总览</a>
      </p>
    )
  return (
    <div hidden={!session?.user} style={session?.user ? visible : undefined}>
      {children}
    </div>
  )
}
