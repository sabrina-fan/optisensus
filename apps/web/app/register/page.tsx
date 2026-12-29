import styles from './closed.module.css'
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
      eyebrow="账号访问"
      title="公开注册已关闭"
      lede="请联系管理员分配账号。使用分配的邮箱和初始密码登录后，请修改密码。"
      testId="register-closed"
    >
      <a className={`os-button os-button--primary ${styles.login}`} href="/login">
        前往登录
      </a>
    </AuthScreen>
  )
}
