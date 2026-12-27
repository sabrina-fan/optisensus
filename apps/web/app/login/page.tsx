import type { Metadata } from 'next'
import styles from './login.module.css'
import { LoginForm } from './LoginForm.tsx'

export const metadata: Metadata = {
  title: '登录 · Optisensus',
  description: '管理员分配的账号登录入口，公开注册已关闭。',
}

export const dynamic = 'force-dynamic'

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>
}) {
  const params = await searchParams
  const reason = typeof params.reason === 'string' ? params.reason : undefined
  return (
    <div className={styles.login}>
      <LoginForm sessionExpired={reason === 'session-expired'} />
      <div className={styles.art} role="img" aria-label="沙丘暮色样片">
        <div>
          Between
          <br />
          the dunes.
          <p>01　/　沙丘之上　·　OPTISENSUS</p>
        </div>
      </div>
    </div>
  )
}
