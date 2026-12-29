import type { Metadata } from 'next'
import { cookies } from 'next/headers.js'
import { redirect } from 'next/navigation.js'
import { readSessionCookie, resolveBusinessApiBase } from '../../lib/api-base.ts'
import authStyles from '../../lib/auth-shell.module.css'
import { ChangePasswordForm } from './ChangePasswordForm.tsx'

export const metadata: Metadata = {
  title: '设置新密码 · Optisensus',
}

export const dynamic = 'force-dynamic'

type SessionPayload = {
  user?: { email?: string; mustChangePassword?: boolean }
}

export default async function ChangePasswordPage() {
  const cookie = readSessionCookie(await cookies())
  if (!cookie) {
    redirect('/login')
    return null
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) {
    redirect('/login')
    return null
  }
  let payload: SessionPayload | null = null
  try {
    const response = await fetch(`${baseUrl}/api/auth/get-session`, {
      method: 'GET',
      headers: { Accept: 'application/json', Cookie: cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    if (response.ok) payload = (await response.json()) as SessionPayload | null
  } catch {
    payload = null
  }
  const sessionUser = payload?.user
  if (!sessionUser?.email) {
    redirect('/login')
    return null
  }
  return (
    <div className={authStyles.page}>
      <ChangePasswordForm
        email={sessionUser.email}
        mustChangePassword={sessionUser.mustChangePassword === true}
      />
    </div>
  )
}
