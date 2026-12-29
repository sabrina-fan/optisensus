'use client'

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { asRecord, readJsonRecord } from '../../../../../../lib/identity-client.ts'
import { useSessionAccess, useWorkbenchSession } from '../../../../WorkbenchSessionProvider.tsx'
import { sessionAccountKey } from '../../../../../../lib/workbench-session-identity.ts'
import type { ScopeCheck } from '../../../../use-session-revalidation.ts'

type VideoAccessProps = {
  accountId: string
  workspaceId: string
  workbench: string
  projectId: string
  role: string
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
  }: Omit<VideoAccessProps, 'accountId' | 'children' | 'role'>,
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
  role,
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
      return detail?.role === role &&
        matchesProject(detail, { workspaceId, workbench, entitlementId, projectId, canWrite })
        ? 'active'
        : 'changed'
    },
    [accountId, workspaceId, workbench, projectId, entitlementId, canWrite, role],
  )
  const access = useSessionAccess(check)
  if (access === 'changed' || (session?.user && session.user.accountKey !== sessionAccountKey(accountId)))
    return (
      <p role="alert">
        账号或项目权限已变化，请重新进入项目。 <a href="/workbench">返回工作空间总览</a>
      </p>
    )
  return (
    <VideoAccessContent pending={!session?.user} offline={access === 'offline'}>
      {children}
    </VideoAccessContent>
  )
}

function VideoAccessContent({
  pending,
  offline,
  children,
}: {
  pending: boolean
  offline: boolean
  children: ReactNode
}) {
  const suspended = pending || offline
  const focus = useRef<HTMLElement | null>(null)
  const [started, setStarted] = useState(!suspended)
  useLayoutEffect(() => {
    if (suspended) return
    setStarted(true)
    if (focus.current?.isConnected) focus.current.focus({ preventScroll: true })
  }, [suspended])
  return (
    <>
      {offline && <p role="alert">暂时无法核对视频项目权限，请恢复网络后切回此窗口。</p>}
      <div
        hidden={suspended}
        inert={suspended}
        style={suspended ? undefined : visible}
        onFocusCapture={(event) => {
          focus.current = event.target
        }}
      >
        {(!suspended || started) && children}
      </div>
    </>
  )
}
