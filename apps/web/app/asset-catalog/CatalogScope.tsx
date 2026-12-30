import type { ReactNode } from 'react'
import type { WorkbenchDetail } from '../../lib/workbench-model.ts'
import { createHash } from 'node:crypto'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../lib/api-base.ts'
import { loadWorkbenchContext } from '../../lib/workbench-access.ts'
import { buildShellNavigation, workbenchNavigationKey } from '../../lib/shell-navigation.ts'
import { WorkbenchAccessGuard } from '../workbench/[workbench]/WorkbenchAccessGuard.tsx'
import { loadWorkbench } from '../workbench/workbench-session.ts'

type Query = Record<string, string | string[] | undefined>
export async function CatalogScope({
  searchParams,
  children,
}: {
  searchParams: Promise<Query>
  children: (detail: WorkbenchDetail, query: Query) => ReactNode
}) {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) redirect('/login')
  const query = await searchParams
  const { workspaceId, workbench } = query
  const base = resolveBusinessApiBase()
  if (!base || typeof workspaceId !== 'string' || typeof workbench !== 'string') redirect('/workbench')
  const context = await loadWorkbenchContext(base, cookie, workbench, workspaceId)
  if (context.kind === 'redirect') redirect(context.to)
  if (context.kind !== 'data')
    return (
      <main>
        工作台不可用，<a href="/workbench">返回工作空间</a>
      </main>
    )
  const session = await loadWorkbench(base, cookie)
  if (session.kind === 'redirect') redirect(session.to)
  if (session.kind !== 'data') return <main>{session.message}</main>
  const detail = context.data
  const actor = createHash('sha256').update(session.data.user.id).digest('hex')
  return (
    <WorkbenchAccessGuard
      key={JSON.stringify([actor, workspaceId, workbench, detail.entitlementId])}
      actor={actor}
      detail={detail}
      navigation={buildShellNavigation(context.workspaces)}
      activeKey={workbenchNavigationKey(detail.workspace.id, detail.workbench)}
    >
      {children(detail, query)}
    </WorkbenchAccessGuard>
  )
}
