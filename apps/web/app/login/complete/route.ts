import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../../lib/api-base.ts'
import { loadWorkspaceList } from '../../../lib/workbench-access.ts'
import type { WorkspaceEntry } from '../../../lib/workbench-model.ts'
import { loadWorkbench } from '../../workbench/workbench-session.ts'

export const dynamic = 'force-dynamic'

// 只在登录完成时分流。总览、深链和工作台切换均保留显式目的地。
async function destination(): Promise<string> {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) return '/login'
  const base = resolveBusinessApiBase()
  if (!base) return '/workbench'

  const session = await loadWorkbench(base, cookie)
  if (session.kind === 'redirect') return session.to
  if (session.kind !== 'data' || !session.data.ordinaryUser) return '/workbench'

  const list = await loadWorkspaceList(base, cookie)
  if (list.kind === 'redirect') return list.to
  return list.kind === 'data' ? workspaceHome(list.data) : '/workbench'
}

function workspaceHome(spaces: readonly WorkspaceEntry[]): string {
  if (spaces.length !== 1) return '/workbench'
  const [space] = spaces
  if (!space || space.workbenches.length !== 1) return '/workbench'
  if (space.workbenches.some((item) => item.canManageMembers)) return '/workbench'
  const [entry] = space.workbenches
  if (!entry || entry.canManageMembers) return '/workbench'
  return '/workbench/' + entry.workbench + '?workspaceId=' + encodeURIComponent(space.id)
}

export async function GET() {
  return new Response(null, {
    status: 303,
    headers: { Location: await destination(), 'Cache-Control': 'private, no-store' },
  })
}
