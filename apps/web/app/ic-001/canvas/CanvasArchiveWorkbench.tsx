'use client'

import type { ShellWorkspaceGroup } from '@optisensus/ui'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { checkCanvas } from './canvas-access.ts'
import {
  WorkbenchSessionProvider,
  useSessionAccess,
  type WorkbenchSessionUser,
} from '../../workbench/WorkbenchSessionProvider.tsx'
import type { ScopeCheck } from '../../workbench/use-session-revalidation.ts'
import type { CanvasWorkspaceOption } from './canvas-archive-model.ts'
import { CanvasArchiveWorkspace } from './CanvasArchiveWorkspace.tsx'

export type { CanvasWorkspaceOption } from './canvas-archive-model.ts'

const ready = { display: 'contents' }

type CanvasProps = {
  navigation?: readonly ShellWorkspaceGroup[] | undefined
  canvasId?: string | undefined
  workspaces: readonly CanvasWorkspaceOption[]
  user: WorkbenchSessionUser
}
export function CanvasArchiveWorkbench(props: CanvasProps) {
  return (
    <WorkbenchSessionProvider initialUser={props.user}>
      <CanvasAccess {...props} />
    </WorkbenchSessionProvider>
  )
}

function CanvasAccess({ workspaces, navigation, canvasId, user }: CanvasProps) {
  const [workspaceId, select] = useState(workspaces[0]!.id)
  const workspace = workspaces.find((item) => item.id === workspaceId) ?? workspaces[0]!

  const check = useCallback<ScopeCheck>(
    (account, signal) => (account.id === user.id ? checkCanvas(workspace, signal) : 'changed'),
    [user.id, workspace],
  )
  const access = useSessionAccess(check)
  const lastFocus = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (access === 'active' && lastFocus.current?.isConnected)
      lastFocus.current.focus({ preventScroll: true })
    if (access !== 'offline') lastFocus.current = null
  }, [access])
  return (
    <>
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
          style={access === 'offline' ? undefined : ready}
          onFocusCapture={(event) => {
            lastFocus.current = event.target
          }}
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
    </>
  )
}
