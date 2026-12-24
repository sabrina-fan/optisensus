import { AuthScreen } from '@optisensus/ui'
import type { Metadata } from 'next'
import { AUTH_BRAND } from '../../lib/shell-config.ts'

export const metadata: Metadata = {
  title: '注册已关闭 · Optisensus',
  description: '公开注册入口已关闭，账号由管理员分配。',
}

export default function RegisterPage() {
  return (
    <AuthScreen
      brand={AUTH_BRAND}
      eyebrow="IDENTITY · 公开注册"
      title="公开注册已关闭"
      lede="账号由管理员统一分配，请使用管理员提供的邮箱与初始密码登录后修改密码。"
      testId="register-closed"
    >
      <p className="auth-links">
        <a href="/login">前往登录</a>
      </p>
    </AuthScreen>
  )
}
