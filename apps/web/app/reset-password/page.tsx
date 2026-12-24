import type { Metadata } from 'next'
import { ResetPasswordForm } from './ResetPasswordForm.tsx'

export const metadata: Metadata = {
  title: '重置密码 · Optisensus',
  description: '使用管理员审核后签发的一次性短时链接重置密码。',
}

export const dynamic = 'force-dynamic'

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>
}) {
  const params = await searchParams
  const token = typeof params.token === 'string' ? params.token : ''
  return <ResetPasswordForm token={token} />
}
