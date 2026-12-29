import type { ReactNode } from 'react'
import { cookies } from 'next/headers.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../lib/api-base.ts'
import { WorkbenchSessionProvider } from './WorkbenchSessionProvider.tsx'
import { sessionIdentity, type SessionIdentity } from '../../lib/workbench-session-identity.ts'
import { loadWorkbench } from './workbench-session.ts'

export const dynamic = 'force-dynamic'

async function currentIdentity(): Promise<SessionIdentity | null> {
  const cookie = readSessionCookie(await cookies())
  const baseUrl = resolveBusinessApiBase()
  if (!cookie || !baseUrl) return null
  const result = await loadWorkbench(baseUrl, cookie)
  if (result.kind !== 'data') return null
  return sessionIdentity(result.data.user)
}

export default async function WorkbenchLayout({ children }: { children: ReactNode }) {
  const initialUser = await currentIdentity()
  return <WorkbenchSessionProvider initialUser={initialUser}>{children}</WorkbenchSessionProvider>
}
