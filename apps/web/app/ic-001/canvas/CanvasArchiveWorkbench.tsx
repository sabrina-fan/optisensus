'use client'

import type { ShellWorkspaceGroup } from '@optisensus/ui'
import { useEffect, useState } from 'react'
import { asRecord, readJsonRecord } from '../../../lib/identity-client.ts'
import {
  WorkbenchSessionProvider,
  type WorkbenchSessionUser,
} from '../../workbench/WorkbenchSessionProvider.tsx'
import type { CanvasWorkspaceOption } from './canvas-archive-model.ts'
import { CanvasArchiveWorkspace } from './CanvasArchiveWorkspace.tsx'

export type { CanvasWorkspaceOption } from './canvas-archive-model.ts'

const ready = { display: 'contents' }
const pending = { display: 'contents', visibility: 'hidden' } as const

type Access = 'active' | 'changed' | 'offline'

async function checkCanvas(actor: string, workspace: CanvasWorkspaceOption): Promise<Access> {
  const init = { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000) } as const
  // Provider 合并同一事件中的会话读取，画布还需核对当前空间的 IC 授权。
  const session = await fetch('/api/workbench', init)
  if (session.status >= 500) return 'offline'
  const account = session.ok ? await readJsonRecord(session) : undefined
  if (account?.status !== 'ok' || asRecord(account.user)?.id !== actor) return 'changed'
  const url = '/api/workbench/workspaces/' + encodeURIComponent(workspace.id) + '/workbenches/ic/projects'
  const response = await fetch(url, init)
  if (response.status >= 500) return 'offline'
  const scope = response.ok ? await readJsonRecord(response) : undefined
  return sameGrant(workspace, scope) ? 'active' : 'changed'
}

function sameGrant(workspace: CanvasWorkspaceOption, scope: Record<string, unknown> | undefined) {
  const detail = workspace.detail
  if (!detail || scope?.status !== 'ok' || asRecord(scope.workspace)?.id !== workspace.id) return false
  const fields = [
    'workbench',
    'entitlementId',
    'role',
    'canWrite',
    'canConfigure',
    'canManageMembers',
  ] as const
  return fields.every((field) => scope[field] === detail[field])
}

function useCanvasAccess(actor: string, workspace: CanvasWorkspaceOption) {
  const [access, setAccess] = useState<Access>('active')
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    let revision = 0
    let scheduled = false
    let running = false
    const check = () => {
      if (scheduled) return
      scheduled = true
      queueMicrotask(() => {
        scheduled = false
      })
      revision++
      if (running) return
      running = true
      setChecking(true)
      const current = revision
      void checkCanvas(actor, workspace)
        .catch((): Access => 'offline')
        .then((result) => {
          running = false
          if (revision < 0) return
          if (current !== revision) return check()
          setAccess(result)
          setChecking(false)
        })
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) check()
    }
    const visible = () => {
      if (document.visibilityState === 'visible') check()
    }
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', restore)
    document.addEventListener('visibilitychange', visible)
    return () => {
      revision = -1
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', restore)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [actor, workspace])
  return { access, checking }
}

export function CanvasArchiveWorkbench({
  workspaces,
  navigation,
  canvasId,
  user,
}: {
  navigation?: readonly ShellWorkspaceGroup[] | undefined
  canvasId?: string | undefined
  workspaces: readonly CanvasWorkspaceOption[]
  user: WorkbenchSessionUser
}) {
  const [workspaceId, select] = useState(workspaces[0]!.id)
  const workspace = workspaces.find((item) => item.id === workspaceId) ?? workspaces[0]!
  const { access, checking } = useCanvasAccess(user.id, workspace)
  return (
    <WorkbenchSessionProvider initialUser={access === 'active' ? user : null}>
      {access !== 'active' && (
        <main>
          <p role="alert">
            {access === 'offline'
              ? '暂时无法核对画布权限，请恢复网络后返回此窗口。'
              : '账号或画布权限已变化。'}
            <a href="/ic-001/canvas">返回画布库</a>
          </p>
        </main>
      )}
      {access !== 'changed' && (
        <div
          hidden={access === 'offline'}
          style={access === 'offline' ? undefined : checking ? pending : ready}
        >
          <CanvasArchiveWorkspace
            key={workspace.id}
            navigation={navigation}
            canvasId={canvasId}
            workspaces={workspaces}
            workspaceId={workspace.id}
            onWorkspaceChange={select}
          />
        </div>
      )}
    </WorkbenchSessionProvider>
  )
}
