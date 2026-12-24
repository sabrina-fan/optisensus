import type { Metadata } from 'next'
import { LoginForm } from './LoginForm.tsx'

export const metadata: Metadata = {
  title: '登录 · Optisensus',
  description: '管理员分配的合成账号登录入口，公开注册已关闭。',
}

export const dynamic = 'force-dynamic'

export default function LoginPage() {
  return <LoginForm />
}
