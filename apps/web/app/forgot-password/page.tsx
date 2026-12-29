import type { Metadata } from 'next'
import authStyles from '../../lib/auth-shell.module.css'
import { ForgotPasswordForm } from './ForgotPasswordForm.tsx'

export const metadata: Metadata = {
  title: '申请重置密码 · Optisensus',
  description: '提交管理员审核的一次性短时密码重置申请。',
}

export const dynamic = 'force-dynamic'

export default function ForgotPasswordPage() {
  return (
    <div className={authStyles.page}>
      <ForgotPasswordForm />
    </div>
  )
}
