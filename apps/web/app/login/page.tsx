import type { Metadata } from 'next'
import { LoginForm } from './LoginForm.tsx'

export const metadata: Metadata = {
  title: '登录 · Optisensus',
  description: '管理员分配的合成账号登录入口，公开注册已关闭。',
}

export const dynamic = 'force-dynamic'

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>
}) {
  const params = await searchParams
  const reason = typeof params.reason === 'string' ? params.reason : undefined
  return <LoginForm sessionExpired={reason === 'session-expired'} />
}
